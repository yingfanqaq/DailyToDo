//! A single, tool-free exchange. Only the built-in character sheet and time of day
//! leave the app. Speaker selection is local, never part of the model's output.
use std::time::Duration;

use once_cell::sync::Lazy;
use regex::Regex;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use super::{call_for, extract_json_block, Purpose};
use crate::db::{get_ai_config, get_app_settings, local_time_hhmm};
use crate::domain::companion::{couple, Couple};
use crate::models::{AiConfig, AppSettings, CmdResult};

#[derive(Deserialize)]
pub struct Request {
    couple: String,
    who: String,
    automatic: bool,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct Line {
    ja: String,
    zh: String,
}

#[derive(Deserialize)]
struct Exchange {
    lines: Vec<Line>,
}

pub struct Chat {
    config: AiConfig,
    prompt: String,
    count: usize,
}

fn speakers<'a>(
    c: &'a Couple,
    settings: &AppSettings,
    request: &Request,
) -> CmdResult<(&'a str, Option<&'a str>)> {
    if c.key != request.couple || settings.desktop_pet == "off" {
        return Err("桌宠已切换或隐藏".into());
    }
    if request.automatic && (!settings.pet_ai_lines || settings.pet_chatter == "quiet") {
        return Err("自动生成已关闭".into());
    }
    if !matches!(request.who.as_str(), "sheena" | "mimi") {
        return Err("未知的桌宠".into());
    }
    if settings.companion_style == "mochi" {
        return Ok(("团子", None));
    }
    let Some((other, _)) = c.lively else {
        return Ok((c.calm.0, None));
    };
    if settings.desktop_pet != "both" && settings.desktop_pet != request.who {
        return Err("角色已离开桌面".into());
    }
    let (first, second) = if request.who == "sheena" {
        (c.calm.0, other)
    } else {
        (other, c.calm.0)
    };
    Ok((first, (settings.desktop_pet == "both").then_some(second)))
}

pub fn prepare(conn: &Connection, request: Request) -> CmdResult<Chat> {
    let settings = get_app_settings(conn)?;
    let c = couple(conn)?;
    let (first, second) = speakers(c, &settings, &request)?;
    let persona = if settings.companion_style == "mochi" {
        "团子是一颗温柔的小糯米团，喜欢打滚，话少又贴心。".to_owned()
    } else {
        format!("{}。{}", c.work, c.persona)
    };
    let order = match second {
        Some(next) => format!("只写两句，第一句是{first}开口，第二句是{next}接住上一句。"),
        None => format!("只写{first}自己说的一句话。"),
    };
    let occasion = if request.automatic {
        "在桌面安静陪伴了一阵，主动闲聊"
    } else {
        "用户点了陪我玩，想听一句新鲜的话"
    };
    let time = local_time_hhmm(conn);
    let prompt = format!("{persona}\n现在是{time}，{occasion}。{order}");
    Ok(Chat {
        config: get_ai_config(conn)?,
        prompt,
        count: if second.is_some() { 2 } else { 1 },
    })
}

const INSTRUCTIONS: &str = r#"为桌宠写原创日常对白。用角色自己的语气和小习惯，像熟人随口聊天，可以提一个小动作或身边的小事。不要照搬作品台词、歌词或重复加油口号。不要自称真人、假装看见用户、编造用户经历、宣称完成操作、布置任务或索要信息。只输出 JSON，结构为 {"lines":[{"ja":"日语台词","zh":"对应简体中文"}]}。每句日语不超过26字，汉字可用{漢字|かんじ}标读音，中文不超过30字。不要人名标签、引号、旁白、链接或表情符号。"#;

static RUBY: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\{([^{}|]{1,10})\|[ぁ-ゖァ-ヺー]{1,16}\}").unwrap());

fn parse(text: &str, count: usize) -> CmdResult<Vec<Line>> {
    let invalid = "没有得到合适的台词";
    let mut result: Exchange =
        serde_json::from_str(extract_json_block(text)).map_err(|_| invalid)?;
    if result.lines.len() != count {
        return Err(invalid.into());
    }
    for line in &mut result.lines {
        line.ja = line.ja.trim().to_owned();
        line.zh = line.zh.trim().to_owned();
        let plain = RUBY.replace_all(&line.ja, "$1");
        let unsuitable = |s: &str| {
            s.is_empty()
                || s.chars().any(char::is_control)
                || s.contains(['{', '}', '|', '<', '>', ':', '：', '/'])
                || s.to_ascii_lowercase().contains("www.")
        };
        if unsuitable(&plain)
            || unsuitable(&line.zh)
            || line.ja.chars().count() > 100
            || plain.chars().count() > 32
            || line.zh.chars().count() > 36
            || !plain.chars().any(|c| ('ぁ'..='ヺ').contains(&c))
            || !line.zh.chars().any(|c| ('一'..='鿿').contains(&c))
        {
            return Err(invalid.into());
        }
    }
    Ok(result.lines)
}

pub async fn generate(chat: Chat) -> CmdResult<Vec<Line>> {
    let response = tokio::time::timeout(
        Duration::from_secs(15),
        call_for(
            &chat.config,
            Purpose::Quick,
            INSTRUCTIONS,
            &chat.prompt,
            true,
            0.93,
        ),
    )
    .await
    .map_err(|_| "台词生成超时")??;
    parse(&response, chat.count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn consent_and_visibility() {
        let mut settings = AppSettings::default();
        let db = Connection::open_in_memory().unwrap();
        crate::db::init_schema(&db).unwrap();
        let solo = couple(&db).unwrap();
        crate::db::set_kv(
            &db,
            "companion",
            &serde_json::json!({"couple":"citrus"}),
            "synced",
        )
        .unwrap();
        let c = couple(&db).unwrap();
        let mut req = Request {
            couple: c.key.into(),
            who: "mimi".into(),
            automatic: true,
        };
        assert!(speakers(c, &settings, &req).is_err());
        req.automatic = false;
        assert_eq!(
            speakers(c, &settings, &req).unwrap(),
            ("柚子", Some("芽衣"))
        );
        settings.desktop_pet = "mimi".into();
        assert_eq!(speakers(c, &settings, &req).unwrap(), ("柚子", None));
        req.automatic = true;
        settings.pet_ai_lines = true;
        assert!(speakers(c, &settings, &req).is_ok());
        settings.pet_chatter = "quiet".into();
        assert!(speakers(c, &settings, &req).is_err());
        req.automatic = false;
        req.couple = "mahoro".into();
        assert!(speakers(c, &settings, &req).is_err());
        assert_eq!(speakers(solo, &settings, &req).unwrap(), ("鹿乃", None));
    }

    #[test]
    fn limits_output_to_bilingual_dialogue() {
        let text = r#"{"lines":[{"ja":"{休|やす}もう。","zh":"休息一下吧。","move":"anything"}]}"#;
        let lines = parse(text, 1).unwrap();
        assert_eq!(
            serde_json::to_string(&lines).unwrap(),
            r#"[{"ja":"{休|やす}もう。","zh":"休息一下吧。"}]"#
        );
        assert!(parse(text, 2).is_err());
        for bad in [
            "{壊|",
            "https://例.com",
            "今日\nは",
            "あ".repeat(33).as_str(),
            "test",
        ] {
            let raw = serde_json::json!({"lines":[{"ja":bad,"zh":"一行"}]});
            assert!(parse(&raw.to_string(), 1).is_err());
        }
    }
}
