//! Little surprises: completing things sometimes drops a collectible sticker.
//! Finishing every core task of the day always drops one.

use rusqlite::{params, Connection};
use uuid::Uuid;

use crate::db::{get_app_settings, local_time_hhmm, new_id, now_utc, today_date_by_settings, ymd};
use crate::models::{CmdResult, Sticker, TaskItem};

pub const CATALOG: &[(&str, &str, &str, &str)] = &[
    // key, emoji, name, rarity
    ("dango", "🍡", "三色团子", "common"),
    ("onigiri", "🍙", "饭团", "common"),
    ("matcha", "🍵", "抹茶拿铁", "common"),
    ("sprout", "🌱", "新芽", "common"),
    ("mikan", "🍊", "小橘子", "common"),
    ("boba", "🧋", "珍珠奶茶", "common"),
    ("strawberry", "🍓", "草莓", "common"),
    ("chick", "🐣", "破壳小鸡", "common"),
    ("cookie", "🍪", "曲奇", "common"),
    ("daisy", "🌼", "小雏菊", "common"),
    ("bubble", "🫧", "泡泡", "common"),
    ("cloud", "☁️", "软软云朵", "common"),
    ("sakura", "🌸", "樱花雨", "rare"),
    ("furin", "🎐", "夏日风铃", "rare"),
    ("fox", "🦊", "小狐狸", "rare"),
    ("whale", "🐳", "蓝鲸", "rare"),
    ("planet", "🪐", "小行星", "rare"),
    ("cake", "🍰", "草莓蛋糕", "rare"),
    ("owl", "🦉", "夜猫子", "rare"),
    ("books", "📚", "书山有路", "rare"),
    ("rainbow", "🌈", "双彩虹", "legendary"),
    ("dragon", "🐉", "青龙", "legendary"),
    ("galaxy", "🌌", "银河", "legendary"),
    ("crown", "👑", "学霸王冠", "legendary"),
];

fn rand_u32() -> u32 {
    let b = Uuid::new_v4().into_bytes();
    u32::from_le_bytes([b[0], b[1], b[2], b[3]])
}

fn rand_unit() -> f64 {
    rand_u32() as f64 / u32::MAX as f64
}

fn pick(rarity: &str) -> &'static (&'static str, &'static str, &'static str, &'static str) {
    let pool: Vec<_> = CATALOG.iter().filter(|c| c.3 == rarity).collect();
    pool[(rand_u32() as usize) % pool.len()]
}

fn insert(conn: &Connection, entry: &(&str, &str, &str, &str), reason: &str) -> CmdResult<Sticker> {
    let id = new_id();
    let ts = now_utc();
    conn.execute(
        "INSERT INTO stickers(id, sticker_key, emoji, name, rarity, reason, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
        params![id, entry.0, entry.1, entry.2, entry.3, reason, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(Sticker {
        id,
        sticker_key: entry.0.to_string(),
        emoji: entry.1.to_string(),
        name: entry.2.to_string(),
        rarity: entry.3.to_string(),
        reason: reason.to_string(),
        created_at: ts,
    })
}

fn drops_today(conn: &Connection, reason_like: &str) -> CmdResult<i64> {
    let today = today_date_by_settings(conn)?;
    let st = get_app_settings(conn)?;
    let (tz, start_hour) = (st.timezone, st.day_start_hour);
    // Cover both sides of midnight, including daylight-saving transitions.
    let mut stmt = conn.prepare(
        "SELECT created_at FROM stickers WHERE deleted_at IS NULL AND created_at >= ?1 AND reason LIKE ?2"
    ).map_err(|e| e.to_string())?;
    let stamps = stmt.query_map(params![ymd(today - chrono::Duration::days(1)), reason_like],
        |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?;
    let mut count = 0;
    for stamp in stamps {
        if crate::db::local_date_of(&stamp.map_err(|e| e.to_string())?, &tz, start_hour) == Some(today) {
            count += 1;
        }
    }
    Ok(count)
}

pub fn roll_on_completion(conn: &Connection, task: &TaskItem, all_core_done: bool) -> CmdResult<Option<Sticker>> {
    let level = get_app_settings(conn)?.surprise_level;
    if level <= 0 {
        return Ok(None);
    }
    if all_core_done && drops_today(conn, "主线%")? == 0 {
        let r = rand_unit();
        let rarity = if r < 0.08 { "legendary" } else if r < 0.45 { "rare" } else { "common" };
        return insert(conn, pick(rarity), "主线全部完成").map(Some);
    }
    let hhmm = local_time_hhmm(conn);
    if hhmm.as_str() < "05:00" && drops_today(conn, "深夜%")? == 0 {
        let owl = CATALOG.iter().find(|c| c.0 == "owl").expect("owl sticker");
        return insert(conn, owl, "深夜还在努力（记得早点睡）").map(Some);
    }
    if drops_today(conn, "随机%")? >= 4 {
        return Ok(None);
    }
    let chance = if level >= 2 { 0.25 } else { 0.12 };
    // Harder / longer work is a little luckier.
    let bonus = if task.est_minutes >= 60 { 0.05 } else { 0.0 };
    if rand_unit() >= chance + bonus {
        return Ok(None);
    }
    let r = rand_unit();
    let rarity = if r < 0.03 { "legendary" } else if r < 0.23 { "rare" } else { "common" };
    insert(conn, pick(rarity), &format!("随机掉落 · {}", task.title)).map(Some)
}

pub fn count(conn: &Connection) -> CmdResult<i64> {
    conn.query_row("SELECT COUNT(1) FROM stickers WHERE deleted_at IS NULL", [], |r| r.get(0))
        .map_err(|e| e.to_string())
}

pub fn list(conn: &Connection) -> CmdResult<Vec<Sticker>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, sticker_key, emoji, name, rarity, reason, created_at FROM stickers
             WHERE deleted_at IS NULL ORDER BY created_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Sticker {
                id: r.get(0)?,
                sticker_key: r.get(1)?,
                emoji: r.get(2)?,
                name: r.get(3)?,
                rarity: r.get(4)?,
                reason: r.get(5)?,
                created_at: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}
