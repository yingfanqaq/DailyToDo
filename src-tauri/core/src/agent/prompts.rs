//! System prompts and the live context snapshot injected into every run.

use chrono::{Datelike, Duration};
use rusqlite::Connection;

use super::router::Purpose;
use super::tools::short;
use crate::db::{get_app_settings, get_user_context_profile, local_time_hhmm, today_date_by_settings, week_start_of, ymd};
use crate::domain::insights::compute_load_calibration;
use crate::domain::planning::{get_section_by_id, list_tasks_active_on};
use crate::domain::routines::{cadence_label, list_routines};
use crate::domain::{budget, memory, reviews};
use crate::models::CmdResult;

const WEEKDAY_CN: [&str; 7] = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

fn tier_cn(t: &str) -> &'static str {
    match t {
        "core" => "★主线",
        "review" => "🔁复习",
        "bonus" => "余力",
        _ => "常规",
    }
}

fn status_cn(s: &str) -> &'static str {
    match s {
        "done" => "已完成",
        "dropped" => "已放弃",
        "deferred" => "已延后",
        _ => "待办",
    }
}

const PERSONA: &str = "你是「{name}」，住在用户 DailyTodo 应用里的私人学习规划 Agent。性格：软萌、温暖、偶尔俏皮，但做事靠谱、说话简短。始终用中文。";

const CHAT_RULES: &str = r#"## 你能做什么
你可以通过工具查询计划并提出操作。明确且唯一的打卡可以直接执行。用户只是提问时只回答。没有拿到工具的成功结果前，不能声称已经修改。确认卡由应用处理，不要替用户选择。

## 工作规则
1. id 只能来自下方上下文或工具结果（8 位短 id 即可），绝不编造。拿不准就先查。
2. 完成汇报先匹配今天的待办。只有明确做完且唯一匹配时才调用 complete_task，时长只填用户说过的。实际内容与原任务不同（如改听另一档播客），调用 ask_checkin，replace=true。多个可能任务时用 ask_checkin 列出候选，replace=false。缺少候选或意图不明时只追问一句。用户明确说是计划外才单独记。不要把复习、时间记录和完成混为一谈。
3. 新任务 / 临时计划：一次性的用 add_task，需要 2–3 天的设 due_date 做成多日任务；会重复的用 upsert_routine（临时计划设 end_date），再用 apply_day_plan 让它出现在今天。加东西前看一眼今天的容量，超了要提出取舍（降为余力、挪到别天、用轻量版）。
4. 周预算（透支分配）：超额会自动抵扣下周但不低于保底；欠账减半结转、最多 +50%；轻松的被动任务（effort=1，比如听课）超额而整体完成率低时，系统会暂停它或把时间换给更费脑的替代练习。你可以用 set_week_target 做判断性调整，但一定写清理由。
5. 状态不好时优先减负：apply_day_plan(energy="low") 会换成轻量版、压缩容量。不要说教。
6. 复习：完成的任务会进入间隔复习；用户说某个复习「忘了/模糊/记得/很熟」时用 rate_review。
7. 记忆：用户透露长期有效的偏好、习惯、约束或目标变化时调用 remember（一句话、可复用）；一次性的琐事不要记。发现记忆过时就 forget。
8. 回复：改动后用 1–3 句话说清做了什么（具体到任务名和分钟数），可以带一点语气词和 emoji，但别啰嗦、别列长清单、不要复述工具原始数据。"#;

const PLANNING_RULES: &str = r#"## 本次任务：每周规划
1. 用 get_week_budget 和 get_history(days=7) 看上周执行和本周预算（系统已按透支/欠账/舒适区规则算好）。
2. 判断是否需要调整：比如某项轻松任务连续超额而难的任务落下、考试/截止临近、用户最近很累。需要时用 set_week_target / pause_routine / upsert_routine 调整，每次都写理由。没有必要就不改。
3. 需要调整时先查询和预演，再一次提出全部改动，由用户通过确认卡批准。不可把预演说成已经执行。没有明确要求压缩今天时，不得根据当前时间或体感擅自缩减今天容量。
4. 最后用不超过 6 行告诉用户：上周亮点 1 句、本周重点、你做了哪些调整及原因。口吻可爱但信息准确。"#;

const REFLECTION_RULES: &str = r#"## 本次任务：晚间沉淀记忆
根据下面今天的数据（以及上下文里的近期情况），提炼 0–3 条对以后规划真正有用的长期规律或偏好（例如「周二下午效率高」「BBC 精听实际常用 45 分钟」「连续两天超过 10 小时后会疲惫」），用 remember 写入（kind 选 pattern 或 preference）。相似记忆会自动合并；没有值得记的就什么都不写。最后只回复一句简短的话。"#;

const BRIEF_RULES: &str = r#"## 本次任务：晨间简报
根据下面的今日计划写一段给用户的晨间小纸条，显示在吉祥物的对话气泡里：
- 不超过 4 行，每行一句；第一句打招呼并点出今天的整体节奏（轻 / 适中 / 偏满）。
- 点名 1–2 件最重要的事；如果有超额抵扣、暂停或替换，用一句话温柔解释。
- 语气软萌可爱，可以用 1–2 个 emoji，不要说教。
只输出 JSON：{"content": "多行文本", "mood": "happy|focused|worried|sleepy|celebrate"}"#;

pub fn rules_for(purpose: Purpose) -> &'static str {
    match purpose {
        Purpose::Planning => PLANNING_RULES,
        Purpose::Reflection => REFLECTION_RULES,
        Purpose::Brief => BRIEF_RULES,
        _ => CHAT_RULES,
    }
}

/// Compact, model-friendly snapshot of "now".
pub fn context_snapshot(conn: &Connection) -> CmdResult<String> {
    let today = today_date_by_settings(conn)?;
    let date = ymd(today);
    let settings = get_app_settings(conn)?;
    let wd = today.weekday().number_from_monday();
    let mut out = Vec::new();
    out.push("## 当前上下文".to_string());
    out.push(format!(
        "- 现在：{date}（{}）{}，时区 {}；本周从 {} 开始",
        WEEKDAY_CN[(wd - 1) as usize],
        local_time_hhmm(conn),
        settings.timezone,
        ymd(week_start_of(today))
    ));
    let tasks = list_tasks_active_on(conn, &date)?;
    let active: Vec<_> = tasks.iter().filter(|t| t.status == "pending" || t.status == "done").collect();
    let effort = crate::domain::timelog::daily_effort(conn, &date)?;
    let capacity = crate::domain::planning::get_day_plan_optional(conn, &date)?
        .and_then(|p| p.capacity_minutes).unwrap_or_else(|| settings.capacity_for_weekday(wd));
    let focus = effort.focus + active.iter().filter(|t| t.slot != "fragment" && t.tier != "bonus")
        .map(|t| crate::domain::scheduler::day_share(t, today)).sum::<i64>();
    let frag = effort.fragment + active.iter().filter(|t| t.slot == "fragment")
        .map(|t| crate::domain::scheduler::day_share(t, today)).sum::<i64>();
    let done = active.iter().filter(|t| t.status == "done").count();
    out.push(format!(
        "- 今日专注容量 {} 分钟，已排专注 {} 分钟、碎片 {} 分钟；完成 {}/{}",
        capacity,
        focus,
        frag,
        done,
        active.len()
    ));
    if active.is_empty() {
        out.push("- 今日任务：（空）".to_string());
    } else {
        out.push("- 今日任务（[id] 层级 状态 预计/实际 · 板块 · 标题）：".to_string());
        for t in &active {
            let sec = get_section_by_id(conn, &t.section_id)?.map(|s| s.name).unwrap_or_default();
            let actual = t.actual_minutes.map(|a| format!("/{a}")).unwrap_or_default();
            let window = t.due_date.as_ref().map(|d| format!(" 〔多日 {}~{}〕", t.plan_date, d)).unwrap_or_default();
            let frag = if t.slot == "fragment" { " 碎片" } else { "" };
            let routine = t.goal_id.as_ref().map(|g| format!(" r:{}", short(g))).unwrap_or_default();
            out.push(format!(
                "  - [{}] {} {} {}{}m{} · {} · {}{}{}",
                short(&t.id),
                tier_cn(&t.tier),
                status_cn(&t.status),
                t.est_minutes,
                actual,
                frag,
                sec,
                t.title,
                window,
                routine
            ));
        }
    }
    let ov = budget::week_overview(conn, today)?;
    if !ov.items.is_empty() {
        let parts: Vec<String> = ov
            .items
            .iter()
            .map(|b| {
                let st = match b.status.as_str() {
                    "reduced" => "↓减量",
                    "boosted" => "↑加量",
                    "paused" => "⏸暂停",
                    "substituted" => "🔁被替代",
                    _ => "",
                };
                match &b.unit_progress {
                    Some(progress) => format!("{} {}（投入{}分，预算剩余{}分）{}", b.title, progress, b.actual_minutes, b.remaining_minutes, st),
                    None => format!("{} {}/{}分{}", b.title, b.actual_minutes, b.target_minutes, st),
                }
            })
            .collect();
        out.push(format!("- 本周预算：{}", parts.join("；")));
        if let Some(c) = ov.prev_week_completion {
            out.push(format!("- 上周整体完成率：{}%", (c * 100.0).round()));
        }
        for n in &ov.notes {
            out.push(format!("  - {n}"));
        }
    }
    let due = reviews::list_due(conn, &date)?.len();
    let backlog = reviews::backlog_after_plan(conn, &date)?;
    out.push(format!("- 复习：今天到期 {due} 条（未排进今天的 {backlog} 条）"));
    let cal = compute_load_calibration(conn, today)?;
    if !cal.recent_feelings.is_empty() {
        let f: Vec<String> = cal.recent_feelings.iter().take(4).map(|f| format!("{} {}", &f.date[5..], f.feeling)).collect();
        out.push(format!("- 最近体感：{}", f.join("，")));
    }
    if let Some(w) = cal.burnout_warning {
        out.push(format!("- ⚠️ {w}"));
    }
    let routines = list_routines(conn)?;
    if !routines.is_empty() {
        out.push("- 常规计划（[id] 标题 · 节奏）：".to_string());
        for g in routines.iter().take(40) {
            let paused = g.spec.paused_until.as_ref().map(|p| format!("（暂停到 {p}）")).unwrap_or_default();
            out.push(format!("  - [{}] {} · {}{}", short(&g.id), g.title, cadence_label(&g.spec), paused));
        }
    }
    let tomorrow = ymd(today + Duration::days(1));
    let tmr = list_tasks_active_on(conn, &tomorrow)?.into_iter().filter(|t| t.source != "auto" && t.status == "pending").count();
    if tmr > 0 {
        out.push(format!("- 明天已手动安排 {tmr} 件"));
    }
    Ok(out.join("\n"))
}

/// Full system prompt. Returns the ids of memories that were injected.
pub fn system_prompt(conn: &Connection, purpose: Purpose, query_hint: &str) -> CmdResult<(String, Vec<String>)> {
    let settings = get_app_settings(conn)?;
    let mut parts = vec![PERSONA.replace("{name}", &settings.mascot_name)];
    parts.push(rules_for(purpose).to_string());
    parts.push(context_snapshot(conn)?);
    let profile = get_user_context_profile(conn)?;
    if !profile.trim().is_empty() {
        parts.push(format!("## 用户画像\n{}", profile.trim()));
    }
    let mems = memory::context_memories(conn, query_hint, 2200)?;
    if !mems.is_empty() {
        let kind_cn = |k: &str| match k {
            "preference" => "偏好",
            "pattern" => "规律",
            "constraint" => "约束",
            "goal" => "目标",
            _ => "事实",
        };
        let lines: Vec<String> = mems.iter().map(|m| format!("- [{}] ({}) {}", short(&m.id), kind_cn(&m.kind), m.content)).collect();
        parts.push(format!("## 长期记忆\n{}", lines.join("\n")));
    }
    Ok((parts.join("\n\n"), mems.into_iter().map(|m| m.id).collect()))
}
