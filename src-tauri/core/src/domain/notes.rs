use std::fs;
use std::path::Path;

use chrono::{Duration, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::db::{now_utc, parse_date, today_date_by_settings};
use crate::models::{AttachmentInfo, CmdResult, DailyJournal, EbbinghausItem, QuickNote};

/// Ebbinghaus intervals in days from review completion:
/// Stage 0 -> +1d, Stage 1 -> +6d (~7d), Stage 2 -> +7d (~14d), Stage 3 -> +16d (~30d), Stage 4 -> done.
pub fn next_review_offset_days(stage: i64) -> Option<i64> {
    match stage {
        0 => Some(1),
        1 => Some(6),
        2 => Some(7),
        3 => Some(16),
        _ => None,
    }
}

pub fn stage_label(stage: i64) -> &'static str {
    match stage {
        0 => "1 天重温",
        1 => "1 周重温",
        2 => "2 周重温",
        3 => "1 月重温",
        _ => "已巩固",
    }
}

pub fn list_quick_notes(
    conn: &Connection,
    query: Option<&str>,
    section_id: Option<&str>,
    limit: i64,
) -> CmdResult<Vec<QuickNote>> {
    let cap = limit.clamp(1, 2000);
    let q = query.unwrap_or("").trim().to_lowercase();
    let sec = section_id.unwrap_or("").trim().to_string();

    let mut stmt = conn
        .prepare(
            "SELECT id, content_md, attachment_ids_json, section_id, review_stage, next_review_date, review_muted, created_at, updated_at
             FROM quick_notes
             WHERE deleted_at IS NULL
             ORDER BY created_at DESC
             LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let all = stmt
        .query_map(params![cap], |row| {
            let att_raw: String = row.get(2)?;
            let att_ids = serde_json::from_str::<Vec<String>>(&att_raw).unwrap_or_default();
            Ok(QuickNote {
                id: row.get(0)?,
                content_md: row.get(1)?,
                attachment_ids: att_ids,
                section_id: row.get(3)?,
                review_stage: row.get(4)?,
                next_review_date: row.get(5)?,
                review_muted: row.get::<_, i64>(6)? != 0,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let filtered = all
        .into_iter()
        .filter(|n| {
            if !sec.is_empty() && n.section_id.as_deref() != Some(sec.as_str()) {
                return false;
            }
            if !q.is_empty() && !n.content_md.to_lowercase().contains(&q) {
                return false;
            }
            true
        })
        .collect();
    Ok(filtered)
}

pub fn create_quick_note(
    conn: &Connection,
    content_md: &str,
    attachment_ids: Vec<String>,
    section_id: Option<String>,
) -> CmdResult<QuickNote> {
    let content = content_md.trim();
    if content.is_empty() && attachment_ids.is_empty() {
        return Err("速记内容不能为空".to_string());
    }
    let today = today_date_by_settings(conn)?;
    let next_review = (today + Duration::days(1)).format("%Y-%m-%d").to_string();
    let id = Uuid::new_v4().to_string();
    let ts = now_utc();
    let att_json = serde_json::to_string(&attachment_ids).map_err(|e| e.to_string())?;
    let sec = section_id.filter(|s| !s.trim().is_empty());

    conn.execute(
        "INSERT INTO quick_notes(id, content_md, attachment_ids_json, section_id, review_stage, next_review_date, review_muted, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, 0, ?5, 0, ?6, ?7)",
        params![id, content, att_json, sec, next_review, ts, ts],
    )
    .map_err(|e| e.to_string())?;

    Ok(QuickNote {
        id,
        content_md: content.to_string(),
        attachment_ids,
        section_id: sec,
        review_stage: 0,
        next_review_date: Some(next_review),
        review_muted: false,
        created_at: ts.clone(),
        updated_at: ts,
    })
}

pub fn update_quick_note(
    conn: &Connection,
    id: &str,
    content_md: &str,
    attachment_ids: Vec<String>,
    section_id: Option<String>,
) -> CmdResult<QuickNote> {
    let content = content_md.trim();
    if content.is_empty() && attachment_ids.is_empty() {
        return Err("速记内容不能为空".to_string());
    }
    let ts = now_utc();
    let att_json = serde_json::to_string(&attachment_ids).map_err(|e| e.to_string())?;
    let sec = section_id.filter(|s| !s.trim().is_empty());
    conn.execute(
        "UPDATE quick_notes
         SET content_md = ?2, attachment_ids_json = ?3, section_id = ?4, updated_at = ?5
         WHERE id = ?1 AND deleted_at IS NULL",
        params![id, content, att_json, sec, ts],
    )
    .map_err(|e| e.to_string())?;

    list_quick_notes(conn, None, None, 2000)?
        .into_iter()
        .find(|n| n.id == id)
        .ok_or_else(|| "速记不存在".to_string())
}

pub fn delete_quick_note(conn: &Connection, id: &str) -> CmdResult<()> {
    let ts = now_utc();
    conn.execute(
        "UPDATE quick_notes SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn advance_note_review(conn: &Connection, id: &str, mute: bool) -> CmdResult<()> {
    let ts = now_utc();
    if mute {
        conn.execute(
            "UPDATE quick_notes SET review_muted = 1, next_review_date = NULL, updated_at = ?2 WHERE id = ?1",
            params![id, ts],
        )
        .map_err(|e| e.to_string())?;
        return Ok(());
    }

    let current_stage: i64 = conn
        .query_row(
            "SELECT review_stage FROM quick_notes WHERE id = ?1 AND deleted_at IS NULL",
            params![id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "速记不存在".to_string())?;

    let next_stage = current_stage + 1;
    let today = today_date_by_settings(conn)?;
    let next_date = next_review_offset_days(next_stage)
        .map(|offset| (today + Duration::days(offset)).format("%Y-%m-%d").to_string());

    conn.execute(
        "UPDATE quick_notes SET review_stage = ?2, next_review_date = ?3, updated_at = ?4 WHERE id = ?1",
        params![id, next_stage, next_date, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn get_daily_journal(conn: &Connection, entry_date: &str) -> CmdResult<Option<DailyJournal>> {
    parse_date(entry_date)?;
    conn.query_row(
        "SELECT id, entry_date, content_md, ai_assisted, created_at, updated_at
         FROM daily_journals
         WHERE entry_date = ?1 AND deleted_at IS NULL",
        params![entry_date],
        |row| {
            Ok(DailyJournal {
                id: row.get(0)?,
                entry_date: row.get(1)?,
                content_md: row.get(2)?,
                ai_assisted: row.get::<_, i64>(3)? != 0,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn save_daily_journal(
    conn: &Connection,
    entry_date: &str,
    content_md: &str,
    ai_assisted: bool,
) -> CmdResult<DailyJournal> {
    parse_date(entry_date)?;
    let ts = now_utc();
    let trimmed = content_md.trim();
    if let Some(existing) = get_daily_journal(conn, entry_date)? {
        conn.execute(
            "UPDATE daily_journals SET content_md = ?2, ai_assisted = ?3, updated_at = ?4 WHERE id = ?1",
            params![existing.id, trimmed, i64::from(ai_assisted), ts],
        )
        .map_err(|e| e.to_string())?;
    } else {
        conn.execute(
            "INSERT INTO daily_journals(id, entry_date, content_md, ai_assisted, created_at, updated_at)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                Uuid::new_v4().to_string(),
                entry_date,
                trimmed,
                i64::from(ai_assisted),
                ts,
                ts
            ],
        )
        .map_err(|e| e.to_string())?;
    }
    get_daily_journal(conn, entry_date)?.ok_or_else(|| "保存日记失败".to_string())
}

pub fn list_daily_journals(conn: &Connection, limit: i64) -> CmdResult<Vec<DailyJournal>> {
    let cap = limit.clamp(1, 500);
    let mut stmt = conn
        .prepare(
            "SELECT id, entry_date, content_md, ai_assisted, created_at, updated_at
             FROM daily_journals
             WHERE deleted_at IS NULL AND trim(content_md) != ''
             ORDER BY entry_date DESC
             LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![cap], |row| {
            Ok(DailyJournal {
                id: row.get(0)?,
                entry_date: row.get(1)?,
                content_md: row.get(2)?,
                ai_assisted: row.get::<_, i64>(3)? != 0,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

/// Lists today's Ebbinghaus spaced-review items (both due Quick Notes and 1d/7d/14d/30d Daily Journals).
pub fn list_ebbinghaus_review(conn: &Connection, for_date: NaiveDate) -> CmdResult<Vec<EbbinghausItem>> {
    let date_str = for_date.format("%Y-%m-%d").to_string();
    let mut items: Vec<EbbinghausItem> = Vec::new();

    // 1) Due quick notes
    let st = crate::db::get_app_settings(conn)?;
    let (timezone, day_start_hour) = (st.timezone, st.day_start_hour);
    let mut note_stmt = conn
        .prepare(
            "SELECT id, content_md, attachment_ids_json, section_id, review_stage, created_at
             FROM quick_notes
             WHERE deleted_at IS NULL
               AND review_muted = 0
               AND next_review_date IS NOT NULL
               AND next_review_date <= ?1
             ORDER BY next_review_date ASC, created_at DESC
             LIMIT 12",
        )
        .map_err(|e| e.to_string())?;
    let notes = note_stmt
        .query_map(params![date_str], |row| {
            let att_raw: String = row.get(2)?;
            let att_ids = serde_json::from_str::<Vec<String>>(&att_raw).unwrap_or_default();
            let stage: i64 = row.get(4)?;
            Ok(EbbinghausItem {
                kind: "note".to_string(),
                id: row.get(0)?,
                content_md: row.get(1)?,
                attachment_ids: att_ids,
                section_id: row.get(3)?,
                review_stage: stage,
                stage_label: stage_label(stage).to_string(),
                source_date: crate::db::local_date_of(&row.get::<_, String>(5)?, &timezone, day_start_hour)
                    .map(crate::db::ymd).unwrap_or_default(),
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    items.extend(notes);

    // 2) Historical non-empty daily journals at 1d, 7d, 14d, 30d
    let journal_schedules = [
        (1_i64, "1 天前总结", 0_i64),
        (7_i64, "1 周前总结", 1_i64),
        (14_i64, "2 周前总结", 2_i64),
        (30_i64, "1 月前总结", 3_i64),
    ];
    for (days, label, stage) in journal_schedules {
        let target = (for_date - Duration::days(days))
            .format("%Y-%m-%d")
            .to_string();
        if let Some(j) = get_daily_journal(conn, &target)? {
            if !j.content_md.trim().is_empty() {
                items.push(EbbinghausItem {
                    kind: "journal".to_string(),
                    id: j.id,
                    source_date: j.entry_date,
                    stage_label: label.to_string(),
                    review_stage: stage,
                    content_md: j.content_md,
                    attachment_ids: Vec::new(),
                    section_id: None,
                });
            }
        }
    }

    Ok(items)
}

pub fn store_attachment(
    conn: &Connection,
    app_data_dir: &Path,
    bytes: &[u8],
    mime_type: Option<&str>,
    file_name: Option<&str>,
) -> CmdResult<AttachmentInfo> {
    if bytes.is_empty() {
        return Err("附件内容为空".to_string());
    }
    let ext = resolve_ext(mime_type, file_name);
    let mime = mime_type
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("image/{ext}"));

    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let sha256 = hex::encode(hasher.finalize());

    let att_dir = app_data_dir.join("attachments");
    fs::create_dir_all(&att_dir).map_err(|e| format!("创建附件目录失败: {e}"))?;

    let id = Uuid::new_v4().to_string();
    let rel_path = format!("attachments/{id}.{ext}");
    let abs_path = app_data_dir.join(&rel_path);
    fs::write(&abs_path, bytes).map_err(|e| format!("保存附件失败: {e}"))?;

    let ts = now_utc();
    let size_bytes = bytes.len() as i64;
    conn.execute(
        "INSERT INTO attachments(id, rel_path, mime_type, sha256, size_bytes, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, rel_path, mime, sha256, size_bytes, ts, ts],
    )
    .map_err(|e| e.to_string())?;

    Ok(AttachmentInfo {
        id,
        rel_path,
        abs_path: abs_path.to_string_lossy().to_string(),
        mime_type: mime,
        sha256,
        size_bytes,
        created_at: ts,
    })
}

pub fn list_attachments_by_ids(
    conn: &Connection,
    app_data_dir: &Path,
    ids: &[String],
) -> CmdResult<Vec<AttachmentInfo>> {
    let mut out = Vec::new();
    for id in ids {
        let row: Option<(String, String, String, String, i64, String)> = conn
            .query_row(
                "SELECT id, rel_path, mime_type, sha256, size_bytes, created_at
                 FROM attachments WHERE id = ?1 AND deleted_at IS NULL",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some((id, rel_path, mime_type, sha256, size_bytes, created_at)) = row {
            let abs = app_data_dir.join(&rel_path).to_string_lossy().to_string();
            out.push(AttachmentInfo {
                id,
                rel_path,
                abs_path: abs,
                mime_type,
                sha256,
                size_bytes,
                created_at,
            });
        }
    }
    Ok(out)
}

fn resolve_ext(mime: Option<&str>, file_name: Option<&str>) -> String {
    if let Some(name) = file_name {
        if let Some(ext) = Path::new(name).extension().and_then(|s| s.to_str()) {
            let lower = ext.to_ascii_lowercase();
            if matches!(lower.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif") {
                return if lower == "jpeg" { "jpg".to_string() } else { lower };
            }
        }
    }
    if let Some(m) = mime {
        if let Some((_, sub)) = m.to_ascii_lowercase().split_once('/') {
            return match sub {
                "jpeg" | "jpg" => "jpg".to_string(),
                "webp" => "webp".to_string(),
                "gif" => "gif".to_string(),
                _ => "png".to_string(),
            };
        }
    }
    "png".to_string()
}
