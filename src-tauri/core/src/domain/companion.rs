//! Who keeps the user company, their wardrobe, and the bond that opens new lines and outfits.
//!
//! The bond only ever grows and nothing expires: coming back after a break costs nothing.
//! Owning an outfit or a couple *is* its entry in the coin ledger, so paying and getting it can't come apart.

use std::collections::HashSet;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use super::ledger::{current_balance, record_coin_delta};
use crate::db::{get_kv, set_kv, today_date_by_settings, ymd};
use crate::models::{AppSettings, CmdResult, CompanionItem, CompanionState};

const KV_COMPANION: &str = "companion";
const OUTFIT_SOURCE: &str = "outfit";
const COUPLE_SOURCE: &str = "couple";
/// Worn when nothing else is chosen; always owned.
const DEFAULT_OUTFIT: &str = "uniform";
/// "Pick for me": the app dresses them by hour and season from what is owned.
const AUTO: &str = "auto";
/// The rice cake's own name, when it is shown instead of the girls.
const MOCHI_NAME: &str = "团子";
const PATS_PER_DAY: i64 = 5;

/// key, name, description, price in coins, bond level needed
const OUTFITS: &[(&str, &str, &str, f64, i64)] = &[
    (DEFAULT_OUTFIT, "制服", "她们自己的那一身", 0.0, 1),
    ("pajama", "睡衣派对", "抱着玩偶，准备睡觉", 120.0, 1),
    ("winter", "冬日围巾", "毛呢大衣和厚厚的围巾", 160.0, 2),
    ("fawn", "小鹿斗篷", "带鹿角的斗篷，胸前挂着耳机，想唱歌", 200.0, 3),
    ("tea", "兔子茶会", "蓝裙子和白兔先生的下午茶", 260.0, 5),
    ("kimono", "新春和服", "一起去初诣", 320.0, 6),
];

/// Two who belong together: the calmer one speaks for both, the livelier one chimes in. Or one on her own.
pub struct Couple {
    pub key: &'static str,
    pub work: &'static str,
    /// Name and reading.
    pub calm: (&'static str, &'static str),
    pub lively: Option<(&'static str, &'static str)>,
    /// Who they are, for the assistant's voice.
    pub persona: &'static str,
    pub cost: f64,
}

const COUPLE_COST: f64 = 100.0;
/// Keys, names and what is free are also in `src/components/duo/cast.ts`; the first one is there from the start.
const COUPLES: &[Couple] = &[
    Couple { key: "mahoro", work: "歌手・VTuber 鹿乃まほろ", calm: ("鹿乃", "かの"), lively: None, persona: "你是以歌手鹿乃的双马尾形象为原型的角色：声音清亮，温柔里带一点小得意，喜欢唱歌、哼歌和草莓，把用户的一天当成一场演出来应援。你不是歌手本人，不要替本人发言或编造她的消息", cost: 0.0 },
    Couple { key: "kimishinu", work: "きみが死ぬまで恋をしたい", calm: ("席那", "シーナ"), lively: Some(("美美", "ミミ")), persona: "两人是室友：席那温柔细心、会照顾人；美美活泼黏人、爱吃饭团", cost: 0.0 },
    Couple { key: "citrus", work: "citrus", calm: ("芽衣", "めい"), lively: Some(("柚子", "ゆず")), persona: "两人同校，又住在同一个屋檐下：芽衣是学生会长，认真寡言，关心藏在短短的话里；柚子开朗直率，爱打扮，一夸就得意", cost: COUPLE_COST },
    Couple { key: "sakura", work: "桜Trick", calm: ("春香", "はるか"), lively: Some(("优", "ゆう")), persona: "两人是从初中起形影不离的同班挚友：春香温柔体贴、擅长料理，对优极度一途粘人又爱吃小醋（小优口中的爱吃醋女孩）；优元气爱撒娇、最爱抹茶甜点，嘴硬心软却最依赖春香", cost: COUPLE_COST },
    Couple { key: "yagakimi", work: "やがて君になる", calm: ("侑", "ゆう"), lively: Some(("灯子", "とうこ")), persona: "两人是学生会的前后辈：侑平静可靠、说话实在；灯子在外人面前完美，在侑面前爱撒娇", cost: COUPLE_COST },
    Couple { key: "adashima", work: "安達としまむら", calm: ("岛村", "しまむら"), lively: Some(("安达", "あだち")), persona: "两人是一起在体育馆二楼打乒乓球的同学：岛村随和慵懒、不给人压力；安达害羞认真，一紧张就说话打结", cost: COUPLE_COST },
    Couple { key: "watanare", work: "わたしが恋人になれるわけないじゃん、ムリムリ!", calm: ("真唯", "まい"), lively: Some(("玲奈子", "れなこ")), persona: "两人是同班同学：真唯是自信优雅的王子系完美超人，但在玲奈子面前直球粘人又带点可爱笨拙；玲奈子平时努力装阳角却社恐掉血、慌起来会连说「ムリムリ」并每晚开被窝反省会，一拿上手柄打 FPS 游戏又会瞬间帅气专注", cost: COUPLE_COST },
    Couple { key: "sasakoi", work: "ささやくように恋を唄う", calm: ("依", "より"), lively: Some(("阳鞠", "ひまり")), persona: "两人是轻音乐队的前后辈：依酷酷的、会弹吉他唱歌，其实容易害羞；阳鞠元气坦率，喜欢烹饪，最爱听依唱歌", cost: COUPLE_COST },
    Couple { key: "kitakawa", work: "きたない君がいちばんかわいい", calm: ("爱吏", "あいり"), lively: Some(("日奈子", "ひなこ")), persona: "两人是同班同学：爱吏在人前是完美从容的优等生，私下冷淡又有点毒舌与占有欲；日奈子安静柔弱、慢半拍，非常依赖爱吏", cost: COUPLE_COST },
    Couple { key: "kano", work: "歌手・VTuber 鹿乃", calm: ("鹿乃", "かの"), lively: Some(("まほろ", "Mahoro")), persona: "两人是歌手鹿乃的两个形象：鹿乃温柔、声音清澈，像小鹿一样安静；まほろ戴着白色贝雷帽、闪闪发亮元气满满，一说到唱歌就停不下来。你是以她们为原型的角色，不是歌手本人，不要替本人发言或编造她的消息", cost: COUPLE_COST },
];

/// Points needed for level 1, 2, 3, …
const LEVELS: &[i64] = &[0, 60, 150, 300, 500, 750, 1050, 1400, 1800, 2300];

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Saved {
    wearing: String,
    couple: String,
    /// Highest bond reached: deleting or reopening tasks never takes it back.
    best: i64,
    pats: i64,
    pat_day: String,
    pats_today: i64,
}

fn load(conn: &Connection) -> CmdResult<Saved> {
    Ok(get_kv::<Saved>(conn, KV_COMPANION)?.unwrap_or_default())
}

fn level_of(points: i64) -> usize {
    LEVELS.iter().filter(|&&need| points >= need).count().max(1)
}

impl Couple {
    /// What they are called together, which is also the assistant's name unless the user chose one.
    pub fn name(&self) -> String {
        match self.lively {
            Some(lively) => format!("{}和{}", self.calm.0, lively.0),
            None => self.calm.0.to_string(),
        }
    }

    fn of(key: &str) -> &'static Couple {
        COUPLES.iter().find(|c| c.key == key).unwrap_or(&COUPLES[0])
    }
}

/// Whoever is on screen now.
pub fn couple(conn: &Connection) -> CmdResult<&'static Couple> {
    Ok(Couple::of(&load(conn)?.couple))
}

/// The default name goes with whoever is on screen; a name of the user's own stays.
pub fn match_name(conn: &Connection, settings: &mut AppSettings) -> CmdResult<()> {
    let name = settings.mascot_name.trim();
    if name == MOCHI_NAME || COUPLES.iter().any(|c| c.name() == name) {
        settings.mascot_name = if settings.companion_style == "mochi" { MOCHI_NAME.to_string() } else { couple(conn)?.name() };
    }
    Ok(())
}

fn owned_outfits(conn: &Connection) -> CmdResult<HashSet<String>> {
    owned(conn, OUTFIT_SOURCE, [DEFAULT_OUTFIT])
}

fn owned_couples(conn: &Connection) -> CmdResult<HashSet<String>> {
    owned(conn, COUPLE_SOURCE, COUPLES.iter().filter(|c| c.cost == 0.0).map(|c| c.key))
}

/// What has been paid for, and what never cost anything.
fn owned<'a>(conn: &Connection, source: &str, free: impl IntoIterator<Item = &'a str>) -> CmdResult<HashSet<String>> {
    let mut stmt = conn
        .prepare("SELECT DISTINCT source_id FROM coin_ledger WHERE source_type = ?1 AND deleted_at IS NULL")
        .map_err(|e| e.to_string())?;
    let mut keys = stmt
        .query_map([source], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<HashSet<_>, _>>()
        .map_err(|e| e.to_string())?;
    keys.extend(free.into_iter().map(str::to_string));
    Ok(keys)
}

/// Ten points a finished task, one per ten minutes put in, two a pat.
fn earned(conn: &Connection, pats: i64) -> CmdResult<i64> {
    conn.query_row(
        "SELECT COUNT(1) * 10 + COALESCE(SUM(actual_minutes), 0) / 10 FROM tasks WHERE status = 'done' AND deleted_at IS NULL",
        [],
        |r| r.get::<_, i64>(0),
    )
    .map(|p| p + pats * 2)
    .map_err(|e| e.to_string())
}

pub fn state(conn: &Connection) -> CmdResult<CompanionState> {
    let mut saved = load(conn)?;
    let points = earned(conn, saved.pats)?;
    if points > saved.best {
        saved.best = points;
        set_kv(conn, KV_COMPANION, &saved, "synced")?;
    }
    let points = saved.best;
    let level = level_of(points);
    let have = owned_outfits(conn)?;
    let couples = owned_couples(conn)?;
    let wearing = if saved.wearing == AUTO || have.contains(&saved.wearing) { saved.wearing } else { DEFAULT_OUTFIT.to_string() };
    Ok(CompanionState {
        outfits: OUTFITS
            .iter()
            .map(|&(key, name, blurb, cost, need)| CompanionItem {
                key: key.to_string(),
                name: name.to_string(),
                blurb: blurb.to_string(),
                cost,
                level: need,
                owned: have.contains(key),
            })
            .collect(),
        couples: COUPLES
            .iter()
            .map(|c| CompanionItem {
                key: c.key.to_string(),
                name: c.name(),
                blurb: c.work.to_string(),
                cost: c.cost,
                level: 1,
                owned: couples.contains(c.key),
            })
            .collect(),
        couple: Couple::of(&saved.couple).key.to_string(),
        wearing,
        bond_points: points,
        bond_level: level as i64,
        level_start: LEVELS[level - 1],
        next_level: LEVELS.get(level).copied(),
        coin_balance: current_balance(conn)?,
    })
}

/// `key` is an outfit or a couple; either way it is on screen right after.
pub fn buy(conn: &Connection, key: &str) -> CmdResult<CompanionState> {
    let now = state(conn)?;
    let couple = now.couples.iter().find(|c| c.key == key);
    let item = couple.or_else(|| now.outfits.iter().find(|o| o.key == key)).ok_or("没有这件")?;
    if item.owned {
        return wear(conn, key);
    }
    if now.bond_level < item.level {
        return Err(format!("羁绊到 Lv.{} 才能换「{}」", item.level, item.name));
    }
    if now.coin_balance < item.cost {
        return Err(format!("还差 {} 金币", (item.cost - now.coin_balance).ceil()));
    }
    let (source, what) = if couple.is_some() { (COUPLE_SOURCE, "新朋友") } else { (OUTFIT_SOURCE, "换装") };
    record_coin_delta(conn, source, key, -item.cost, Some(&format!("{what} · {}", item.name)))?;
    wear(conn, key)
}

pub fn wear(conn: &Connection, key: &str) -> CmdResult<CompanionState> {
    let mut saved = load(conn)?;
    if COUPLES.iter().any(|c| c.key == key) {
        if !owned_couples(conn)?.contains(key) {
            return Err("还没有认识这位角色".into());
        }
        saved.couple = key.to_string();
    } else {
        if key != AUTO && !owned_outfits(conn)?.contains(key) {
            return Err("还没有这套衣服".into());
        }
        saved.wearing = key.to_string();
    }
    set_kv(conn, KV_COMPANION, &saved, "synced")?;
    state(conn)
}

/// A pat on the head: the first few each day bring them a little closer.
pub fn pat(conn: &Connection) -> CmdResult<CompanionState> {
    let mut saved = load(conn)?;
    let today = ymd(today_date_by_settings(conn)?);
    if saved.pat_day != today {
        saved.pat_day = today;
        saved.pats_today = 0;
    }
    if saved.pats_today < PATS_PER_DAY {
        saved.pats_today += 1;
        saved.pats += 1;
        set_kv(conn, KV_COMPANION, &saved, "synced")?;
    }
    state(conn)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::init_schema(&conn).unwrap();
        conn
    }

    #[test]
    fn an_outfit_costs_its_price_once_and_is_worn_right_away() {
        let conn = db();
        assert_eq!(state(&conn).unwrap().wearing, "uniform");
        assert!(buy(&conn, "pajama").unwrap_err().contains("还差 120"));
        assert!(wear(&conn, "pajama").is_err());
        record_coin_delta(&conn, "test", "t", 150.0, None).unwrap();
        let after = buy(&conn, "pajama").unwrap();
        assert_eq!((after.wearing.as_str(), after.coin_balance), ("pajama", 30.0));
        assert_eq!(buy(&conn, "pajama").unwrap().coin_balance, 30.0);
        assert!(buy(&conn, "winter").unwrap_err().contains("Lv.2"));
        assert_eq!(wear(&conn, "auto").unwrap().wearing, "auto");
    }

    #[test]
    fn a_couple_is_unlocked_once_and_brings_its_name_but_not_over_a_name_of_ones_own() {
        let conn = db();
        let name = || crate::db::get_app_settings(&conn).unwrap().mascot_name;
        assert_eq!((state(&conn).unwrap().couple.as_str(), name().as_str()), ("mahoro", "鹿乃"));
        assert!(wear(&conn, "yagakimi").is_err());
        assert!(buy(&conn, "yagakimi").unwrap_err().contains("还差 100"));
        record_coin_delta(&conn, "test", "t", 150.0, None).unwrap();
        let after = buy(&conn, "yagakimi").unwrap();
        // Their clothes stay as they were.
        assert_eq!((after.couple.as_str(), after.wearing.as_str(), after.coin_balance), ("yagakimi", "uniform", 50.0));
        assert_eq!(name(), "侑和灯子");
        // The first two cost nothing.
        assert_eq!(wear(&conn, "kimishinu").unwrap().couple, "kimishinu");
        assert_eq!(name(), "席那和美美");
        assert_eq!(buy(&conn, "yagakimi").unwrap().coin_balance, 50.0);
        let mut settings = crate::db::get_app_settings(&conn).unwrap();
        settings.mascot_name = "小助手".into();
        set_kv(&conn, "app_settings", &settings, "synced").unwrap();
        assert_eq!(name(), "小助手");
        settings.mascot_name = "鹿乃".into();
        settings.companion_style = "mochi".into();
        set_kv(&conn, "app_settings", &settings, "synced").unwrap();
        assert_eq!(name(), "团子");
    }

    #[test]
    fn the_bond_grows_with_work_and_a_few_pats_a_day_and_never_shrinks() {
        let conn = db();
        for _ in 0..9 {
            pat(&conn).unwrap();
        }
        assert_eq!(state(&conn).unwrap().bond_points, PATS_PER_DAY * 2);
        let ts = crate::db::now_utc();
        conn.execute(
            "INSERT INTO tasks(id, plan_date, section_id, title, status, actual_minutes, created_at, updated_at)
             VALUES('t', '2026-12-23', 's', '论文', 'done', 600, ?1, ?1)",
            [&ts],
        )
        .unwrap();
        let s = state(&conn).unwrap();
        assert_eq!((s.bond_points, s.bond_level, s.level_start, s.next_level), (80, 2, 60, Some(150)));
        conn.execute("UPDATE tasks SET status = 'pending'", []).unwrap();
        assert_eq!(state(&conn).unwrap().bond_points, 80);
    }
}
