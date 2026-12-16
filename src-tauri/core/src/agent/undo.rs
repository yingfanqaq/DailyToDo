//! Per-run undo using SQLite's session extension.
//!
//! Every mutating tool call runs inside a SAVEPOINT with a session attached to
//! the domain tables. Its changeset is stored on the run; undo inverts and
//! applies the changesets newest-first. Rows the user edited afterwards are
//! left alone (conflicts are skipped), so undo never clobbers later work.

use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Arc;

use rusqlite::session::{invert_strm, ConflictAction, ConflictType, Session};
use rusqlite::Connection;

use crate::models::CmdResult;

pub const TRACKED_TABLES: &[&str] = &[
    "tasks",
    "goals",
    "sections",
    "day_plans",
    "time_logs",
    "routine_weeks",
    "review_items",
    "memories",
    "quick_notes",
    "kv_settings",
    "coin_ledger",
    "stickers",
    "day_briefs",
];

/// Runs `f` atomically and returns its result plus the changeset it produced.
pub fn capture<T>(conn: &Connection, f: impl FnOnce(&Connection) -> CmdResult<T>) -> CmdResult<(T, Vec<u8>)> {
    conn.execute_batch("SAVEPOINT agent_tool").map_err(|e| e.to_string())?;
    let mut session = Session::new(conn).map_err(|e| e.to_string())?;
    for t in TRACKED_TABLES {
        session.attach(Some(t)).map_err(|e| e.to_string())?;
    }
    match f(conn) {
        Ok(out) => {
            let mut buf = Vec::new();
            session.changeset_strm(&mut buf).map_err(|e| e.to_string())?;
            drop(session);
            conn.execute_batch("RELEASE agent_tool").map_err(|e| e.to_string())?;
            Ok((out, buf))
        }
        Err(e) => {
            drop(session);
            let _ = conn.execute_batch("ROLLBACK TO agent_tool; RELEASE agent_tool");
            Err(e)
        }
    }
}

/// Frames several changesets into one blob: [u32 LE length][bytes]...
pub fn pack(changesets: &[Vec<u8>]) -> Vec<u8> {
    let mut out = Vec::new();
    for cs in changesets.iter().filter(|c| !c.is_empty()) {
        out.extend_from_slice(&(cs.len() as u32).to_le_bytes());
        out.extend_from_slice(cs);
    }
    out
}

pub fn unpack(blob: &[u8]) -> Vec<Vec<u8>> {
    let mut out = Vec::new();
    let mut i = 0;
    while i + 4 <= blob.len() {
        let n = u32::from_le_bytes([blob[i], blob[i + 1], blob[i + 2], blob[i + 3]]) as usize;
        i += 4;
        if i + n > blob.len() {
            break;
        }
        out.push(blob[i..i + n].to_vec());
        i += n;
    }
    out
}

/// Reverts a packed run blob. Returns the number of skipped (conflicting) changes.
pub fn revert(conn: &Connection, blob: &[u8]) -> CmdResult<i64> {
    let skipped = Arc::new(AtomicI64::new(0));
    conn.execute_batch("SAVEPOINT agent_undo").map_err(|e| e.to_string())?;
    let result = (|| -> CmdResult<()> {
        for cs in unpack(blob).iter().rev() {
            let mut inverted = Vec::new();
            invert_strm(&mut cs.as_slice(), &mut inverted).map_err(|e| e.to_string())?;
            let counter = skipped.clone();
            conn.apply_strm(
                &mut inverted.as_slice(),
                None::<fn(&str) -> bool>,
                move |_kind: ConflictType, _item| {
                    // The row changed (or vanished) after the agent touched it:
                    // the user's later edit wins.
                    counter.fetch_add(1, Ordering::SeqCst);
                    ConflictAction::SQLITE_CHANGESET_OMIT
                },
            )
            .map_err(|e| e.to_string())?;
        }
        Ok(())
    })();
    match result {
        Ok(()) => {
            conn.execute_batch("RELEASE agent_undo").map_err(|e| e.to_string())?;
            Ok(skipped.load(Ordering::SeqCst))
        }
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK TO agent_undo; RELEASE agent_undo");
            Err(e)
        }
    }
}
