use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use chrono::Duration;
use parking_lot::Mutex;
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::{json, Value};

use dailytodo_core::agent::confirmation;
use dailytodo_core::agent::engine::{self, AgentDeps, RunRequest};
use dailytodo_core::agent::router::{normalize_config, DefaultProviderFactory, Purpose};
use dailytodo_core::agent::store as agent_store;
use dailytodo_core::ai::{self, PlanPromptContext};
use dailytodo_core::db::{
    default_shortcuts, get_agent_state, get_ai_config, get_app_settings, get_kv,
    get_user_context_profile, parse_date, save_agent_state, set_kv, today_date_by_settings,
    week_start_of, ymd, KV_ACTIVE_TIMER, KV_AI_CONFIG, KV_APP_SETTINGS, KV_SHORTCUTS,
    KV_USER_CONTEXT_PROFILE,
};
use dailytodo_core::domain::scheduler::{self, PlanOptions};
use dailytodo_core::domain::{
    briefs, budget, companion, habits, insights, ledger, markdown_plan, memory, notes, planning,
    presets, reviews, surprise, timelog,
};
use dailytodo_core::models::{
    ActiveFocusTimer, AgentEvent, AgentState, AiConfig, AppSettings, CmdResult, GoalInput,
    HabitBundleItem, HabitGroupInput, MemoryInput, OverlayState, RewardInput, SectionInput,
    ShortcutBinding, TaskInput,
};

pub const MASKED_KEY: &str = "__STORED_ON_SERVER__";
const KV_LAST_WEEKLY_PLAN: &str = "last_weekly_plan_week";

pub struct RpcContext {
    pub conn: Arc<Mutex<Connection>>,
    pub data_dir: PathBuf,
    pub emit_agent: Arc<dyn Fn(AgentEvent) + Send + Sync>,
}

impl RpcContext {
    fn with_conn<T>(&self, f: impl FnOnce(&mut Connection) -> CmdResult<T>) -> CmdResult<T> {
        let mut guard = self.conn.lock();
        f(&mut guard)
    }

    fn agent_deps(&self) -> AgentDeps {
        AgentDeps {
            db: self.conn.clone(),
            factory: Arc::new(DefaultProviderFactory),
        }
    }
}

pub fn mask_ai_config(mut cfg: AiConfig) -> AiConfig {
    if !cfg.api_key.trim().is_empty() {
        cfg.api_key = MASKED_KEY.to_string();
    }
    for p in &mut cfg.profiles {
        if !p.api_key.trim().is_empty() {
            p.api_key = MASKED_KEY.to_string();
        }
    }
    cfg
}

pub fn unmask_ai_config(mut incoming: AiConfig, existing: &AiConfig) -> AiConfig {
    if incoming.api_key.trim() == MASKED_KEY {
        incoming.api_key = existing.api_key.clone();
    }
    for p in &mut incoming.profiles {
        if p.api_key.trim() == MASKED_KEY {
            p.api_key = existing
                .profiles
                .iter()
                .find(|ep| ep.id == p.id)
                .map(|ep| ep.api_key.clone())
                .unwrap_or_default();
        }
    }
    incoming
}

pub fn is_mutating_method(method: &str) -> bool {
    !matches!(
        method,
        "get_settings"
            | "get_ai_config_cmd"
            | "test_ai_connection"
            | "get_user_profile"
            | "list_shortcuts"
            | "get_overlay_state_cmd"
            | "get_launch_on_login"
            | "list_sections_cmd"
            | "list_goals_cmd"
            | "get_day_plan_cmd"
            | "get_day_markdown_cmd"
            | "list_habit_groups_cmd"
            | "list_habit_bundles_cmd"
            | "list_habit_logs_cmd"
            | "list_rewards_cmd"
            | "list_redemptions_cmd"
            | "get_coin_balance_cmd"
            | "list_coin_ledger_cmd"
            | "list_quick_notes_cmd"
            | "list_ebbinghaus_review_cmd"
            | "get_daily_journal_cmd"
            | "list_daily_journals_cmd"
            | "list_attachments_cmd"
            | "get_insights_overview_cmd"
            | "export_data_v2_cmd"
            | "preview_day_plan_cmd"
            | "get_active_timer_cmd"
            | "list_time_logs_cmd"
            | "week_budget_cmd"
            | "routine_health_cmd"
            | "list_forecasts_cmd"
            | "review_queue_cmd"
            | "list_review_items_cmd"
            | "list_memories_cmd"
            | "list_stickers_cmd"
            | "companion_state_cmd"
            | "get_agent_state_cmd"
            | "agent_confirmations_cmd"
            | "agent_stop_cmd"
            | "agent_portrait_cmd"
            | "agent_list_threads_cmd"
            | "agent_messages_cmd"
            | "agent_runs_cmd"
            | "ai_propose_day_plan_cmd"
            | "ai_parse_habit_batch_cmd"
            | "ai_pet_lines_cmd"
            | "ai_draft_daily_journal_cmd"
    )
}

fn today_or(c: &Connection, date: Option<String>) -> CmdResult<String> {
    match date {
        Some(d) if !d.trim().is_empty() => Ok(ymd(parse_date(&d)?)),
        _ => Ok(ymd(today_date_by_settings(c)?)),
    }
}

fn de<T: for<'de> Deserialize<'de>>(params: Value) -> CmdResult<T> {
    serde_json::from_value(params).map_err(|e| format!("参数解析失败: {e}"))
}

fn to_val<T: serde::Serialize>(v: T) -> CmdResult<Value> {
    serde_json::to_value(v).map_err(|e| e.to_string())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoreAttachmentPayload {
    bytes: Vec<u8>,
    mime_type: Option<String>,
    file_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TimeLogPayload {
    date: Option<String>,
    goal_id: Option<String>,
    section_id: Option<String>,
    task_id: Option<String>,
    minutes: i64,
    note: Option<String>,
    source: Option<String>,
}

pub async fn dispatch(ctx: &RpcContext, method: &str, params: Value) -> CmdResult<Value> {
    let params = if params.is_null() { json!({}) } else { params };

    match method {
        // ── Settings, AI Config, Profile, Shortcuts, Desktop no-ops ──
        "get_settings" => ctx.with_conn(|c| to_val(get_app_settings(c)?)),
        "save_settings" => {
            #[derive(Deserialize)]
            struct P {
                input: AppSettings,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                set_kv(c, KV_APP_SETTINGS, &p.input, "synced")?;
                to_val(get_app_settings(c)?)
            })
        }
        "get_ai_config_cmd" => {
            ctx.with_conn(|c| to_val(mask_ai_config(normalize_config(get_ai_config(c)?))))
        }
        "save_ai_config_cmd" => {
            #[derive(Deserialize)]
            struct P {
                input: AiConfig,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let existing = normalize_config(get_ai_config(c)?);
                let resolved = normalize_config(unmask_ai_config(p.input, &existing));
                set_kv(c, KV_AI_CONFIG, &resolved, "local_only")?;
                to_val(mask_ai_config(normalize_config(get_ai_config(c)?)))
            })
        }
        "test_ai_connection" => {
            #[derive(Deserialize)]
            struct P {
                input: Option<AiConfig>,
            }
            let p: P = de(params)?;
            let cfg = ctx.with_conn(|c| {
                let existing = normalize_config(get_ai_config(c)?);
                Ok(match p.input {
                    Some(draft) => normalize_config(unmask_ai_config(draft, &existing)),
                    None => existing,
                })
            })?;
            to_val(ai::test_connection(&cfg).await?)
        }
        "get_user_profile" => ctx.with_conn(|c| to_val(get_user_context_profile(c)?)),
        "save_user_profile" => {
            #[derive(Deserialize)]
            struct P {
                profile: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let trimmed = p.profile.trim().to_string();
                set_kv(c, KV_USER_CONTEXT_PROFILE, &trimmed, "synced")?;
                to_val(trimmed)
            })
        }
        "list_shortcuts" => ctx.with_conn(|c| {
            let mut shortcuts =
                get_kv::<Vec<ShortcutBinding>>(c, KV_SHORTCUTS)?.unwrap_or_else(default_shortcuts);
            for mut entry in default_shortcuts() {
                if matches!(entry.action_id.as_str(), "open_agent" | "open_review")
                    && !shortcuts.iter().any(|s| s.action_id == entry.action_id)
                {
                    entry.enabled = !shortcuts
                        .iter()
                        .any(|s| s.enabled && s.accelerator.eq_ignore_ascii_case(&entry.accelerator));
                    shortcuts.push(entry);
                }
            }
            to_val(shortcuts)
        }),
        "save_shortcuts" => {
            #[derive(Deserialize)]
            struct P {
                bindings: Vec<ShortcutBinding>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                set_kv(c, KV_SHORTCUTS, &p.bindings, "local_only")?;
                to_val(p.bindings)
            })
        }
        "get_overlay_state_cmd" | "toggle_overlay_cmd" | "update_overlay_cmd" => {
            to_val(OverlayState::default())
        }
        "save_window_metrics_cmd" => Ok(Value::Null),
        "get_launch_on_login" | "set_launch_on_login" => to_val(false),

        // ── Sections & Goals ──
        "list_sections_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                include_archived: Option<bool>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(planning::list_sections(c, p.include_archived.unwrap_or(false))?))
        }
        "upsert_section_cmd" => {
            #[derive(Deserialize)]
            struct P {
                input: SectionInput,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(planning::upsert_section(c, p.input)?))
        }
        "delete_section_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                planning::delete_section(c, &p.id)?;
                Ok(Value::Null)
            })
        }
        "reorder_sections_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                ordered_ids: Vec<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                planning::reorder_sections(c, &p.ordered_ids)?;
                Ok(Value::Null)
            })
        }
        "list_goals_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                include_archived: Option<bool>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(planning::list_goals(c, p.include_archived.unwrap_or(false))?))
        }
        "upsert_goal_cmd" => {
            #[derive(Deserialize)]
            struct P {
                input: GoalInput,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(planning::upsert_goal(c, p.input)?))
        }
        "delete_goal_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                planning::delete_goal(c, &p.id)?;
                Ok(Value::Null)
            })
        }
        "sync_task_steps_to_goal_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                task_id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(planning::sync_task_steps_to_goal(c, &p.task_id)?))
        }

        // ── Day Plan, Tasks & Markdown ──
        "get_day_plan_cmd" => {
            #[derive(Deserialize)]
            struct P {
                date: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(planning::get_day_plan_bundle(c, p.date)?))
        }
        "get_day_markdown_cmd" => {
            #[derive(Deserialize)]
            struct P {
                date: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let sections = planning::list_sections(c, false)?;
                let tasks = planning::list_tasks_for_date(c, &p.date)?;
                to_val(markdown_plan::tasks_to_markdown(&sections, &tasks))
            })
        }
        "apply_day_markdown_cmd" => {
            #[derive(Deserialize)]
            struct P {
                date: String,
                markdown: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(markdown_plan::apply_markdown_to_day_plan(c, &p.date, &p.markdown)?))
        }
        "upsert_task_cmd" => {
            #[derive(Deserialize)]
            struct P {
                input: TaskInput,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(planning::upsert_task(c, p.input)?))
        }
        "toggle_task_complete_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                task_id: String,
                done: bool,
                note: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(planning::toggle_task_complete(c, &p.task_id, p.done, p.note)?))
        }
        "toggle_task_step_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                task_id: String,
                step_id: String,
                done: bool,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(planning::toggle_task_step(c, &p.task_id, &p.step_id, p.done)?))
        }
        "delete_task_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                task_id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(planning::delete_task(c, &p.task_id)?))
        }
        "defer_or_drop_task_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                task_id: String,
                action: String,
                target_date: Option<String>,
                reason: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                planning::defer_or_drop_task(
                    c,
                    &p.task_id,
                    &p.action,
                    p.target_date.as_deref(),
                    p.reason.as_deref(),
                )?;
                Ok(Value::Null)
            })
        }
        "lock_day_plan_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                date: String,
                stake_coins: f64,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(planning::lock_day_plan(c, &p.date, p.stake_coins)?))
        }
        "set_day_feeling_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                date: String,
                feeling: Option<String>,
                wrap_day: Option<bool>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                to_val(planning::set_day_feeling(c, &p.date, p.feeling, p.wrap_day.unwrap_or(false))?)
            })
        }
        "mark_day_disruption_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                date: String,
                reason: String,
                use_excuse_shield: bool,
                defer_pending_to_tomorrow: bool,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                to_val(planning::mark_day_disruption(
                    c,
                    &p.date,
                    &p.reason,
                    p.use_excuse_shield,
                    p.defer_pending_to_tomorrow,
                )?)
            })
        }

        // ── Habits & Mall ──
        "list_habit_groups_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                date: Option<String>,
                include_archived: Option<bool>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                to_val(habits::list_habit_groups(
                    c,
                    p.date.as_deref(),
                    p.include_archived.unwrap_or(false),
                )?)
            })
        }
        "upsert_habit_group_cmd" => {
            #[derive(Deserialize)]
            struct P {
                input: HabitGroupInput,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(habits::upsert_habit_group(c, p.input)?))
        }
        "delete_habit_group_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                habits::delete_habit_group(c, &p.id)?;
                Ok(Value::Null)
            })
        }
        "log_habit_delta_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                group_id: String,
                option_id: String,
                delta_count: i64,
                date: Option<String>,
                note: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                to_val(habits::log_habit_delta(
                    c,
                    &p.group_id,
                    &p.option_id,
                    p.delta_count,
                    p.date.as_deref(),
                    p.note.as_deref(),
                )?)
            })
        }
        "list_habit_bundles_cmd" => ctx.with_conn(|c| to_val(habits::list_habit_bundles(c)?)),
        "upsert_habit_bundle_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: Option<String>,
                name: String,
                items: Vec<HabitBundleItem>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(habits::upsert_habit_bundle(c, p.id, p.name, p.items)?))
        }
        "delete_habit_bundle_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                habits::delete_habit_bundle(c, &p.id)?;
                Ok(Value::Null)
            })
        }
        "execute_habit_batch_cmd" => {
            #[derive(Deserialize)]
            struct P {
                items: Vec<HabitBundleItem>,
                date: Option<String>,
                note: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                to_val(habits::execute_habit_batch(c, &p.items, p.date.as_deref(), p.note.as_deref())?)
            })
        }
        "list_habit_logs_cmd" => {
            #[derive(Deserialize)]
            struct P {
                limit: Option<i64>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(habits::list_habit_logs(c, p.limit.unwrap_or(100))?))
        }
        "list_rewards_cmd" => ctx.with_conn(|c| to_val(habits::list_rewards(c)?)),
        "upsert_reward_cmd" => {
            #[derive(Deserialize)]
            struct P {
                input: RewardInput,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(habits::upsert_reward(c, p.input)?))
        }
        "delete_reward_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                habits::delete_reward(c, &p.id)?;
                Ok(Value::Null)
            })
        }
        "redeem_reward_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                reward_id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(habits::redeem_reward(c, &p.reward_id)?))
        }
        "list_redemptions_cmd" => {
            #[derive(Deserialize)]
            struct P {
                limit: Option<i64>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(habits::list_redemptions(c, p.limit.unwrap_or(60))?))
        }
        "get_coin_balance_cmd" => ctx.with_conn(|c| to_val(ledger::current_balance(c)?)),
        "list_coin_ledger_cmd" => {
            #[derive(Deserialize)]
            struct P {
                limit: Option<i64>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(ledger::list_coin_ledger(c, p.limit.unwrap_or(100))?))
        }

        // ── Notes, Journals, Ebbinghaus & Attachments ──
        "list_quick_notes_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                query: Option<String>,
                section_id: Option<String>,
                limit: Option<i64>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                to_val(notes::list_quick_notes(
                    c,
                    p.query.as_deref(),
                    p.section_id.as_deref(),
                    p.limit.unwrap_or(200),
                )?)
            })
        }
        "create_quick_note_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                content_md: String,
                attachment_ids: Vec<String>,
                section_id: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                to_val(notes::create_quick_note(c, &p.content_md, p.attachment_ids, p.section_id)?)
            })
        }
        "update_quick_note_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                id: String,
                content_md: String,
                attachment_ids: Vec<String>,
                section_id: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                to_val(notes::update_quick_note(
                    c,
                    &p.id,
                    &p.content_md,
                    p.attachment_ids,
                    p.section_id,
                )?)
            })
        }
        "delete_quick_note_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                notes::delete_quick_note(c, &p.id)?;
                Ok(Value::Null)
            })
        }
        "advance_note_review_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: String,
                mute: bool,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                notes::advance_note_review(c, &p.id, p.mute)?;
                Ok(Value::Null)
            })
        }
        "list_ebbinghaus_review_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                for_date: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let d = match p.for_date {
                    Some(s) if !s.trim().is_empty() => parse_date(&s)?,
                    _ => today_date_by_settings(c)?,
                };
                to_val(notes::list_ebbinghaus_review(c, d)?)
            })
        }
        "get_daily_journal_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                entry_date: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(notes::get_daily_journal(c, &p.entry_date)?))
        }
        "save_daily_journal_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                entry_date: String,
                content_md: String,
                ai_assisted: Option<bool>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                to_val(notes::save_daily_journal(
                    c,
                    &p.entry_date,
                    &p.content_md,
                    p.ai_assisted.unwrap_or(false),
                )?)
            })
        }
        "list_daily_journals_cmd" => {
            #[derive(Deserialize)]
            struct P {
                limit: Option<i64>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(notes::list_daily_journals(c, p.limit.unwrap_or(100))?))
        }
        "store_attachment_cmd" => {
            #[derive(Deserialize)]
            struct P {
                input: StoreAttachmentPayload,
            }
            let p: P = de(params)?;
            let dir = ctx.data_dir.clone();
            ctx.with_conn(|c| {
                to_val(notes::store_attachment(
                    c,
                    &dir,
                    &p.input.bytes,
                    p.input.mime_type.as_deref(),
                    p.input.file_name.as_deref(),
                )?)
            })
        }
        "list_attachments_cmd" => {
            #[derive(Deserialize)]
            struct P {
                ids: Vec<String>,
            }
            let p: P = de(params)?;
            let dir = ctx.data_dir.clone();
            ctx.with_conn(|c| to_val(notes::list_attachments_by_ids(c, &dir, &p.ids)?))
        }

        // ── Insights & Backup ──
        "get_insights_overview_cmd" => {
            ctx.with_conn(|c| to_val(insights::compute_insights_overview(c)?))
        }
        "update_weekly_season_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                target_core_tasks: i64,
                bonus_coins: f64,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                to_val(insights::update_weekly_season_target(c, p.target_core_tasks, p.bonus_coins)?)
            })
        }
        "claim_weekly_season_bonus_cmd" => {
            ctx.with_conn(|c| to_val(insights::claim_weekly_season_bonus(c)?))
        }
        "export_data_v2_cmd" => ctx.with_conn(|c| to_val(insights::export_bundle_v2(c)?)),
        "import_data_v2_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                json_payload: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                insights::import_bundle_v2(c, &p.json_payload)?;
                Ok(Value::Null)
            })
        }

        // ── Legacy AI helpers ──
        "ai_propose_day_plan_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                plan_date: String,
                mode: String,
                user_prompt: String,
            }
            let p: P = de(params)?;
            let (cfg, prompt_ctx) = ctx.with_conn(|c| {
                let cfg = get_ai_config(c)?;
                let today = today_date_by_settings(c)?;
                Ok((
                    cfg,
                    PlanPromptContext {
                        plan_date: p.plan_date.clone(),
                        mode: p.mode.clone(),
                        user_prompt: p.user_prompt.clone(),
                        user_profile: get_user_context_profile(c)?,
                        sections: planning::list_sections(c, false)?,
                        goals: planning::list_goals(c, false)?,
                        current_tasks: planning::list_tasks_for_date(c, &p.plan_date)?,
                        calibration: insights::compute_load_calibration(c, today)?,
                    },
                ))
            })?;
            to_val(ai::propose_day_plan(&cfg, prompt_ctx).await?)
        }
        "ai_pet_lines_cmd" => {
            #[derive(Deserialize)]
            struct P {
                input: ai::pet::Request,
            }
            let p: P = de(params)?;
            let chat = ctx.with_conn(|c| ai::pet::prepare(c, p.input))?;
            to_val(ai::pet::generate(chat).await?)
        }
        "ai_parse_habit_batch_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                user_text: String,
            }
            let p: P = de(params)?;
            let (cfg, groups) = ctx.with_conn(|c| {
                Ok((get_ai_config(c)?, habits::list_habit_groups(c, None, false)?))
            })?;
            to_val(ai::parse_habit_batch(&cfg, &groups, &p.user_text).await?)
        }
        "ai_draft_daily_journal_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                entry_date: String,
            }
            let p: P = de(params)?;
            let (cfg, completed, habits_sum, notes_txt, feeling) = ctx.with_conn(|c| {
                let cfg = get_ai_config(c)?;
                let tasks = planning::list_tasks_for_date(c, &p.entry_date)?;
                let completed: Vec<String> = tasks
                    .into_iter()
                    .filter(|t| t.status == "done")
                    .map(|t| format!("{} ({}m)", t.title, t.actual_minutes.unwrap_or(t.est_minutes)))
                    .collect();
                let habit_groups = habits::list_habit_groups(c, Some(&p.entry_date), false)?;
                let habits_sum: Vec<String> = habit_groups
                    .into_iter()
                    .flat_map(|g| {
                        let gname = g.name;
                        g.options
                            .into_iter()
                            .filter(|o| o.today_count > 0)
                            .map(move |o| format!("{gname}·{} ×{}", o.label, o.today_count))
                    })
                    .collect();
                let all_notes = notes::list_quick_notes(c, None, None, 100)?;
                let notes_txt: Vec<String> = all_notes
                    .into_iter()
                    .filter(|n| n.created_at.starts_with(&p.entry_date))
                    .map(|n| n.content_md)
                    .collect();
                let dp = planning::get_day_plan_optional(c, &p.entry_date)?;
                Ok((cfg, completed, habits_sum, notes_txt, dp.and_then(|d| d.feeling)))
            })?;
            to_val(
                ai::draft_daily_journal(
                    &cfg,
                    &p.entry_date,
                    &completed,
                    &habits_sum,
                    &notes_txt,
                    feeling.as_deref(),
                )
                .await?,
            )
        }
        "ai_generate_period_review_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                period_type: String,
            }
            let p: P = de(params)?;
            let (cfg, period_key, user_profile, metrics_json) = ctx.with_conn(|c| {
                let cfg = get_ai_config(c)?;
                let today = today_date_by_settings(c)?;
                let days = if p.period_type == "month" { 30 } else { 7 };
                let start = (today - Duration::days(days - 1)).format("%Y-%m-%d").to_string();
                let end = today.format("%Y-%m-%d").to_string();
                let period_key = format!("{start} ~ {end}");
                let overview = insights::compute_insights_overview(c)?;
                let user_profile = get_user_context_profile(c)?;
                let recent_days: Vec<_> = overview
                    .heatmap
                    .into_iter()
                    .filter(|h| h.date >= start && h.date <= end)
                    .collect();
                let metrics = json!({
                    "range": period_key,
                    "sectionAchievements": overview.section_achievements,
                    "comfortZone": overview.comfort_zone,
                    "dailyTrace": recent_days,
                    "weeklySeason": overview.weekly_season
                });
                Ok((cfg, period_key, user_profile, metrics.to_string()))
            })?;
            let content = ai::generate_period_review(
                &cfg,
                &p.period_type,
                &period_key,
                &user_profile,
                &metrics_json,
            )
            .await?;
            ctx.with_conn(|c| {
                to_val(insights::save_ai_review(
                    c,
                    &p.period_type,
                    &period_key,
                    &content,
                    &metrics_json,
                )?)
            })
        }

        // ── v3/v3.1 Planning Engine & Shared Timer ──
        "ensure_day_initialized_cmd" => {
            #[derive(Deserialize)]
            struct P {
                date: Option<String>,
                force: Option<bool>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let d = today_or(c, p.date)?;
                scheduler::ensure_day_initialized(c, &d, p.force.unwrap_or(false))?;
                to_val(planning::get_day_plan_bundle(c, Some(d))?)
            })
        }
        "preview_day_plan_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                date: Option<String>,
                energy: Option<String>,
                capacity_minutes: Option<i64>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let d = today_or(c, p.date)?;
                to_val(scheduler::build_draft(
                    c,
                    &d,
                    &PlanOptions {
                        energy: p.energy,
                        capacity_override: p.capacity_minutes,
                    },
                )?)
            })
        }
        "apply_day_plan_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                date: Option<String>,
                energy: Option<String>,
                capacity_minutes: Option<i64>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let d = today_or(c, p.date)?;
                to_val(scheduler::plan_day(
                    c,
                    &d,
                    &PlanOptions {
                        energy: p.energy,
                        capacity_override: p.capacity_minutes,
                    },
                )?)
            })
        }
        "pull_deferred_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                date: Option<String>,
                auto_key: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let d = today_or(c, p.date)?;
                to_val(scheduler::pull_deferred(c, &d, &p.auto_key)?)
            })
        }
        "routine_health_cmd" => ctx.with_conn(|c| to_val(scheduler::routine_health(c, today_date_by_settings(c)?)?)),
        "list_forecasts_cmd" => ctx.with_conn(|c| to_val(dailytodo_core::domain::forecast::forecasts(c, today_date_by_settings(c)?)?)),
        "complete_task_ex_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                task_id: String,
                done: bool,
                note: Option<String>,
                actual_minutes: Option<i64>,
                make_review: Option<bool>,
                completed_parts: Option<i64>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let tx = c.transaction().map_err(|e| e.to_string())?;
                let result = planning::complete_session(
                    &tx,
                    &p.task_id,
                    p.done,
                    p.note,
                    p.actual_minutes,
                    p.make_review,
                    p.completed_parts,
                )?;
                tx.commit().map_err(|e| e.to_string())?;
                to_val(result)
            })
        }
        "complete_task_group_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                task_ids: Vec<String>,
                done: bool,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(planning::complete_task_group(c, &p.task_ids, p.done)?))
        }
        "start_focus_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                task_id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let rows = c
                    .execute(
                        "UPDATE tasks SET user_touched=1 WHERE id=?1 AND deleted_at IS NULL AND status='pending'",
                        [&p.task_id],
                    )
                    .map_err(|e| e.to_string())?;
                if rows == 0 {
                    return Err("任务已结束或不存在".into());
                }
                Ok(Value::Null)
            })
        }
        "save_focus_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                task_id: String,
                minutes_by_day: BTreeMap<String, i64>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let tx = c.transaction().map_err(|e| e.to_string())?;
                let task = planning::get_task_by_id(&tx, &p.task_id)?
                    .ok_or_else(|| "任务不存在".to_string())?;
                for (day, minutes) in p.minutes_by_day {
                    if !(1..=1440).contains(&minutes) {
                        return Err("计时分钟数超出范围".into());
                    }
                    timelog::insert_log(
                        &tx,
                        &day,
                        task.goal_id.as_deref(),
                        Some(&task.section_id),
                        Some(&p.task_id),
                        minutes,
                        None,
                        "timer",
                    )?;
                }
                tx.commit().map_err(|e| e.to_string())?;
                Ok(Value::Null)
            })
        }
        "get_active_timer_cmd" => ctx.with_conn(|c| {
            let timer = get_kv::<Option<ActiveFocusTimer>>(c, KV_ACTIVE_TIMER)?.flatten();
            to_val(timer)
        }),
        "set_active_timer_cmd" => {
            #[derive(Deserialize)]
            struct P {
                timer: Option<ActiveFocusTimer>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                set_kv(c, KV_ACTIVE_TIMER, &p.timer, "synced")?;
                to_val(p.timer)
            })
        }
        "log_time_cmd" => {
            #[derive(Deserialize)]
            struct P {
                input: TimeLogPayload,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let d = today_or(c, p.input.date.clone())?;
                let (goal, section) = match &p.input.task_id {
                    Some(tid) => {
                        let t = planning::get_task_by_id(c, tid)?
                            .ok_or_else(|| "任务不存在".to_string())?;
                        (t.goal_id.clone().or(p.input.goal_id.clone()), Some(t.section_id.clone()))
                    }
                    None => (p.input.goal_id.clone(), p.input.section_id.clone()),
                };
                let log = timelog::insert_log(
                    c,
                    &d,
                    goal.as_deref(),
                    section.as_deref(),
                    p.input.task_id.as_deref(),
                    p.input.minutes,
                    p.input.note.as_deref(),
                    p.input.source.as_deref().unwrap_or("manual"),
                )?;
                if let Some(tid) = &p.input.task_id {
                    timelog::refresh_task_actual(c, tid)?;
                }
                to_val(log)
            })
        }
        "list_time_logs_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                start: String,
                end: String,
                goal_id: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(timelog::list_logs(c, &p.start, &p.end, p.goal_id.as_deref())?))
        }
        "delete_time_log_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                timelog::delete_log(c, &p.id)?;
                Ok(Value::Null)
            })
        }
        "week_budget_cmd" => {
            #[derive(Deserialize)]
            struct P {
                date: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let d = today_or(c, p.date)?;
                to_val(budget::week_overview(c, parse_date(&d)?)?)
            })
        }
        "set_week_target_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                goal_id: String,
                date: Option<String>,
                target_minutes: i64,
                reason: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let d = today_or(c, p.date)?;
                to_val(budget::set_week_target(c, &p.goal_id, &d, p.target_minutes, &p.reason, "user")?)
            })
        }
        "pause_routine_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                goal_id: String,
                until_date: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let g = planning::get_goal_by_id(c, &p.goal_id)?
                    .ok_or_else(|| "常规不存在".to_string())?;
                let mut spec = g.spec.clone();
                spec.paused_until = p.until_date.filter(|d| !d.trim().is_empty());
                planning::save_goal_spec(c, &p.goal_id, &spec)?;
                let updated = planning::get_goal_by_id(c, &p.goal_id)?
                    .ok_or_else(|| "常规不存在".to_string())?;
                to_val(updated)
            })
        }
        "import_study_plan_cmd" => ctx.with_conn(|c| to_val(presets::import_study_plan(c)?)),

        // ── Reviews ──
        "review_queue_cmd" => {
            #[derive(Deserialize)]
            struct P {
                date: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let d = today_or(c, p.date)?;
                to_val(reviews::list_queue(c, &d)?)
            })
        }
        "list_review_items_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                include_inactive: Option<bool>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(reviews::list_all(c, p.include_inactive.unwrap_or(false))?))
        }
        "rate_review_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: String,
                rating: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let today = ymd(today_date_by_settings(c)?);
                let item = reviews::rate_item(c, &p.id, &p.rating, &today)?;
                let pending = planning::query_tasks(
                    c,
                    "review_item_id = ?1 AND status = 'pending' AND plan_date <= ?2",
                    &[&p.id, &today],
                )?;
                for t in pending {
                    planning::complete_task_ex(c, &t.id, true, None, None, Some(false))?;
                }
                to_val(item)
            })
        }
        "make_review_from_task_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                task_id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let t = planning::get_task_by_id(c, &p.task_id)?
                    .ok_or_else(|| "任务不存在".to_string())?;
                to_val(reviews::maybe_create_from_task(c, &t, Some(true))?)
            })
        }
        "add_review_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                title: String,
                content_md: Option<String>,
                minutes: Option<i64>,
                first_due: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                let today = today_date_by_settings(c)?;
                let first = match p.first_due {
                    Some(d) if !d.trim().is_empty() => d,
                    _ => ymd(today + Duration::days(1)),
                };
                to_val(reviews::create_item(
                    c,
                    &p.title,
                    p.content_md.as_deref().unwrap_or(""),
                    "",
                    None,
                    None,
                    None,
                    30,
                    p.minutes,
                    &ymd(today),
                    &first,
                )?)
            })
        }
        "update_review_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                id: String,
                title: String,
                content_md: String,
                hint: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(reviews::update_content(c, &p.id, &p.title, &p.content_md, &p.hint)?))
        }
        "set_review_status_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: String,
                status: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                reviews::set_status(c, &p.id, &p.status)?;
                Ok(Value::Null)
            })
        }
        "delete_review_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                reviews::delete_item(c, &p.id)?;
                Ok(Value::Null)
            })
        }

        // ── Memory & Stickers ──
        "list_memories_cmd" => ctx.with_conn(|c| to_val(memory::list_memories(c)?)),
        "upsert_memory_cmd" => {
            #[derive(Deserialize)]
            struct P {
                input: MemoryInput,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(memory::upsert_memory(c, p.input, "user")?))
        }
        "delete_memory_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                memory::delete_memory(c, &p.id)?;
                Ok(Value::Null)
            })
        }
        "list_stickers_cmd" => ctx.with_conn(|c| to_val(surprise::list(c)?)),
        "companion_state_cmd" => ctx.with_conn(|c| to_val(companion::state(c)?)),
        "companion_pat_cmd" => ctx.with_conn(|c| to_val(companion::pat(c)?)),
        "companion_buy_cmd" | "companion_wear_cmd" => {
            #[derive(Deserialize)]
            struct P {
                key: String,
            }
            let p: P = de(params)?;
            let buying = method == "companion_buy_cmd";
            ctx.with_conn(|c| to_val(if buying { companion::buy(c, &p.key)? } else { companion::wear(c, &p.key)? }))
        }
        "get_agent_state_cmd" => ctx.with_conn(|c| to_val(get_agent_state(c)?)),
        "save_agent_state_cmd" => {
            #[derive(Deserialize)]
            struct P {
                input: AgentState,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(save_agent_state(c, p.input)?))
        }

        // ── Agent ──
        "agent_send_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                thread_id: Option<String>,
                message: String,
                purpose: Option<String>,
            }
            let p: P = de(params)?;
            let deps = ctx.agent_deps();
            let emit = ctx.emit_agent.clone();
            let run = engine::run_agent(
                &deps,
                RunRequest {
                    purpose: Purpose::parse(p.purpose.as_deref().unwrap_or("chat")),
                    thread_id: p.thread_id,
                    message: p.message,
                    max_steps: None,
                },
                &*emit,
            )
            .await?;
            to_val(run)
        }
        "agent_stop_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                run_id: String,
            }
            let p: P = de(params)?;
            to_val(dailytodo_core::agent::cancel::stop_run(&p.run_id))
        }
        "agent_portrait_cmd" => {
            ctx.with_conn(|c| to_val(dailytodo_core::domain::portrait::portrait(c, today_date_by_settings(c)?)?))
        }
        "agent_catch_up_cmd" => {
            let deps = ctx.agent_deps();
            let emit = ctx.emit_agent.clone();
            to_val(engine::catch_up_reflection(&deps, &*emit).await?)
        }
        "agent_confirmations_cmd" => ctx.with_conn(|c| to_val(confirmation::list(c)?)),
        "agent_decide_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                run_id: String,
                index: Option<usize>,
                minutes: Option<i64>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(confirmation::decide(c, &p.run_id, p.index, p.minutes)?))
        }
        "agent_undo_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                run_id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(engine::undo_run(c, &p.run_id)?))
        }
        "agent_list_threads_cmd" => ctx.with_conn(|c| to_val(agent_store::list_threads(c)?)),
        "agent_create_thread_cmd" => {
            #[derive(Deserialize)]
            struct P {
                title: Option<String>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| to_val(agent_store::create_thread(c, p.title.as_deref().unwrap_or(""))?))
        }
        "agent_delete_thread_cmd" => {
            #[derive(Deserialize)]
            struct P {
                id: String,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                agent_store::delete_thread(c, &p.id)?;
                Ok(Value::Null)
            })
        }
        "agent_messages_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                thread_id: String,
                limit: Option<i64>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                to_val(agent_store::list_messages(c, &p.thread_id, p.limit.unwrap_or(200))?)
            })
        }
        "agent_runs_cmd" => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct P {
                thread_id: Option<String>,
                limit: Option<i64>,
            }
            let p: P = de(params)?;
            ctx.with_conn(|c| {
                to_val(agent_store::list_runs(c, p.thread_id.as_deref(), p.limit.unwrap_or(50))?)
            })
        }
        "refresh_brief_cmd" => {
            #[derive(Deserialize)]
            struct P {
                date: Option<String>,
            }
            let p: P = de(params)?;
            let d = ctx.with_conn(|c| today_or(c, p.date))?;
            let deps = ctx.agent_deps();
            let emit = ctx.emit_agent.clone();
            let brief = match engine::generate_brief(&deps, &d, &*emit).await {
                Ok(b) => b,
                Err(e) => ctx.with_conn(|c| briefs::get_brief(c, &d)?.ok_or(e))?,
            };
            to_val(brief)
        }
        "agent_weekly_plan_cmd" => {
            #[derive(Deserialize)]
            struct P {
                force: Option<bool>,
            }
            let p: P = de(params)?;
            let week = ctx.with_conn(|c| Ok(ymd(week_start_of(today_date_by_settings(c)?))))?;
            let last: Option<String> = ctx.with_conn(|c| get_kv::<String>(c, KV_LAST_WEEKLY_PLAN))?;
            if !p.force.unwrap_or(false) && last.as_deref() == Some(week.as_str()) {
                return to_val(Option::<dailytodo_core::models::AgentRunRecord>::None);
            }
            let deps = ctx.agent_deps();
            let emit = ctx.emit_agent.clone();
            let run = engine::run_agent(
                &deps,
                RunRequest {
                    purpose: Purpose::Planning,
                    thread_id: None,
                    message: format!("新的一周（{week} 起）开始啦，帮我看看上周的执行情况和这周的预算安排，有必要时提出建议，等我确认。"),
                    max_steps: None,
                },
                &*emit,
            )
            .await?;
            ctx.with_conn(|c| set_kv(c, KV_LAST_WEEKLY_PLAN, &week, "local_only"))?;
            to_val(Some(run))
        }
        "agent_reflect_cmd" => {
            let deps = ctx.agent_deps();
            let emit = ctx.emit_agent.clone();
            to_val(engine::reflect_day(&deps, &*emit).await?)
        }
        other => Err(format!("未知 RPC 方法：{other}")),
    }
}
