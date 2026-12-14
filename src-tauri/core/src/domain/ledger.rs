use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::db::{get_app_settings, now_utc, round_points};
use crate::models::{CmdResult, CoinLedgerEntry};

/// Returns the current spendable coin balance. Always guaranteed >= 0.0.
pub fn current_balance(conn: &Connection) -> CmdResult<f64> {
    let raw: f64 = conn
        .query_row(
            "SELECT COALESCE(SUM(applied_delta), 0.0) FROM coin_ledger WHERE deleted_at IS NULL",
            [],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(round_points(raw.max(0.0)))
}

/// Appends a coin ledger entry. Negative deltas are automatically clamped so balance never drops below 0.
pub fn record_coin_delta(
    conn: &Connection,
    source_type: &str,
    source_id: &str,
    raw_delta: f64,
    note: Option<&str>,
) -> CmdResult<(f64, f64)> {
    let raw_rounded = round_points(raw_delta);
    let bal_before = current_balance(conn)?;
    let applied = if raw_rounded >= 0.0 {
        raw_rounded
    } else {
        let max_deduct = bal_before.min(-raw_rounded);
        round_points(-max_deduct)
    };

    let ts = now_utc();
    conn.execute(
        "INSERT INTO coin_ledger(id, source_type, source_id, raw_delta, applied_delta, note, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            Uuid::new_v4().to_string(),
            source_type,
            source_id,
            raw_rounded,
            applied,
            note,
            ts,
            ts
        ],
    )
    .map_err(|e| e.to_string())?;

    let new_bal = current_balance(conn)?;
    Ok((applied, new_bal))
}

/// Soft-deletes active ledger entries matching (source_type, source_id), e.g., when unchecking a task.
pub fn soft_delete_ledger_by_source(
    conn: &Connection,
    source_type: &str,
    source_id: &str,
) -> CmdResult<f64> {
    let ts = now_utc();
    conn.execute(
        "UPDATE coin_ledger
         SET deleted_at = ?3, updated_at = ?3
         WHERE source_type = ?1 AND source_id = ?2 AND deleted_at IS NULL",
        params![source_type, source_id, ts],
    )
    .map_err(|e| e.to_string())?;
    current_balance(conn)
}

/// Checks if all active core tasks for `plan_date` are completed.
/// If so, refunds any unsettled MIT stake and awards the MIT completion bonus once.
/// Returns `(mit_bonus_awarded, mit_stake_refunded)`.
pub fn evaluate_mit_settlement(conn: &Connection, plan_date: &str) -> CmdResult<(f64, f64)> {
    let day_plan: Option<(String, f64, bool, bool)> = conn
        .query_row(
            "SELECT id, mit_stake_coins, mit_stake_settled, mit_bonus_awarded
             FROM day_plans
             WHERE plan_date = ?1 AND deleted_at IS NULL",
            params![plan_date],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get::<_, i64>(2)? != 0,
                    row.get::<_, i64>(3)? != 0,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let Some((day_plan_id, stake_coins, stake_settled, bonus_awarded)) = day_plan else {
        return Ok((0.0, 0.0));
    };

    let (core_total, core_done, core_points_sum): (i64, i64, f64) = conn
        .query_row(
            "SELECT
                COUNT(1),
                COALESCE(SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'done' THEN points ELSE 0.0 END), 0.0)
             FROM tasks
             WHERE plan_date = ?1
               AND tier = 'core'
               AND status IN ('pending', 'done')
               AND deleted_at IS NULL",
            params![plan_date],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(|e| e.to_string())?;

    if core_total == 0 || core_done < core_total {
        return Ok((0.0, 0.0));
    }

    let mut refunded = 0.0;
    let mut bonus = 0.0;
    let ts = now_utc();

    if stake_coins > 0.0 && !stake_settled {
        let (applied, _) = record_coin_delta(
            conn,
            "mit_stake_refund",
            &day_plan_id,
            stake_coins,
            Some(&format!("{plan_date} 主线达成，退还承诺押注")),
        )?;
        refunded = applied;
        conn.execute(
            "UPDATE day_plans SET mit_stake_settled = 1, updated_at = ?2 WHERE id = ?1",
            params![day_plan_id, ts],
        )
        .map_err(|e| e.to_string())?;
    }

    if !bonus_awarded {
        let settings = get_app_settings(conn)?;
        let bonus_raw = round_points(core_points_sum * settings.mit_bonus_rate.clamp(0.0, 2.0));
        if bonus_raw > 0.0 {
            let (applied, _) = record_coin_delta(
                conn,
                "mit_bonus",
                &day_plan_id,
                bonus_raw,
                Some(&format!("{plan_date} 主线全部达成全勤加成")),
            )?;
            bonus = applied;
        }
        conn.execute(
            "UPDATE day_plans SET mit_bonus_awarded = 1, updated_at = ?2 WHERE id = ?1",
            params![day_plan_id, ts],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok((bonus, refunded))
}

pub fn list_coin_ledger(conn: &Connection, limit: i64) -> CmdResult<Vec<CoinLedgerEntry>> {
    let cap = limit.clamp(1, 5000);
    let mut stmt = conn
        .prepare(
            "SELECT id, source_type, source_id, raw_delta, applied_delta, note, created_at
             FROM coin_ledger
             WHERE deleted_at IS NULL
             ORDER BY created_at DESC
             LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![cap], |row| {
            Ok(CoinLedgerEntry {
                id: row.get(0)?,
                source_type: row.get(1)?,
                source_id: row.get(2)?,
                raw_delta: row.get(3)?,
                applied_delta: row.get(4)?,
                note: row.get(5)?,
                created_at: row.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}
