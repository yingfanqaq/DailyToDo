use std::collections::{HashMap, HashSet};

use once_cell::sync::Lazy;
use regex::Regex;
use rusqlite::{params, Connection};
use uuid::Uuid;

use crate::db::{now_utc, parse_date, round_points};
use crate::domain::ledger::evaluate_mit_settlement;
use crate::domain::planning::{
    complete_task_ex, ensure_day_plan, find_or_create_section_by_name, get_day_plan_bundle,
    list_sections, list_tasks_for_date, reorder_sections,
};
use crate::models::{CmdResult, MarkdownApplySummary, PlaybookStep, Section, TaskItem};

static HEADING_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"^#{1,3}\s+(.+?)\s*#*$").expect("valid heading regex"));
static LIST_ITEM_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"^(?:[-*+]|\d+[.)])\s+(?:\[([ xX])\]\s*)?(.+)$").expect("valid list item regex")
});
static META_TAIL_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\s*[(（]([^()（）]+)[)）]\s*$").expect("valid meta tail regex")
});
static MINUTES_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(\d+)\s*(?:min|mins|m|分钟)").expect("valid minutes regex")
});
static POINTS_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(?:\+\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:pts?|pt|金币|分))")
        .expect("valid points regex")
});

#[derive(Debug, Clone)]
pub struct ParsedStep {
    pub title: String,
    pub est_minutes: Option<i64>,
    pub done: bool,
}

#[derive(Debug, Clone)]
pub struct ParsedTaskLine {
    pub section_name: String,
    pub title: String,
    pub tier: String,
    pub done: bool,
    pub est_minutes: Option<i64>,
    pub points: Option<f64>,
    pub steps: Vec<ParsedStep>,
}

#[derive(Debug, Clone)]
pub struct ParsedMarkdownPlan {
    pub section_order: Vec<String>,
    pub tasks: Vec<ParsedTaskLine>,
}

/// Serializes active tasks for a day into clean, human-editable Markdown grouped by `## Section`.
pub fn tasks_to_markdown(sections: &[Section], tasks: &[TaskItem]) -> String {
    let active_tasks: Vec<&TaskItem> = tasks
        .iter()
        .filter(|t| t.status == "pending" || t.status == "done")
        .collect();

    if active_tasks.is_empty() {
        let starter: Vec<String> = sections
            .iter()
            .filter(|s| !s.is_archived)
            .take(3)
            .map(|s| format!("## {}\n- [ ] ", s.name))
            .collect();
        if starter.is_empty() {
            return "## 今日计划\n- [ ] ".to_string();
        }
        return starter.join("\n\n");
    }

    let mut by_section: HashMap<&str, Vec<&TaskItem>> = HashMap::new();
    for t in &active_tasks {
        by_section.entry(t.section_id.as_str()).or_default().push(t);
    }

    let mut blocks: Vec<String> = Vec::new();
    let mut visited: HashSet<&str> = HashSet::new();

    for sec in sections {
        if let Some(items) = by_section.get(sec.id.as_str()) {
            visited.insert(sec.id.as_str());
            blocks.push(format_section_block(&sec.name, items));
        }
    }

    // Include any tasks whose section was archived or missing
    let mut orphans: Vec<&TaskItem> = Vec::new();
    for (sec_id, items) in &by_section {
        if !visited.contains(sec_id) {
            orphans.extend(items.iter().copied());
        }
    }
    if !orphans.is_empty() {
        blocks.push(format_section_block("未分类", &orphans));
    }

    blocks.join("\n\n")
}

fn format_section_block(section_name: &str, items: &[&TaskItem]) -> String {
    let mut lines = vec![format!("## {section_name}")];
    for task in items {
        let check = if task.status == "done" { "x" } else { " " };
        let star = match task.tier.as_str() {
            "core" => "★ ",
            "bonus" => "✨ ",
            "review" => "🔁 ",
            _ => "",
        };
        let pts_str = format_compact_num(task.points);
        lines.push(format!(
            "- [{check}] {star}{} ({}m, +{pts_str})",
            task.title, task.est_minutes
        ));
        for step in &task.steps {
            let sc = if step.done { "x" } else { " " };
            if let Some(mins) = step.est_minutes {
                lines.push(format!("  - [{sc}] {} ({mins}m)", step.title));
            } else {
                lines.push(format!("  - [{sc}] {}", step.title));
            }
        }
    }
    lines.join("\n")
}

fn format_compact_num(v: f64) -> String {
    let r = round_points(v);
    if (r.fract()).abs() < 1e-6 {
        format!("{}", r as i64)
    } else {
        format!("{r:.2}")
            .trim_end_matches('0')
            .trim_end_matches('.')
            .to_string()
    }
}

fn parse_meta_tail(raw_title: &str) -> (String, Option<i64>, Option<f64>) {
    let trimmed = raw_title.trim();
    let Some(caps) = META_TAIL_RE.captures(trimmed) else {
        return (trimmed.to_string(), None, None);
    };
    let inside = caps.get(1).map(|m| m.as_str()).unwrap_or("");
    let est_minutes = MINUTES_RE
        .captures(inside)
        .and_then(|c| c.get(1))
        .and_then(|m| m.as_str().parse::<i64>().ok())
        .filter(|m| *m > 0);

    // Strip matched minutes token before scanning for points so "35分" isn't double-counted as points
    let without_minutes = MINUTES_RE.replace(inside, " ");
    let points = POINTS_RE
        .captures(&without_minutes)
        .and_then(|c| c.get(1).or_else(|| c.get(2)))
        .and_then(|m| m.as_str().parse::<f64>().ok())
        .map(round_points);

    if est_minutes.is_none() && points.is_none() {
        // Parentheses were just part of the normal task title, e.g. "读论文 (NeurIPS 2024)"
        return (trimmed.to_string(), None, None);
    }

    let clean = META_TAIL_RE.replace(trimmed, "").trim().to_string();
    (clean, est_minutes, points)
}

/// Leading marker → tier. No marker = a normal "routine" line.
fn strip_tier_marker(raw: &str) -> (String, &'static str) {
    let t = raw.trim();
    for prefix in ["★", "⭐", "!", "！", "[主线]", "【主线】"] {
        if let Some(rest) = t.strip_prefix(prefix) {
            return (rest.trim().to_string(), "core");
        }
    }
    for prefix in ["✨", "[余力]", "【余力】", "(余力)", "（余力）"] {
        if let Some(rest) = t.strip_prefix(prefix) {
            return (rest.trim().to_string(), "bonus");
        }
    }
    for prefix in ["🔁", "[复习]", "【复习】"] {
        if let Some(rest) = t.strip_prefix(prefix) {
            return (rest.trim().to_string(), "review");
        }
    }
    (t.to_string(), "routine")
}

/// Forgiving parser turning clean Markdown (`## Section`, `- [ ] ★ Task (30m, +15)`, indented substeps)
/// into structured tasks.
pub fn parse_markdown_plan(md: &str) -> ParsedMarkdownPlan {
    let mut section_order: Vec<String> = Vec::new();
    let mut seen_sections: HashSet<String> = HashSet::new();
    let mut current_section = String::new();
    let mut tasks: Vec<ParsedTaskLine> = Vec::new();

    for raw_line in md.lines() {
        let trimmed_end = raw_line.trim_end();
        if trimmed_end.trim().is_empty() {
            continue;
        }

        let indent_width = raw_line
            .chars()
            .take_while(|c| *c == ' ' || *c == '\t')
            .map(|c| if c == '\t' { 2 } else { 1 })
            .sum::<usize>();
        let trimmed = trimmed_end.trim();

        if indent_width == 0 {
            if let Some(caps) = HEADING_RE.captures(trimmed) {
                let name = caps[1].trim().to_string();
                if !name.is_empty() {
                    current_section = name.clone();
                    let lower = name.to_lowercase();
                    if seen_sections.insert(lower) {
                        section_order.push(name);
                    }
                }
                continue;
            }
        }

        if let Some(caps) = LIST_ITEM_RE.captures(trimmed) {
            let done = caps
                .get(1)
                .map(|m| m.as_str().eq_ignore_ascii_case("x"))
                .unwrap_or(false);
            let body = caps[2].trim();
            if body.is_empty() {
                continue;
            }

            if indent_width >= 2 {
                if let Some(last_task) = tasks.last_mut() {
                    let (step_title, step_min, _) = parse_meta_tail(body);
                    if !step_title.is_empty() {
                        last_task.steps.push(ParsedStep {
                            title: step_title,
                            est_minutes: step_min,
                            done,
                        });
                    }
                    continue;
                }
            }

            let sec = if current_section.is_empty() {
                let fallback = "默认".to_string();
                if seen_sections.insert(fallback.clone()) {
                    section_order.push(fallback.clone());
                }
                fallback
            } else {
                current_section.clone()
            };

            let (without_star, tier) = strip_tier_marker(body);
            let (clean_title, est_minutes, points) = parse_meta_tail(&without_star);
            if clean_title.is_empty() {
                continue;
            }

            tasks.push(ParsedTaskLine {
                section_name: sec,
                title: clean_title,
                tier: tier.to_string(),
                done,
                est_minutes,
                points,
                steps: Vec::new(),
            });
        }
    }

    ParsedMarkdownPlan {
        section_order,
        tasks,
    }
}

fn dice_similarity(a: &str, b: &str) -> f64 {
    let ca: Vec<char> = a.to_lowercase().chars().filter(|c| !c.is_whitespace()).collect();
    let cb: Vec<char> = b.to_lowercase().chars().filter(|c| !c.is_whitespace()).collect();
    if ca.is_empty() || cb.is_empty() {
        return 0.0;
    }
    if ca == cb {
        return 1.0;
    }
    if ca.len() == 1 || cb.len() == 1 {
        return if ca == cb { 1.0 } else { 0.0 };
    }
    let bigrams = |chars: &[char]| -> HashMap<(char, char), usize> {
        let mut map = HashMap::new();
        for w in chars.windows(2) {
            *map.entry((w[0], w[1])).or_insert(0) += 1;
        }
        map
    };
    let ba = bigrams(&ca);
    let bb = bigrams(&cb);
    let mut inter = 0usize;
    for (k, va) in &ba {
        if let Some(vb) = bb.get(k) {
            inter += va.min(vb);
        }
    }
    let total = (ca.len() - 1) + (cb.len() - 1);
    (2.0 * inter as f64) / (total as f64)
}

/// Applies edited Markdown back onto `plan_date` with stable-ID reconciliation:
/// - Auto-creates newly typed `## Section` headings
/// - Preserves existing task UUIDs, `goal_id`, `completed_at`, and never double-awards coins
pub fn apply_markdown_to_day_plan(
    conn: &Connection,
    plan_date: &str,
    markdown: &str,
) -> CmdResult<MarkdownApplySummary> {
    parse_date(plan_date)?;
    ensure_day_plan(conn, plan_date)?;
    let parsed = parse_markdown_plan(markdown);

    let mut created_sections: Vec<String> = Vec::new();
    let mut section_map: HashMap<String, Section> = HashMap::new();
    let mut ordered_section_ids: Vec<String> = Vec::new();

    for sec_name in &parsed.section_order {
        let (sec, created) = find_or_create_section_by_name(conn, sec_name)?;
        if created {
            created_sections.push(sec.name.clone());
        }
        ordered_section_ids.push(sec.id.clone());
        section_map.insert(sec_name.to_lowercase(), sec);
    }

    // Preserve any existing active sections not mentioned in this day's MD after the mentioned ones
    if ordered_section_ids.len() > 1 {
        let all_active = list_sections(conn, false)?;
        let mentioned: HashSet<String> = ordered_section_ids.iter().cloned().collect();
        let mut final_order = ordered_section_ids.clone();
        for s in all_active {
            if !mentioned.contains(&s.id) {
                final_order.push(s.id);
            }
        }
        reorder_sections(conn, &final_order)?;
    }

    let existing_tasks: Vec<TaskItem> = list_tasks_for_date(conn, plan_date)?
        .into_iter()
        .filter(|t| t.status == "pending" || t.status == "done")
        .collect();

    let mut used_existing: HashSet<String> = HashSet::new();
    let mut assignments: Vec<Option<usize>> = vec![None; parsed.tasks.len()];

    // Pass 1: exact normalized (section_id, title)
    for (p_idx, p_task) in parsed.tasks.iter().enumerate() {
        let sec = &section_map[&p_task.section_name.to_lowercase()];
        let p_norm = p_task.title.trim().to_lowercase();
        if let Some((e_idx, e_task)) = existing_tasks.iter().enumerate().find(|(_, e)| {
            !used_existing.contains(&e.id)
                && e.section_id == sec.id
                && e.title.trim().to_lowercase() == p_norm
        }) {
            used_existing.insert(e_task.id.clone());
            assignments[p_idx] = Some(e_idx);
        }
    }

    // Pass 2: fuzzy title match (>= 0.55) to preserve identity on edits / section moves
    for (p_idx, p_task) in parsed.tasks.iter().enumerate() {
        if assignments[p_idx].is_some() {
            continue;
        }
        let sec = &section_map[&p_task.section_name.to_lowercase()];
        let mut best: Option<(usize, f64)> = None;
        for (e_idx, e_task) in existing_tasks.iter().enumerate() {
            if used_existing.contains(&e_task.id) {
                continue;
            }
            let mut score = dice_similarity(&p_task.title, &e_task.title);
            if e_task.section_id == sec.id {
                score += 0.08;
            }
            if score >= 0.58 && best.map(|(_, bs)| score > bs).unwrap_or(true) {
                best = Some((e_idx, score));
            }
        }
        if let Some((e_idx, _)) = best {
            used_existing.insert(existing_tasks[e_idx].id.clone());
            assignments[p_idx] = Some(e_idx);
        }
    }

    let ts = now_utc();
    let mut created_count = 0_i64;
    let mut updated_count = 0_i64;
    let mut unchanged_count = 0_i64;

    for (p_idx, p_task) in parsed.tasks.iter().enumerate() {
        let sec = &section_map[&p_task.section_name.to_lowercase()];
        let sort_order = p_idx as i64;

        if let Some(e_idx) = assignments[p_idx] {
            let e_task = &existing_tasks[e_idx];
            let new_est = p_task.est_minutes.unwrap_or(e_task.est_minutes);
            let new_pts = p_task.points.unwrap_or(e_task.points);
            let new_status = if p_task.done { "done" } else { "pending" };
            let new_steps: Vec<PlaybookStep> = p_task
                .steps
                .iter()
                .enumerate()
                .map(|(s_idx, ps)| {
                    let prev_id = e_task
                        .steps
                        .iter()
                        .find(|es| es.title.trim().eq_ignore_ascii_case(ps.title.trim()))
                        .or_else(|| e_task.steps.get(s_idx))
                        .map(|es| es.id.clone())
                        .unwrap_or_else(|| Uuid::new_v4().to_string());
                    PlaybookStep {
                        id: prev_id,
                        title: ps.title.clone(),
                        est_minutes: ps.est_minutes,
                        done: ps.done,
                    }
                })
                .collect();

            let changed = e_task.section_id != sec.id
                || e_task.title != p_task.title
                || e_task.tier != p_task.tier
                || e_task.est_minutes != new_est
                || (e_task.points - new_pts).abs() > 1e-6
                || e_task.status != new_status
                || e_task.steps != new_steps
                || e_task.sort_order != sort_order;

            if changed {
                let steps_json = serde_json::to_string(&new_steps).map_err(|e| e.to_string())?;
                let content_changed = e_task.section_id != sec.id
                    || e_task.title != p_task.title
                    || e_task.tier != p_task.tier
                    || e_task.est_minutes != new_est
                    || (e_task.points - new_pts).abs() > 1e-6
                    || e_task.steps != new_steps;
                conn.execute(
                    "UPDATE tasks
                     SET section_id = ?2, tier = ?3, title = ?4, est_minutes = ?5,
                         points = ?6, steps_json = ?7, sort_order = ?8, updated_at = ?9,
                         user_touched = CASE WHEN ?10 = 1 AND source = 'auto' THEN 1 ELSE user_touched END
                     WHERE id = ?1",
                    params![
                        e_task.id,
                        sec.id,
                        p_task.tier,
                        p_task.title,
                        new_est,
                        new_pts,
                        steps_json,
                        sort_order,
                        ts,
                        i64::from(content_changed)
                    ],
                )
                .map_err(|e| e.to_string())?;

                // Status transitions go through the same path as clicking the checkbox
                // (coins, time logs, reviews) and never double-award.
                if e_task.status != new_status {
                    complete_task_ex(conn, &e_task.id, new_status == "done", None, None, None)?;
                }
                updated_count += 1;
            } else {
                unchanged_count += 1;
            }
        } else {
            let new_id = Uuid::new_v4().to_string();
            let est = p_task.est_minutes.unwrap_or(sec.default_est_minutes);
            let pts = p_task.points.unwrap_or(sec.default_points);
            let status = "pending";
            let completed_at: Option<String> = None;
            let steps: Vec<PlaybookStep> = p_task
                .steps
                .iter()
                .map(|ps| PlaybookStep {
                    id: Uuid::new_v4().to_string(),
                    title: ps.title.clone(),
                    est_minutes: ps.est_minutes,
                    done: ps.done,
                })
                .collect();
            let steps_json = serde_json::to_string(&steps).map_err(|e| e.to_string())?;
            conn.execute(
                "INSERT INTO tasks(id, plan_date, goal_id, section_id, tier, title, est_minutes, points, steps_json, status, completed_at, note, reschedule_reason, sort_order, created_at, updated_at)
                 VALUES(?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, NULL, ?11, ?12, ?13)",
                params![
                    new_id,
                    plan_date,
                    sec.id,
                    p_task.tier,
                    p_task.title,
                    est,
                    pts,
                    steps_json,
                    status,
                    completed_at,
                    sort_order,
                    ts,
                    ts
                ],
            )
            .map_err(|e| e.to_string())?;

            if p_task.done {
                complete_task_ex(conn, &new_id, true, None, None, None)?;
            }
            created_count += 1;
        }
    }

    let mut removed_count = 0_i64;
    for e_task in &existing_tasks {
        if !used_existing.contains(&e_task.id) {
            conn.execute(
                "UPDATE tasks SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
                params![e_task.id, ts],
            )
            .map_err(|e| e.to_string())?;
            if e_task.status == "done" {
                complete_task_ex(conn, &e_task.id, false, None, None, None)?;
                conn.execute(
                    "UPDATE tasks SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
                    params![e_task.id, ts],
                )
                .map_err(|e| e.to_string())?;
            }
            removed_count += 1;
        }
    }

    if !parsed.tasks.is_empty() {
        conn.execute(
            "UPDATE day_plans SET status = CASE WHEN status = 'unplanned' THEN 'active' ELSE status END, updated_at = ?2 WHERE plan_date = ?1",
            params![plan_date, ts],
        )
        .map_err(|e| e.to_string())?;
    }

    let _ = evaluate_mit_settlement(conn, plan_date)?;
    let bundle = get_day_plan_bundle(conn, Some(plan_date.to_string()))?;

    Ok(MarkdownApplySummary {
        created_count,
        updated_count,
        unchanged_count,
        removed_count,
        created_sections,
        bundle,
    })
}
