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

pub fn normalize_kind(kind: &str) -> String {
    let trimmed = kind.trim().to_lowercase();
    if trimmed.is_empty() {
        return "fact".to_string();
    }
    match trimmed.as_str() {
        "preference" | "pref" | "偏好" => "preference".to_string(),
        "pattern" | "规律" => "pattern".to_string(),
        "constraint" | "约束" => "constraint".to_string(),
        "goal" | "目标" => "goal".to_string(),
        "alias" | "别名" | "简称" => "alias".to_string(),
        "skill" | "workflow" | "method" | "方法论" | "经验" => "skill".to_string(),
        "fact" | "事实" => "fact".to_string(),
        other => other.chars().take(24).collect(),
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

fn query_overlap(content: &str, query: &str) -> f64 {
    let c_low = content.to_lowercase();
    let q_low = query.to_lowercase();
    if q_low.trim().is_empty() {
        return 0.0;
    }
    let mut score = similarity(&c_low, &q_low) * 4.0;
    for w in q_low.split(|c: char| !c.is_alphanumeric()) {
        if w.chars().count() >= 2 && c_low.contains(w) {
            score += 1.5;
        }
    }
    let q_chars: Vec<char> = q_low
        .chars()
        .filter(|c| !c.is_whitespace() && !c.is_ascii_punctuation())
        .collect();
    if q_chars.len() >= 2 {
        let mut hits = 0usize;
        for w in q_chars.windows(2) {
            let mut buf = String::with_capacity(8);
            buf.push(w[0]);
            buf.push(w[1]);
            if c_low.contains(&buf) {
                hits += 1;
            }
        }
        score += (hits as f64).min(6.0) * 0.45;
    }
    score
}

/// Memories worth putting into the system prompt: all pinned ones plus the
/// best-ranked others, within a character budget. Oldest first, whatever the query
/// was: the same memories in the same order keep the provider's prefix cache valid.
pub fn context_memories(conn: &Connection, query: &str, char_budget: usize) -> CmdResult<Vec<Memory>> {
    let mut all = list_memories(conn)?;
    let score = |m: &Memory| -> f64 {
        let mut s = m.importance as f64;
        if m.pinned {
            s += 100.0;
        }
        s += query_overlap(&m.content, query);
        match m.kind.as_str() {
            "alias" | "skill" => s += 3.0,
            "constraint" | "preference" => s += 0.5,
            _ => {}
        }
        s
    };
    all.sort_by(|a, b| score(b).partial_cmp(&score(a)).unwrap_or(std::cmp::Ordering::Equal));
    let mut used = 0;
    let mut out = Vec::new();
    for m in all {
        let len = m.content.chars().count() + 14;
        if used + len > char_budget && !m.pinned {
            continue;
        }
        used += len;
        out.push(m);
    }
    out.sort_by(|a, b| (&a.created_at, &a.id).cmp(&(&b.created_at, &b.id)));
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
