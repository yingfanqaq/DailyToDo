mod commands;
mod desktop;

use std::fs;
use std::sync::Arc;

use dailytodo_core::db;

use parking_lot::Mutex;
use rusqlite::Connection;
use tauri::Manager;
use tauri_plugin_autostart::MacosLauncher;

use commands::AppState;

fn io_err(msg: impl Into<String>) -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::Other, msg.into())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None::<Vec<&'static str>>,
        ))
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| io_err(e.to_string()))?;
            fs::create_dir_all(&app_data_dir).map_err(|e| io_err(e.to_string()))?;

            // Clean v2 SQLite file (leaves legacy v1 dailytodo.sqlite untouched as archive)
            let db_path = app_data_dir.join("dailytodo_v2.sqlite");
            let conn = Connection::open(db_path).map_err(|e| io_err(e.to_string()))?;
            conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
                .map_err(|e| io_err(e.to_string()))?;

            db::init_schema(&conn).map_err(io_err)?;
            dailytodo_core::agent::store::close_interrupted_runs(&conn).map_err(io_err)?;

            app.manage(AppState {
                conn: Arc::new(Mutex::new(conn)),
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            let app = window.app_handle();
            if let (tauri::WindowEvent::Moved(at), desktop::pet::LABEL) = (event, window.label()) {
                let at = at.to_logical::<f64>(window.scale_factor().unwrap_or(1.0));
                desktop::pet::moved(at.x, at.y);
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                // While the figures are on the desktop the app goes on; closing only puts the window away.
                if window.label() == "main" && app.get_webview_window(desktop::pet::LABEL).is_some() {
                    if let Some(state) = app.try_state::<AppState>() {
                        let _ = desktop::save_current_window_metrics(app, &state.conn.lock());
                    }
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::save_settings,
            commands::get_ai_config_cmd,
            commands::save_ai_config_cmd,
            commands::test_ai_connection,
            commands::get_user_profile,
            commands::save_user_profile,
            commands::list_shortcuts,
            commands::save_shortcuts,
            commands::get_overlay_state_cmd,
            commands::toggle_overlay_cmd,
            commands::update_overlay_cmd,
            commands::set_pet_open_cmd,
            commands::pet_drag_start_cmd,
            commands::pet_dropped_cmd,
            commands::pet_visible_bounds_cmd,
            commands::show_main_cmd,
            commands::save_window_metrics_cmd,
            commands::get_launch_on_login,
            commands::set_launch_on_login,
            commands::list_sections_cmd,
            commands::upsert_section_cmd,
            commands::delete_section_cmd,
            commands::reorder_sections_cmd,
            commands::list_goals_cmd,
            commands::upsert_goal_cmd,
            commands::delete_goal_cmd,
            commands::sync_task_steps_to_goal_cmd,
            commands::get_day_plan_cmd,
            commands::get_day_markdown_cmd,
            commands::apply_day_markdown_cmd,
            commands::upsert_task_cmd,
            commands::toggle_task_complete_cmd,
            commands::toggle_task_step_cmd,
            commands::delete_task_cmd,
            commands::defer_or_drop_task_cmd,
            commands::lock_day_plan_cmd,
            commands::set_day_feeling_cmd,
            commands::mark_day_disruption_cmd,
            commands::list_habit_groups_cmd,
            commands::upsert_habit_group_cmd,
            commands::delete_habit_group_cmd,
            commands::log_habit_delta_cmd,
            commands::list_habit_bundles_cmd,
            commands::upsert_habit_bundle_cmd,
            commands::delete_habit_bundle_cmd,
            commands::execute_habit_batch_cmd,
            commands::list_habit_logs_cmd,
            commands::list_rewards_cmd,
            commands::upsert_reward_cmd,
            commands::delete_reward_cmd,
            commands::redeem_reward_cmd,
            commands::list_redemptions_cmd,
            commands::get_coin_balance_cmd,
            commands::list_coin_ledger_cmd,
            commands::list_quick_notes_cmd,
            commands::create_quick_note_cmd,
            commands::update_quick_note_cmd,
            commands::delete_quick_note_cmd,
            commands::advance_note_review_cmd,
            commands::list_ebbinghaus_review_cmd,
            commands::get_daily_journal_cmd,
            commands::save_daily_journal_cmd,
            commands::list_daily_journals_cmd,
            commands::store_attachment_cmd,
            commands::list_attachments_cmd,
            commands::get_insights_overview_cmd,
            commands::update_weekly_season_cmd,
            commands::claim_weekly_season_bonus_cmd,
            commands::export_data_v2_cmd,
            commands::import_data_v2_cmd,
            commands::ai_propose_day_plan_cmd,
            commands::ai_parse_habit_batch_cmd,
            commands::ai_pet_lines_cmd,
            commands::ai_draft_daily_journal_cmd,
            commands::ai_generate_period_review_cmd,
            commands::ensure_day_initialized_cmd,
            commands::preview_day_plan_cmd,
            commands::apply_day_plan_cmd,
            commands::pull_deferred_cmd,
            commands::routine_health_cmd,
            commands::list_forecasts_cmd,
            commands::complete_task_ex_cmd,
            commands::complete_task_group_cmd,
            commands::start_focus_cmd,
            commands::save_focus_cmd,
            commands::get_active_timer_cmd,
            commands::set_active_timer_cmd,
            commands::log_time_cmd,
            commands::list_time_logs_cmd,
            commands::delete_time_log_cmd,
            commands::week_budget_cmd,
            commands::set_week_target_cmd,
            commands::pause_routine_cmd,
            commands::import_study_plan_cmd,
            commands::review_queue_cmd,
            commands::list_review_items_cmd,
            commands::rate_review_cmd,
            commands::make_review_from_task_cmd,
            commands::add_review_cmd,
            commands::update_review_cmd,
            commands::set_review_status_cmd,
            commands::delete_review_cmd,
            commands::list_memories_cmd,
            commands::upsert_memory_cmd,
            commands::delete_memory_cmd,
            commands::list_stickers_cmd,
            commands::companion_state_cmd,
            commands::companion_buy_cmd,
            commands::companion_wear_cmd,
            commands::companion_pat_cmd,
            commands::get_agent_state_cmd,
            commands::save_agent_state_cmd,
            commands::agent_send_cmd,
            commands::agent_stop_cmd,
            commands::agent_portrait_cmd,
            commands::agent_catch_up_cmd,
            commands::agent_confirmations_cmd,
            commands::agent_decide_cmd,
            commands::agent_undo_cmd,
            commands::agent_list_threads_cmd,
            commands::agent_create_thread_cmd,
            commands::agent_delete_thread_cmd,
            commands::agent_messages_cmd,
            commands::agent_runs_cmd,
            commands::refresh_brief_cmd,
            commands::agent_weekly_plan_cmd,
            commands::agent_reflect_cmd,
        ])
        .build(tauri::generate_context!())
        .expect("error while building DailyTodo v3")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                if let Some(window) = app.get_webview_window("main") {
                    let restore_on_top = app
                        .try_state::<AppState>()
                        .and_then(|s| desktop::get_overlay_state(&s.conn.lock()).ok())
                        .map(|st| st.enabled && st.always_on_top)
                        .unwrap_or(false);
                    if restore_on_top {
                        let _ = window.set_always_on_top(false);
                    }
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                    if restore_on_top {
                        let win = window.clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_millis(180));
                            let _ = win.set_always_on_top(true);
                        });
                    }
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
