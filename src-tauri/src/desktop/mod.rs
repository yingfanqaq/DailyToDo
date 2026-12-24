pub mod pet;

use rusqlite::Connection;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Position, Size};

use dailytodo_core::db::{get_kv, set_kv, KV_NORMAL_WINDOW_STATE, KV_OVERLAY_STATE};
use dailytodo_core::models::{CmdResult, NormalWindowState, OverlayState};

pub fn get_overlay_state(conn: &Connection) -> CmdResult<OverlayState> {
    Ok(get_kv::<OverlayState>(conn, KV_OVERLAY_STATE)?.unwrap_or_default())
}

pub fn get_normal_window_state(conn: &Connection) -> CmdResult<NormalWindowState> {
    Ok(get_kv::<NormalWindowState>(conn, KV_NORMAL_WINDOW_STATE)?.unwrap_or_default())
}

/// Safely reads current window metrics in LOGICAL pixels (fixes v1 Retina 2x physical/logical bug!)
fn read_logical_metrics(window: &tauri::WebviewWindow) -> Option<(f64, f64, f64, f64)> {
    let scale = window.scale_factor().unwrap_or(1.0).max(0.5);
    let pos = window.outer_position().ok()?;
    let size = window.outer_size().ok()?;
    let lx = (pos.x as f64 / scale).clamp(0.0, 3840.0);
    let ly = (pos.y as f64 / scale).clamp(24.0, 2160.0);
    let lw = (size.width as f64 / scale).clamp(320.0, 2400.0);
    let lh = (size.height as f64 / scale).clamp(380.0, 1600.0);
    Some((lx, ly, lw, lh))
}

pub fn apply_overlay_window(app: &AppHandle, state: &OverlayState) -> CmdResult<()> {
    if let Some(window) = app.get_webview_window("main") {
        window
            .set_always_on_top(state.enabled && state.always_on_top)
            .map_err(|e| e.to_string())?;
        window
            .set_resizable(!(state.enabled && state.locked))
            .map_err(|e| e.to_string())?;

        if state.enabled {
            let w = state.width.clamp(320.0, 580.0);
            let h = state.height.clamp(420.0, 960.0);
            let x = state.x.clamp(0.0, 3400.0);
            let y = state.y.clamp(24.0, 1800.0);
            window
                .set_size(Size::Logical(LogicalSize::new(w, h)))
                .map_err(|e| e.to_string())?;
            window
                .set_position(Position::Logical(LogicalPosition::new(x, y)))
                .map_err(|e| e.to_string())?;
        }
        let _ = window.show();
        let _ = window.set_focus();
    }
    Ok(())
}

pub fn set_overlay_enabled(
    app: &AppHandle,
    conn: &Connection,
    enabled: bool,
) -> CmdResult<OverlayState> {
    let mut current = get_overlay_state(conn)?;

    if let Some(window) = app.get_webview_window("main") {
        if enabled {
            if let Some((lx, ly, lw, lh)) = read_logical_metrics(&window) {
                let normal = NormalWindowState {
                    x: lx,
                    y: ly,
                    width: lw.max(920.0),
                    height: lh.max(660.0),
                };
                set_kv(conn, KV_NORMAL_WINDOW_STATE, &normal, "local_only")?;
            }
            current.enabled = true;
            current.always_on_top = true;
            current.width = current.width.clamp(340.0, 520.0);
            current.height = current.height.clamp(460.0, 860.0);
            set_kv(conn, KV_OVERLAY_STATE, &current, "local_only")?;
            apply_overlay_window(app, &current)?;
        } else {
            if let Some((lx, ly, lw, lh)) = read_logical_metrics(&window) {
                current.x = lx;
                current.y = ly;
                current.width = lw.clamp(340.0, 580.0);
                current.height = lh.clamp(440.0, 960.0);
            }
            current.enabled = false;
            current.locked = false;
            set_kv(conn, KV_OVERLAY_STATE, &current, "local_only")?;

            let normal = get_normal_window_state(conn)?;
            window.set_always_on_top(false).map_err(|e| e.to_string())?;
            window.set_resizable(true).map_err(|e| e.to_string())?;
            window
                .set_size(Size::Logical(LogicalSize::new(
                    normal.width.clamp(920.0, 1920.0),
                    normal.height.clamp(660.0, 1200.0),
                )))
                .map_err(|e| e.to_string())?;
            window
                .set_position(Position::Logical(LogicalPosition::new(
                    normal.x.clamp(0.0, 3200.0),
                    normal.y.clamp(24.0, 1600.0),
                )))
                .map_err(|e| e.to_string())?;
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
    get_overlay_state(conn)
}

pub fn update_overlay_state(
    app: &AppHandle,
    conn: &Connection,
    mut input: OverlayState,
) -> CmdResult<OverlayState> {
    input.opacity = input.opacity.clamp(0.55, 1.0);
    if let Some(window) = app.get_webview_window("main") {
        if input.enabled {
            if let Some((lx, ly, lw, lh)) = read_logical_metrics(&window) {
                input.x = lx;
                input.y = ly;
                input.width = lw.clamp(320.0, 620.0);
                input.height = lh.clamp(400.0, 980.0);
            }
        }
        window
            .set_always_on_top(input.enabled && input.always_on_top)
            .map_err(|e| e.to_string())?;
        window
            .set_resizable(!(input.enabled && input.locked))
            .map_err(|e| e.to_string())?;
    } else {
        input.width = input.width.clamp(320.0, 620.0);
        input.height = input.height.clamp(400.0, 980.0);
    }
    set_kv(conn, KV_OVERLAY_STATE, &input, "local_only")?;
    Ok(input)
}

pub fn save_current_window_metrics(app: &AppHandle, conn: &Connection) -> CmdResult<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let Some((lx, ly, lw, lh)) = read_logical_metrics(&window) else {
        return Ok(());
    };
    let mut overlay = get_overlay_state(conn)?;
    if overlay.enabled {
        overlay.x = lx;
        overlay.y = ly;
        overlay.width = lw.clamp(320.0, 620.0);
        overlay.height = lh.clamp(400.0, 980.0);
        set_kv(conn, KV_OVERLAY_STATE, &overlay, "local_only")?;
    } else {
        let normal = NormalWindowState {
            x: lx,
            y: ly,
            width: lw.clamp(920.0, 1920.0),
            height: lh.clamp(660.0, 1200.0),
        };
        set_kv(conn, KV_NORMAL_WINDOW_STATE, &normal, "local_only")?;
    }
    Ok(())
}
