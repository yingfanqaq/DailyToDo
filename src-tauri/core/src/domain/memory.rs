//! Long-term memory for the agent: preferences, facts, observed patterns and
//! constraints. Small enough to rank in Rust (no embeddings needed).

use rusqlite::{params, Connection, OptionalExtension};

use crate::db::{new_id, now_utc};
use crate::models::{CmdResult, Memory, MemoryInput};

const COLS: &str = "id, kind, content, importance, pinned, source, use_count, last_used_at, created_at, updated_at";

fn row_to_memory(r: &rusqlite::Row<'_>) -> rusqlite::Result<Memory> {
    Ok(Memory {
        id: r.get(0)?,
        kind: r.get(1)?,
        content: r.get(2)?,
        importance: r.get(3)?,
        pinned: r.get::<_, i64>(4)? != 0,
        source: r.get(5)?,
        use_count: r.get(6)?,
        last_used_at: r.get(7)?,
        created_at: r.get(8)?,
        updated_at: r.get(9)?,
    })
}

pub fn normalize_kind(kind: &str) -> &'static str {
    match kind.trim() {
        "preference" => "preference",
        "pattern" => "pattern",
        "goal" => "goal",
        "constraint" => "constraint",
        _ => "fact",
    }
}

pub fn get_memory(conn: &Connection, id: &str) -> CmdResult<Option<Memory>> {
    conn.query_row(
        &format!("SELECT {COLS} FROM memories WHERE id = ?1 AND deleted_at IS NULL"),
        params![id],
        row_to_memory,
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn list_memories(conn: &Connection) -> CmdResult<Vec<Memory>> {
    let mut stmt = conn
        .prepare(&format!(
            "SELECT {COLS} FROM memories WHERE deleted_at IS NULL ORDER BY pinned DESC, importance DESC, updated_at DESC"
        ))
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], row_to_memory)
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

fn similarity(a: &str, b: &str) -> f64 {
    let ca: Vec<char> = a.chars().filter(|c| !c.is_whitespace() && !c.is_ascii_punctuation()).collect();
    let cb: Vec<char> = b.chars().filter(|c| !c.is_whitespace() && !c.is_ascii_punctuation()).collect();
    if ca.len() < 2 || cb.len() < 2 {
        return if ca == cb { 1.0 } else { 0.0 };
    }
    let grams = |v: &[char]| -> Vec<(char, char)> { v.windows(2).map(|w| (w[0], w[1])).collect() };
    let ga = grams(&ca);
    let mut gb = grams(&cb);
    let total = ga.len() + gb.len();
    let mut inter = 0;
    for g in ga {
        if let Some(pos) = gb.iter().position(|x| *x == g) {
            gb.swap_remove(pos);
            inter += 1;
        }
    }
    2.0 * inter as f64 / total as f64
}

/// Insert or update. Near-duplicates (bigram similarity ≥ 0.8) are merged
/// instead of piling up.
pub fn upsert_memory(conn: &Connection, input: MemoryInput, source: &str) -> CmdResult<Memory> {
    let content = input.content.trim();
    if content.is_empty() {
        return Err("记忆内容不能为空".to_string());
    }
    if content.chars().count() > 400 {
        return Err("记忆太长了，请提炼成一两句话（≤400 字）".to_string());
    }
    let kind = normalize_kind(&input.kind);
    let importance = input.importance.unwrap_or(3).clamp(1, 5);
    let ts = now_utc();
    let target_id = match input.id.filter(|s| !s.trim().is_empty()) {
        Some(id) => Some(id),
        None => list_memories(conn)?
            .into_iter()
            .find(|m| similarity(&m.content, content) >= 0.8)
            .map(|m| m.id),
    };
    if let Some(id) = target_id {
        conn.execute(
            "UPDATE memories SET kind = ?2, content = ?3, importance = MAX(importance, ?4),
               pinned = COALESCE(?5, pinned), updated_at = ?6 WHERE id = ?1",
            params![id, kind, content, importance, input.pinned.map(i64::from), ts],
        )
        .map_err(|e| e.to_string())?;
        return get_memory(conn, &id)?.ok_or_else(|| "记忆不存在".to_string());
    }
    let id = new_id();
    conn.execute(
        "INSERT INTO memories(id, kind, content, importance, pinned, source, use_count, last_used_at, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, 0, NULL, ?7, ?7)",
        params![id, kind, content, importance, i64::from(input.pinned.unwrap_or(false)), source, ts],
    )
    .map_err(|e| e.to_string())?;
    get_memory(conn, &id)?.ok_or_else(|| "写入记忆失败".to_string())
}

pub fn delete_memory(conn: &Connection, id: &str) -> CmdResult<()> {
    conn.execute(
        "UPDATE memories SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Memories worth putting into the system prompt: all pinned ones plus the
/// best-ranked others, within a character budget.
pub fn context_memories(conn: &Connection, query: &str, char_budget: usize) -> CmdResult<Vec<Memory>> {
    let mut all = list_memories(conn)?;
    let q = query.to_lowercase();
    let score = |m: &Memory| -> f64 {
        let mut s = m.importance as f64;
        if m.pinned {
            s += 100.0;
        }
        if !q.is_empty() {
            s += similarity(&m.content.to_lowercase(), &q) * 4.0;
            if m.content.split(|c: char| !c.is_alphanumeric()).any(|w| w.len() >= 2 && q.contains(&w.to_lowercase())) {
                s += 1.0;
            }
        }
        if m.kind == "constraint" || m.kind == "preference" {
            s += 0.5;
        }
        s
    };
    all.sort_by(|a, b| score(b).partial_cmp(&score(a)).unwrap_or(std::cmp::Ordering::Equal));
    let mut used = 0;
    let mut out = Vec::new();
    for m in all {
        let len = m.content.chars().count() + 12;
        if used + len > char_budget && !m.pinned {
            continue;
        }
        used += len;
        out.push(m);
    }
    Ok(out)
}

pub fn touch_used(conn: &Connection, ids: &[String]) -> CmdResult<()> {
    let ts = now_utc();
    for id in ids {
        conn.execute(
            "UPDATE memories SET use_count = use_count + 1, last_used_at = ?2 WHERE id = ?1",
            params![id, ts],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}
