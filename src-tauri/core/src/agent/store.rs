//! Persistence for conversation threads, messages and agent runs.

use rusqlite::{params, Connection, OptionalExtension};

use super::llm::{ChatMessage, Role, ToolCall};
use crate::db::{new_id, now_utc, utc_iso_to_local_hm};
use crate::models::{AgentActionSummary, AgentMessageRecord, AgentRunRecord, AgentThread, AgentToolCallRecord, CmdResult};

fn role_str(r: &Role) -> &'static str {
    match r {
        Role::System => "system",
        Role::User => "user",
        Role::Assistant => "assistant",
        Role::Tool => "tool",
    }
}

/// Until the first message names it. Threads from before v3.4 may still be called 和团子聊聊.
pub const NEW_THREAD_TITLE: &str = "新对话";

pub fn create_thread(conn: &Connection, title: &str) -> CmdResult<AgentThread> {
    let id = new_id();
    let ts = now_utc();
    let title = if title.trim().is_empty() { NEW_THREAD_TITLE.to_string() } else { title.trim().chars().take(40).collect() };
    conn.execute(
        "INSERT INTO agent_threads(id, title, created_at, updated_at) VALUES(?1, ?2, ?3, ?3)",
        params![id, title, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(AgentThread { id, title, created_at: ts.clone(), updated_at: ts })
}

pub fn list_threads(conn: &Connection) -> CmdResult<Vec<AgentThread>> {
    let mut stmt = conn
        .prepare("SELECT id, title, created_at, updated_at FROM agent_threads WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 50")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| Ok(AgentThread { id: r.get(0)?, title: r.get(1)?, created_at: r.get(2)?, updated_at: r.get(3)? }))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

pub fn get_thread(conn: &Connection, id: &str) -> CmdResult<Option<AgentThread>> {
    conn.query_row(
        "SELECT id, title, created_at, updated_at FROM agent_threads WHERE id = ?1 AND deleted_at IS NULL",
        params![id],
        |r| Ok(AgentThread { id: r.get(0)?, title: r.get(1)?, created_at: r.get(2)?, updated_at: r.get(3)? }),
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn delete_thread(conn: &Connection, id: &str) -> CmdResult<()> {
    let ts = now_utc();
    conn.execute("UPDATE agent_threads SET deleted_at = ?2 WHERE id = ?1", params![id, ts]).map_err(|e| e.to_string())?;
    conn.execute("UPDATE agent_messages SET deleted_at = ?2 WHERE thread_id = ?1", params![id, ts]).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn touch_thread(conn: &Connection, id: &str, title_if_new: Option<&str>) -> CmdResult<()> {
    conn.execute("UPDATE agent_threads SET updated_at = ?2 WHERE id = ?1", params![id, now_utc()]).map_err(|e| e.to_string())?;
    if let Some(t) = title_if_new {
        conn.execute(
            "UPDATE agent_threads SET title = ?2 WHERE id = ?1 AND title IN (?3, '和团子聊聊')",
            params![id, t.chars().take(24).collect::<String>(), NEW_THREAD_TITLE],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn append_message(
    conn: &Connection,
    thread_id: &str,
    run_id: Option<&str>,
    msg: &ChatMessage,
    tool_name: Option<&str>,
) -> CmdResult<AgentMessageRecord> {
    let id = new_id();
    let ts = now_utc();
    let seq: i64 = conn
        .query_row("SELECT COALESCE(MAX(seq), 0) + 1 FROM agent_messages WHERE thread_id = ?1", params![thread_id], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let calls: Vec<AgentToolCallRecord> = msg
        .tool_calls
        .iter()
        .map(|c| AgentToolCallRecord { id: c.id.clone(), name: c.name.clone(), arguments: c.arguments.clone() })
        .collect();
    let calls_json = serde_json::to_string(&calls).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO agent_messages(id, thread_id, run_id, role, content, reasoning, tool_calls_json, tool_call_id, tool_name, seq, created_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![id, thread_id, run_id, role_str(&msg.role), msg.content, msg.reasoning, calls_json, msg.tool_call_id, tool_name, seq, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(AgentMessageRecord {
        id,
        thread_id: thread_id.to_string(),
        run_id: run_id.map(str::to_string),
        role: role_str(&msg.role).to_string(),
        content: msg.content.clone(),
        reasoning: msg.reasoning.clone(),
        tool_calls: calls,
        tool_call_id: msg.tool_call_id.clone(),
        tool_name: tool_name.map(str::to_string),
        created_at: ts,
    })
}

pub fn list_messages(conn: &Connection, thread_id: &str, limit: i64) -> CmdResult<Vec<AgentMessageRecord>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, thread_id, run_id, role, content, reasoning, tool_calls_json, tool_call_id, tool_name, created_at FROM (
               SELECT * FROM agent_messages WHERE thread_id = ?1 AND deleted_at IS NULL ORDER BY seq DESC LIMIT ?2
             ) ORDER BY seq ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![thread_id, limit.clamp(1, 2000)], |r| {
            let calls_raw: String = r.get(6)?;
            Ok(AgentMessageRecord {
                id: r.get(0)?,
                thread_id: r.get(1)?,
                run_id: r.get(2)?,
                role: r.get(3)?,
                content: r.get(4)?,
                reasoning: r.get(5)?,
                tool_calls: serde_json::from_str(&calls_raw).unwrap_or_default(),
                tool_call_id: r.get(7)?,
                tool_name: r.get(8)?,
                created_at: r.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

/// Shortens a replayed tool result from an earlier turn.
fn compact_tool_result(content: &str) -> String {
    const KEEP: usize = 360;
    if content.chars().count() <= KEEP + 40 {
        return content.to_string();
    }
    let head: String = content.chars().take(KEEP).collect();
    format!("{head}…（早先的查询结果，已截断；需要细节请重新调用工具）")
}

/// A run cut short by a crash can leave tool calls without results. Providers reject
/// such a history, so keep only what was said.
fn drop_unanswered_calls(msgs: Vec<ChatMessage>) -> Vec<ChatMessage> {
    let mut out: Vec<ChatMessage> = Vec::with_capacity(msgs.len());
    let mut rest = msgs.into_iter().peekable();
    while let Some(mut m) = rest.next() {
        let mut results = Vec::new();
        while let Some(r) = rest.next_if(|n| n.role == Role::Tool) {
            results.push(r);
        }
        let answered = |c: &ToolCall| results.iter().any(|r| r.tool_call_id.as_deref() == Some(c.id.as_str()));
        if !m.tool_calls.iter().all(answered) {
            m.tool_calls.clear();
            results.clear();
            if m.content.trim().is_empty() {
                continue;
            }
        }
        out.push(m);
        out.append(&mut results);
    }
    out
}

/// Recent history as LLM messages. Starts at a user message so that no tool
/// result is orphaned from its assistant call. The conversation runs on for days,
/// so what the user said carries the time it was said.
pub fn history_for_llm(conn: &Connection, thread_id: &str, max_msgs: i64) -> CmdResult<Vec<ChatMessage>> {
    let recs = list_messages(conn, thread_id, max_msgs)?;
    let start = recs.iter().position(|m| m.role == "user").unwrap_or(recs.len());
    let msgs = recs[start..]
        .iter()
        .map(|m| ChatMessage {
            role: match m.role.as_str() {
                "assistant" => Role::Assistant,
                "tool" => Role::Tool,
                "system" => Role::System,
                _ => Role::User,
            },
            // Old tool results are only background now; the model can re-query if needed.
            content: match m.role.as_str() {
                "tool" => compact_tool_result(&m.content),
                "user" => format!("〔{}〕{}", utc_iso_to_local_hm(conn, &m.created_at), m.content),
                _ => m.content.clone(),
            },
            reasoning: m.reasoning.clone(),
            tool_calls: m
                .tool_calls
                .iter()
                .map(|c| ToolCall { id: c.id.clone(), name: c.name.clone(), arguments: c.arguments.clone() })
                .collect(),
            tool_call_id: m.tool_call_id.clone(),
        })
        .collect();
    Ok(drop_unanswered_calls(msgs))
}

pub fn create_run(conn: &Connection, thread_id: Option<&str>, purpose: &str, model: &str) -> CmdResult<String> {
    let id = new_id();
    let ts = now_utc();
    conn.execute(
        "INSERT INTO agent_runs(id, thread_id, purpose, model, status, created_at, updated_at) VALUES(?1, ?2, ?3, ?4, 'running', ?5, ?5)",
        params![id, thread_id, purpose, model, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(id)
}

/// Call once at startup: nothing can still be running, so these were cut off by a quit.
pub fn close_interrupted_runs(conn: &Connection) -> CmdResult<usize> {
    conn.execute(
        "UPDATE agent_runs SET status = 'error', error = '应用中途退出，这次没有跑完', updated_at = ?1 WHERE status = 'running'",
        params![now_utc()],
    )
    .map_err(|e| e.to_string())
}

#[allow(clippy::too_many_arguments)]
pub fn finish_run(
    conn: &Connection,
    id: &str,
    status: &str,
    final_message: &str,
    actions: &[AgentActionSummary],
    undo_blob: Option<&[u8]>,
    tokens_in: i64,
    tokens_out: i64,
    error: Option<&str>,
) -> CmdResult<AgentRunRecord> {
    let actions_json = serde_json::to_string(actions).map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE agent_runs SET status = ?2, final_message = ?3, actions_json = ?4, undo_blob = ?5, tokens_in = ?6, tokens_out = ?7, error = ?8, updated_at = ?9 WHERE id = ?1",
        params![id, status, final_message, actions_json, undo_blob, tokens_in, tokens_out, error, now_utc()],
    )
    .map_err(|e| e.to_string())?;
    get_run(conn, id)?.ok_or_else(|| "运行记录不存在".to_string())
}

/// Adds prompt-cache hits reported by the provider to a run's tally.
pub fn add_run_cached_tokens(conn: &Connection, id: &str, n: i64) -> CmdResult<()> {
    if n > 0 {
        conn.execute("UPDATE agent_runs SET tokens_cached = tokens_cached + ?2 WHERE id = ?1", params![id, n])
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn get_run(conn: &Connection, id: &str) -> CmdResult<Option<AgentRunRecord>> {
    conn.query_row(
        "SELECT id, thread_id, purpose, model, status, final_message, actions_json, undo_blob IS NOT NULL AND length(undo_blob) > 0, tokens_in, tokens_out, error, created_at, updated_at, tokens_cached
         FROM agent_runs WHERE id = ?1",
        params![id],
        row_to_run,
    )
    .optional()
    .map_err(|e| e.to_string())
}

fn row_to_run(r: &rusqlite::Row<'_>) -> rusqlite::Result<AgentRunRecord> {
    let actions_raw: String = r.get(6)?;
    let status: String = r.get(4)?;
    let has_blob: bool = r.get(7)?;
    Ok(AgentRunRecord {
        id: r.get(0)?,
        thread_id: r.get(1)?,
        purpose: r.get(2)?,
        model: r.get(3)?,
        undoable: has_blob && status != "undone" && status != "running",
        status,
        final_message: r.get(5)?,
        actions: serde_json::from_str(&actions_raw).unwrap_or_default(),
        tokens_in: r.get(8)?,
        tokens_out: r.get(9)?,
        error: r.get(10)?,
        created_at: r.get(11)?,
        updated_at: r.get(12)?,
        tokens_cached: r.get(13)?,
    })
}

pub fn list_runs(conn: &Connection, thread_id: Option<&str>, limit: i64) -> CmdResult<Vec<AgentRunRecord>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, thread_id, purpose, model, status, final_message, actions_json, undo_blob IS NOT NULL AND length(undo_blob) > 0, tokens_in, tokens_out, error, created_at, updated_at, tokens_cached
             FROM agent_runs WHERE (?1 IS NULL OR thread_id = ?1) ORDER BY created_at DESC LIMIT ?2",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![thread_id, limit.clamp(1, 500)], row_to_run)
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

pub fn get_undo_blob(conn: &Connection, run_id: &str) -> CmdResult<Option<Vec<u8>>> {
    conn.query_row("SELECT undo_blob FROM agent_runs WHERE id = ?1", params![run_id], |r| r.get::<_, Option<Vec<u8>>>(0))
        .optional()
        .map(|o| o.flatten())
        .map_err(|e| e.to_string())
}

pub fn mark_undone(conn: &Connection, run_id: &str) -> CmdResult<()> {
    conn.execute("UPDATE agent_runs SET status = 'undone', updated_at = ?2 WHERE id = ?1", params![run_id, now_utc()])
        .map_err(|e| e.to_string())?;
    Ok(())
}
