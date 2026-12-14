use chrono::Duration;
use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::db::{now_utc, parse_date, round_points, today_date_by_settings};
use crate::domain::ledger::{current_balance, record_coin_delta, soft_delete_ledger_by_source};
use crate::models::{
    CmdResult, HabitBundle, HabitBundleItem, HabitCheckinResult, HabitGroup, HabitGroupInput,
    HabitLog, HabitOption, RedemptionLog, RewardInput, RewardItem,
};

pub fn list_habit_groups(
    conn: &Connection,
    date_opt: Option<&str>,
    include_archived: bool,
) -> CmdResult<Vec<HabitGroup>> {
    let log_date = match date_opt {
        Some(d) if !d.trim().is_empty() => {
            parse_date(d)?;
            d.trim().to_string()
        }
        _ => today_date_by_settings(conn)?.format("%Y-%m-%d").to_string(),
    };

    let sql = if include_archived {
        "SELECT id, name, mode, section_id, is_archived, sort_order, created_at, updated_at
         FROM habit_groups WHERE deleted_at IS NULL
         ORDER BY is_archived ASC, sort_order ASC, created_at ASC"
    } else {
        "SELECT id, name, mode, section_id, is_archived, sort_order, created_at, updated_at
         FROM habit_groups WHERE deleted_at IS NULL AND is_archived = 0
         ORDER BY sort_order ASC, created_at ASC"
    };

    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let mut groups: Vec<HabitGroup> = stmt
        .query_map([], |row| {
            Ok(HabitGroup {
                id: row.get(0)?,
                name: row.get(1)?,
                mode: row.get(2)?,
                section_id: row.get(3)?,
                is_archived: row.get::<_, i64>(4)? != 0,
                sort_order: row.get(5)?,
                options: Vec::new(),
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    for group in &mut groups {
        let mut opt_stmt = conn
            .prepare(
                "SELECT o.id, o.group_id, o.label, o.points, o.daily_limit, o.sort_order,
                        COALESCE((
                            SELECT SUM(l.count) FROM habit_logs l
                            WHERE l.option_id = o.id AND l.log_date = ?2 AND l.deleted_at IS NULL
                        ), 0) AS today_count
                 FROM habit_options o
                 WHERE o.group_id = ?1 AND o.deleted_at IS NULL
                 ORDER BY o.sort_order ASC, o.created_at ASC",
            )
            .map_err(|e| e.to_string())?;
        group.options = opt_stmt
            .query_map(params![group.id, log_date], |row| {
                Ok(HabitOption {
                    id: row.get(0)?,
                    group_id: row.get(1)?,
                    label: row.get(2)?,
                    points: row.get(3)?,
                    daily_limit: row.get(4)?,
                    sort_order: row.get(5)?,
                    today_count: row.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
    }

    Ok(groups)
}

pub fn upsert_habit_group(conn: &Connection, input: HabitGroupInput) -> CmdResult<HabitGroup> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err("习惯名称不能为空".to_string());
    }
    if input.options.is_empty() {
        return Err("至少需要一个习惯档位或计分项".to_string());
    }
    let mode = if input.mode == "tiered" {
        "tiered"
    } else {
        "counter"
    };
    let archived = input.is_archived.unwrap_or(false);
    let ts = now_utc();

    let group_id = if let Some(id) = input.id.filter(|s| !s.trim().is_empty()) {
        conn.execute(
            "UPDATE habit_groups
             SET name = ?2, mode = ?3, section_id = ?4, is_archived = ?5, updated_at = ?6
             WHERE id = ?1 AND deleted_at IS NULL",
            params![id, name, mode, input.section_id, i64::from(archived), ts],
        )
        .map_err(|e| e.to_string())?;
        id
    } else {
        let next_order: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM habit_groups WHERE deleted_at IS NULL",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO habit_groups(id, name, mode, section_id, is_archived, sort_order, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![id, name, mode, input.section_id, i64::from(archived), next_order, ts, ts],
        )
        .map_err(|e| e.to_string())?;
        id
    };

    let mut kept_ids: Vec<String> = Vec::new();
    for (idx, opt) in input.options.iter().enumerate() {
        let label = if opt.label.trim().is_empty() {
            name.to_string()
        } else {
            opt.label.trim().to_string()
        };
        let pts = round_points(opt.points);
        let limit = opt.daily_limit.filter(|v| *v > 0);
        if let Some(opt_id) = opt.id.as_ref().filter(|s| !s.trim().is_empty()) {
            conn.execute(
                "UPDATE habit_options
                 SET label = ?2, points = ?3, daily_limit = ?4, sort_order = ?5, updated_at = ?6, deleted_at = NULL
                 WHERE id = ?1 AND group_id = ?7",
                params![opt_id, label, pts, limit, idx as i64, ts, group_id],
            )
            .map_err(|e| e.to_string())?;
            kept_ids.push(opt_id.clone());
        } else {
            let opt_id = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO habit_options(id, group_id, label, points, daily_limit, sort_order, created_at, updated_at)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![opt_id, group_id, label, pts, limit, idx as i64, ts, ts],
            )
            .map_err(|e| e.to_string())?;
            kept_ids.push(opt_id);
        }
    }

    // Soft-delete removed options
    let mut existing_opt_stmt = conn
        .prepare("SELECT id FROM habit_options WHERE group_id = ?1 AND deleted_at IS NULL")
        .map_err(|e| e.to_string())?;
    let existing_ids: Vec<String> = existing_opt_stmt
        .query_map(params![group_id], |r| r.get(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    for old_id in existing_ids {
        if !kept_ids.contains(&old_id) {
            conn.execute(
                "UPDATE habit_options SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
                params![old_id, ts],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    list_habit_groups(conn, None, true)?
        .into_iter()
        .find(|g| g.id == group_id)
        .ok_or_else(|| "保存习惯失败".to_string())
}

pub fn delete_habit_group(conn: &Connection, group_id: &str) -> CmdResult<()> {
    let ts = now_utc();
    conn.execute(
        "UPDATE habit_groups SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![group_id, ts],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE habit_options SET deleted_at = ?2, updated_at = ?2 WHERE group_id = ?1",
        params![group_id, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Rapid +/- check-in for counter habits or single-select switch for tiered habits (like sleep time).
pub fn log_habit_delta(
    conn: &Connection,
    group_id: &str,
    option_id: &str,
    delta_count: i64,
    date_opt: Option<&str>,
    note: Option<&str>,
) -> CmdResult<HabitCheckinResult> {
    if delta_count == 0 {
        return Err("打卡次数变化不能为 0".to_string());
    }
    let log_date = match date_opt {
        Some(d) if !d.trim().is_empty() => {
            parse_date(d)?;
            d.trim().to_string()
        }
        _ => today_date_by_settings(conn)?.format("%Y-%m-%d").to_string(),
    };

    let (group_name, mode): (String, String) = conn
        .query_row(
            "SELECT name, mode FROM habit_groups WHERE id = ?1 AND deleted_at IS NULL",
            params![group_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "习惯不存在".to_string())?;

    let (opt_label, opt_points, daily_limit): (String, f64, Option<i64>) = conn
        .query_row(
            "SELECT label, points, daily_limit FROM habit_options WHERE id = ?1 AND group_id = ?2 AND deleted_at IS NULL",
            params![option_id, group_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "习惯选项不存在".to_string())?;

    let ts = now_utc();

    // Tiered mode (e.g. sleep time): mutually exclusive per day!
    if mode == "tiered" {
        let mut prev_stmt = conn
            .prepare(
                "SELECT id, option_id FROM habit_logs
                 WHERE group_id = ?1 AND log_date = ?2 AND deleted_at IS NULL",
            )
            .map_err(|e| e.to_string())?;
        let prev_logs: Vec<(String, String)> = prev_stmt
            .query_map(params![group_id, log_date], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let was_same_option = prev_logs.iter().any(|(_, oid)| oid == option_id);
        for (log_id, _) in &prev_logs {
            conn.execute(
                "UPDATE habit_logs SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
                params![log_id, ts],
            )
            .map_err(|e| e.to_string())?;
            let _ = soft_delete_ledger_by_source(conn, "habit", log_id)?;
        }

        if delta_count < 0 || was_same_option {
            return Ok(HabitCheckinResult {
                applied_delta: 0.0,
                coin_balance: current_balance(conn)?,
                today_count: 0,
            });
        }

        let log_id = Uuid::new_v4().to_string();
        let clean_note = note.and_then(|n| {
            let t = n.trim();
            if t.is_empty() { None } else { Some(t.to_string()) }
        });
        conn.execute(
            "INSERT INTO habit_logs(id, log_date, group_id, option_id, count, points_delta, note, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, 1, ?5, ?6, ?7, ?8)",
            params![log_id, log_date, group_id, option_id, opt_points, clean_note, ts, ts],
        )
        .map_err(|e| e.to_string())?;

        let (applied, bal) = record_coin_delta(
            conn,
            "habit",
            &log_id,
            opt_points,
            Some(&format!("习惯：{group_name} · {opt_label}")),
        )?;
        return Ok(HabitCheckinResult {
            applied_delta: applied,
            coin_balance: bal,
            today_count: 1,
        });
    }

    // Counter mode: rapid +N / -1 stepper
    let current_today: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(count), 0) FROM habit_logs
             WHERE option_id = ?1 AND log_date = ?2 AND deleted_at IS NULL",
            params![option_id, log_date],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    if delta_count < 0 {
        if current_today <= 0 {
            return Ok(HabitCheckinResult {
                applied_delta: 0.0,
                coin_balance: current_balance(conn)?,
                today_count: 0,
            });
        }
        // Undo most recent log row for this option today
        let latest: Option<(String, i64, f64)> = conn
            .query_row(
                "SELECT id, count, points_delta FROM habit_logs
                 WHERE option_id = ?1 AND log_date = ?2 AND deleted_at IS NULL
                 ORDER BY created_at DESC LIMIT 1",
                params![option_id, log_date],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some((log_id, cnt, _)) = latest {
            let remove = (-delta_count).min(cnt);
            if remove >= cnt {
                conn.execute(
                    "UPDATE habit_logs SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
                    params![log_id, ts],
                )
                .map_err(|e| e.to_string())?;
                let _ = soft_delete_ledger_by_source(conn, "habit", &log_id)?;
            } else {
                let remain = cnt - remove;
                let new_pts = round_points(opt_points * remain as f64);
                conn.execute(
                    "UPDATE habit_logs SET count = ?2, points_delta = ?3, updated_at = ?4 WHERE id = ?1",
                    params![log_id, remain, new_pts, ts],
                )
                .map_err(|e| e.to_string())?;
                let _ = soft_delete_ledger_by_source(conn, "habit", &log_id)?;
                if new_pts != 0.0 {
                    let _ = record_coin_delta(
                        conn,
                        "habit",
                        &log_id,
                        new_pts,
                        Some(&format!("习惯：{group_name} ×{remain}")),
                    )?;
                }
            }
        }
        let next_cnt: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(count), 0) FROM habit_logs
                 WHERE option_id = ?1 AND log_date = ?2 AND deleted_at IS NULL",
                params![option_id, log_date],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        return Ok(HabitCheckinResult {
            applied_delta: 0.0,
            coin_balance: current_balance(conn)?,
            today_count: next_cnt,
        });
    }

    let allowed_add = match daily_limit {
        Some(lim) => {
            let remaining = (lim - current_today).max(0);
            if remaining == 0 {
                return Err(format!("「{group_name}」已达到今日上限 ({lim} 次)"));
            }
            delta_count.min(remaining)
        }
        None => delta_count,
    };

    let raw_delta = round_points(opt_points * allowed_add as f64);
    let log_id = Uuid::new_v4().to_string();
    let clean_note = note.and_then(|n| {
        let t = n.trim();
        if t.is_empty() { None } else { Some(t.to_string()) }
    });
    conn.execute(
        "INSERT INTO habit_logs(id, log_date, group_id, option_id, count, points_delta, note, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![log_id, log_date, group_id, option_id, allowed_add, raw_delta, clean_note, ts, ts],
    )
    .map_err(|e| e.to_string())?;

    let (applied, bal) = record_coin_delta(
        conn,
        "habit",
        &log_id,
        raw_delta,
        Some(&format!("习惯：{group_name} ×{allowed_add}")),
    )?;
    Ok(HabitCheckinResult {
        applied_delta: applied,
        coin_balance: bal,
        today_count: current_today + allowed_add,
    })
}

pub fn list_habit_bundles(conn: &Connection) -> CmdResult<Vec<HabitBundle>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, items_json, sort_order, created_at, updated_at
             FROM habit_bundles WHERE deleted_at IS NULL
             ORDER BY sort_order ASC, created_at ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            let raw: String = row.get(2)?;
            let items = serde_json::from_str::<Vec<HabitBundleItem>>(&raw).unwrap_or_default();
            Ok(HabitBundle {
                id: row.get(0)?,
                name: row.get(1)?,
                items,
                sort_order: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

pub fn upsert_habit_bundle(
    conn: &Connection,
    id: Option<String>,
    name: String,
    items: Vec<HabitBundleItem>,
) -> CmdResult<HabitBundle> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("组合名称不能为空".to_string());
    }
    if items.is_empty() {
        return Err("组合至少包含一项习惯".to_string());
    }
    let items_json = serde_json::to_string(&items).map_err(|e| e.to_string())?;
    let ts = now_utc();

    let final_id = if let Some(eid) = id.filter(|s| !s.trim().is_empty()) {
        conn.execute(
            "UPDATE habit_bundles SET name = ?2, items_json = ?3, updated_at = ?4 WHERE id = ?1 AND deleted_at IS NULL",
            params![eid, trimmed, items_json, ts],
        )
        .map_err(|e| e.to_string())?;
        eid
    } else {
        let next_order: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM habit_bundles WHERE deleted_at IS NULL",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let nid = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO habit_bundles(id, name, items_json, sort_order, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
            params![nid, trimmed, items_json, next_order, ts, ts],
        )
        .map_err(|e| e.to_string())?;
        nid
    };

    list_habit_bundles(conn)?
        .into_iter()
        .find(|b| b.id == final_id)
        .ok_or_else(|| "保存组合失败".to_string())
}

pub fn delete_habit_bundle(conn: &Connection, id: &str) -> CmdResult<()> {
    let ts = now_utc();
    conn.execute(
        "UPDATE habit_bundles SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn execute_habit_batch(
    conn: &Connection,
    items: &[HabitBundleItem],
    date_opt: Option<&str>,
    note: Option<&str>,
) -> CmdResult<(f64, f64, i64)> {
    let mut total_applied = 0.0;
    let mut succeeded = 0_i64;
    for item in items {
        if item.count <= 0 {
            continue;
        }
        if let Ok(res) = log_habit_delta(conn, &item.group_id, &item.option_id, item.count, date_opt, note) {
            total_applied = round_points(total_applied + res.applied_delta);
            succeeded += 1;
        }
    }
    Ok((total_applied, current_balance(conn)?, succeeded))
}

pub fn list_habit_logs(conn: &Connection, limit: i64) -> CmdResult<Vec<HabitLog>> {
    let cap = limit.clamp(1, 500);
    let mut stmt = conn
        .prepare(
            "SELECT l.id, l.log_date, l.group_id, COALESCE(g.name, '(已删除习惯)'),
                    l.option_id, COALESCE(o.label, ''), l.count, l.points_delta, l.note, l.created_at
             FROM habit_logs l
             LEFT JOIN habit_groups g ON g.id = l.group_id
             LEFT JOIN habit_options o ON o.id = l.option_id
             WHERE l.deleted_at IS NULL
             ORDER BY l.created_at DESC
             LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![cap], |row| {
            Ok(HabitLog {
                id: row.get(0)?,
                log_date: row.get(1)?,
                group_id: row.get(2)?,
                group_name: row.get(3)?,
                option_id: row.get(4)?,
                option_label: row.get(5)?,
                count: row.get(6)?,
                points_delta: row.get(7)?,
                note: row.get(8)?,
                created_at: row.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

// ── Rewards Mall ──

pub fn list_rewards(conn: &Connection) -> CmdResult<Vec<RewardItem>> {
    let today = today_date_by_settings(conn)?;
    let today_str = today.format("%Y-%m-%d").to_string();

    let mut stmt = conn
        .prepare(
            "SELECT id, name, cost_points, limit_type, window_days, max_redeem_in_window, sort_order, created_at, updated_at
             FROM rewards WHERE deleted_at IS NULL
             ORDER BY sort_order ASC, created_at ASC",
        )
        .map_err(|e| e.to_string())?;
    let mut items: Vec<RewardItem> = stmt
        .query_map([], |row| {
            Ok(RewardItem {
                id: row.get(0)?,
                name: row.get(1)?,
                cost_points: row.get(2)?,
                limit_type: row.get(3)?,
                window_days: row.get(4)?,
                max_redeem_in_window: row.get(5)?,
                sort_order: row.get(6)?,
                redeemed_in_window: 0,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    for item in &mut items {
        if item.limit_type == "window" {
            if let Some(wd) = item.window_days {
                let start = (today - Duration::days((wd - 1).max(0)))
                    .format("%Y-%m-%d")
                    .to_string();
                let count: i64 = conn
                    .query_row(
                        "SELECT COUNT(1) FROM redemptions
                         WHERE reward_id = ?1 AND deleted_at IS NULL
                           AND substr(redeemed_at, 1, 10) >= ?2
                           AND substr(redeemed_at, 1, 10) <= ?3",
                        params![item.id, start, today_str],
                        |r| r.get(0),
                    )
                    .unwrap_or(0);
                item.redeemed_in_window = count;
            }
        }
    }

    Ok(items)
}

pub fn upsert_reward(conn: &Connection, input: RewardInput) -> CmdResult<RewardItem> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err("奖励名称不能为空".to_string());
    }
    let cost = round_points(input.cost_points.max(0.0));
    let limit_type = if input.limit_type == "window" {
        "window"
    } else {
        "unlimited"
    };
    let (wd, max_r) = if limit_type == "window" {
        (
            Some(input.window_days.unwrap_or(7).max(1)),
            Some(input.max_redeem_in_window.unwrap_or(1).max(1)),
        )
    } else {
        (None, None)
    };
    let ts = now_utc();

    let final_id = if let Some(id) = input.id.filter(|s| !s.trim().is_empty()) {
        conn.execute(
            "UPDATE rewards
             SET name = ?2, cost_points = ?3, limit_type = ?4, window_days = ?5, max_redeem_in_window = ?6, updated_at = ?7
             WHERE id = ?1 AND deleted_at IS NULL",
            params![id, name, cost, limit_type, wd, max_r, ts],
        )
        .map_err(|e| e.to_string())?;
        id
    } else {
        let next_order: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM rewards WHERE deleted_at IS NULL",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO rewards(id, name, cost_points, limit_type, window_days, max_redeem_in_window, sort_order, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![id, name, cost, limit_type, wd, max_r, next_order, ts, ts],
        )
        .map_err(|e| e.to_string())?;
        id
    };

    list_rewards(conn)?
        .into_iter()
        .find(|r| r.id == final_id)
        .ok_or_else(|| "保存奖励失败".to_string())
}

pub fn delete_reward(conn: &Connection, id: &str) -> CmdResult<()> {
    let ts = now_utc();
    conn.execute(
        "UPDATE rewards SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn redeem_reward(conn: &Connection, reward_id: &str) -> CmdResult<(RedemptionLog, f64)> {
    let item = list_rewards(conn)?
        .into_iter()
        .find(|r| r.id == reward_id)
        .ok_or_else(|| "奖励不存在".to_string())?;

    if item.limit_type == "window" {
        if let Some(max_r) = item.max_redeem_in_window {
            if item.redeemed_in_window >= max_r {
                return Err("该奖励已达到周期限购上限".to_string());
            }
        }
    }

    let bal = current_balance(conn)?;
    if bal + 1e-6 < item.cost_points {
        return Err(format!(
            "金币不足（当前 {:.0}，需要 {:.0}）",
            bal, item.cost_points
        ));
    }

    let id = Uuid::new_v4().to_string();
    let ts = now_utc();
    // Window limits use the local calendar prefix. Preserve the actual offset too.
    let timezone = crate::db::get_app_settings(conn)?.timezone;
    let instant = chrono::DateTime::parse_from_rfc3339(&ts).map_err(|e| e.to_string())?;
    let redeemed_at = match timezone.trim().parse::<chrono_tz::Tz>() {
        Ok(tz) => instant.with_timezone(&tz).to_rfc3339(),
        Err(_) => instant.with_timezone(&chrono::Local).to_rfc3339(),
    };

    conn.execute(
        "INSERT INTO redemptions(id, reward_id, reward_name_snapshot, cost_points, redeemed_at, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, item.id, item.name, item.cost_points, redeemed_at, ts, ts],
    )
    .map_err(|e| e.to_string())?;

    let (_, new_bal) = record_coin_delta(
        conn,
        "reward",
        &id,
        -item.cost_points,
        Some(&format!("兑换奖励：{}", item.name)),
    )?;

    Ok((
        RedemptionLog {
            id,
            reward_id: item.id,
            reward_name_snapshot: item.name,
            cost_points: item.cost_points,
            redeemed_at,
        },
        new_bal,
    ))
}

pub fn list_redemptions(conn: &Connection, limit: i64) -> CmdResult<Vec<RedemptionLog>> {
    let cap = limit.clamp(1, 500);
    let mut stmt = conn
        .prepare(
            "SELECT id, reward_id, reward_name_snapshot, cost_points, redeemed_at
             FROM redemptions WHERE deleted_at IS NULL
             ORDER BY created_at DESC LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![cap], |row| {
            Ok(RedemptionLog {
                id: row.get(0)?,
                reward_id: row.get(1)?,
                reward_name_snapshot: row.get(2)?,
                cost_points: row.get(3)?,
                redeemed_at: row.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}
