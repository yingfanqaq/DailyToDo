//! The little figures that live on the desktop: a small see-through window of their own.
//! Clicks beside them go through to whatever is behind (the page toggles that).

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, LogicalPosition, Manager, Monitor, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use dailytodo_core::db::{get_kv, set_kv};
use dailytodo_core::models::CmdResult;

pub const LABEL: &str = "pet";
const KV_POSITION: &str = "pet_position";
/// Room for the figures at the bottom and their bubble above.
const WIDTH: f64 = 420.0;
const HEIGHT: f64 = 690.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// A rectangle in logical pixels.
#[derive(Debug, Clone, Copy)]
struct Area {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

fn work_area(monitor: &Monitor) -> Area {
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    Area {
        x: area.position.x as f64 / scale,
        y: area.position.y as f64 / scale,
        width: area.size.width as f64 / scale,
        height: area.size.height as f64 / scale,
    }
}

/// The closest place where the whole window is on a screen; without a wish, the bottom right
/// corner of the first one. The figures stand at the bottom, so that decides which screen it is.
fn settle(wish: Option<Point>, screens: &[Area]) -> Option<Point> {
    let first = *screens.first()?;
    let Some(p) = wish else {
        return Some(Point { x: first.x + first.width - WIDTH, y: first.y + first.height - HEIGHT });
    };
    let feet = (p.x + WIDTH / 2.0, p.y + HEIGHT - 60.0);
    let distance = |a: &Area| {
        let dx = (a.x - feet.0).max(feet.0 - a.x - a.width).max(0.0);
        let dy = (a.y - feet.1).max(feet.1 - a.y - a.height).max(0.0);
        dx * dx + dy * dy
    };
    let screen = screens.iter().copied().min_by(|a, b| distance(a).total_cmp(&distance(b)))?;
    Some(Point {
        x: p.x.min(screen.x + screen.width - WIDTH).max(screen.x),
        y: p.y.min(screen.y + screen.height - HEIGHT).max(screen.y),
    })
}

fn screens(app: &AppHandle) -> Vec<Area> {
    let primary = app.primary_monitor().ok().flatten();
    let others = app.available_monitors().unwrap_or_default();
    primary.iter().chain(others.iter()).map(work_area).collect()
}

fn position(window: &WebviewWindow) -> CmdResult<Point> {
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let p = window.outer_position().map_err(|e| e.to_string())?.to_logical::<f64>(scale);
    Ok(Point { x: p.x, y: p.y })
}

/// Hiding the app (⌘H) puts its windows away, but the figures belong to the desktop.
fn stay_when_hidden(window: &WebviewWindow) {
    #[cfg(target_os = "macos")]
    {
        let own = window.clone();
        let _ = window.run_on_main_thread(move || {
            if let Ok(ns) = own.ns_window() {
                // SAFETY: a live NSWindow, on the main thread; -[NSWindow setCanHide:] takes a BOOL.
                unsafe {
                    let _: () = objc2::msg_send![ns.cast::<objc2::runtime::AnyObject>(), setCanHide: false];
                }
            }
        });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = window;
}

/// Where the pointer is on the desktop, in logical pixels from the top left. Safe on any thread.
#[cfg(target_os = "macos")]
fn pointer(_app: &AppHandle) -> Option<Point> {
    use std::ffi::c_void;
    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn CGEventCreate(source: *const c_void) -> *const c_void;
        fn CGEventGetLocation(event: *const c_void) -> CgPoint;
        fn CFRelease(object: *const c_void);
    }
    #[repr(C)]
    struct CgPoint {
        x: f64,
        y: f64,
    }
    // SAFETY: plain CoreGraphics calls; the event is ours, checked, and released once.
    unsafe {
        let event = CGEventCreate(std::ptr::null());
        if event.is_null() {
            return None;
        }
        let CgPoint { x, y } = CGEventGetLocation(event);
        CFRelease(event);
        Some(Point { x, y })
    }
}
#[cfg(not(target_os = "macos"))]
fn pointer(app: &AppHandle) -> Option<Point> {
    let at = app.cursor_position().ok()?;
    let scale = app.primary_monitor().ok().flatten().map_or(1.0, |m| m.scale_factor());
    Some(Point { x: at.x / scale, y: at.y / scale })
}

/// How often the pointer is looked up, and how often the page hears of it while it is elsewhere:
/// eyes that follow from afar need less than a click that has to land.
const LOOK: Duration = Duration::from_millis(40);
const AFAR: Duration = Duration::from_millis(120);
/// The upper left corner of the window; `moved` keeps it up to date.
static CORNER: Mutex<Point> = Mutex::new(Point { x: 0.0, y: 0.0 });
/// Goes up with each window, so that the watcher of the one before stops.
static WINDOWS: AtomicU64 = AtomicU64::new(0);

pub fn moved(x: f64, y: f64) {
    *CORNER.lock() = Point { x, y };
}

fn over_window(p: Point, corner: Point) -> bool {
    p.x >= corner.x && p.x < corner.x + WIDTH && p.y >= corner.y && p.y < corner.y + HEIGHT
}

/// Tells the page where the pointer is, but only when it has moved.
fn watch_pointer(app: AppHandle) {
    let mine = WINDOWS.fetch_add(1, Ordering::Relaxed) + 1;
    std::thread::spawn(move || {
        let mut last: Option<Point> = None;
        let mut told = Instant::now();
        while WINDOWS.load(Ordering::Relaxed) == mine {
            std::thread::sleep(LOOK);
            let Some(at) = pointer(&app) else { continue };
            if last == Some(at) || (told.elapsed() < AFAR && !over_window(at, *CORNER.lock())) {
                continue;
            }
            last = Some(at);
            told = Instant::now();
            let _ = app.emit_to(LABEL, "pet://pointer", at);
        }
    });
}

pub fn set_open(app: &AppHandle, conn: &Connection, open: bool) -> CmdResult<()> {
    match (app.get_webview_window(LABEL), open) {
        (Some(window), false) => {
            WINDOWS.fetch_add(1, Ordering::Relaxed);
            window.destroy().map_err(|e| e.to_string())
        }
        (None, true) => {
            let at = settle(get_kv(conn, KV_POSITION)?, &screens(app)).unwrap_or(Point { x: 80.0, y: 80.0 });
            WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
                .title("DailyTodo 小人")
                .inner_size(WIDTH, HEIGHT)
                .position(at.x, at.y)
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .resizable(false)
                .always_on_top(true)
                .visible_on_all_workspaces(true)
                .skip_taskbar(true)
                .focused(false)
                .accept_first_mouse(true)
                .build()
                .map(|window| {
                    stay_when_hidden(&window);
                    moved(at.x, at.y);
                    watch_pointer(app.clone());
                })
                .map_err(|e| e.to_string())
        }
        _ => Ok(()),
    }
}

/// After a drag: brings the window back onto the screen, remembers the place, and returns how
/// far it had to be moved, so the figures can stay where they were dropped.
pub fn dropped(app: &AppHandle, conn: &Connection) -> CmdResult<Point> {
    let Some(window) = app.get_webview_window(LABEL) else {
        return Ok(Point { x: 0.0, y: 0.0 });
    };
    let from = position(&window)?;
    let to = settle(Some(from), &screens(app)).unwrap_or(from);
    if to != from {
        window.set_position(LogicalPosition::new(to.x, to.y)).map_err(|e| e.to_string())?;
    }
    set_kv(conn, KV_POSITION, &to, "local_only")?;
    Ok(Point { x: to.x - from.x, y: to.y - from.y })
}

#[cfg(test)]
mod tests {
    use super::*;

    const LAPTOP: Area = Area { x: 0.0, y: 25.0, width: 1440.0, height: 800.0 };
    const DESK: Area = Area { x: 1440.0, y: 0.0, width: 1920.0, height: 1080.0 };

    #[test]
    fn starts_in_the_corner_and_stays_on_the_screen_it_was_dropped_on() {
        let corner = settle(None, &[LAPTOP, DESK]).unwrap();
        assert_eq!(corner, Point { x: 1020.0, y: 135.0 });
        let free = Point { x: 300.0, y: 100.0 };
        assert_eq!(settle(Some(free), &[LAPTOP]), Some(free));
        // Dragged past the left edge and the Dock.
        assert_eq!(settle(Some(Point { x: -150.0, y: 700.0 }), &[LAPTOP]), Some(Point { x: 0.0, y: 135.0 }));
        assert_eq!(settle(Some(Point { x: 2000.0, y: 900.0 }), &[LAPTOP, DESK]), Some(Point { x: 2000.0, y: 390.0 }));
    }

    #[test]
    fn knows_when_the_pointer_is_over_it() {
        let corner = Point { x: 100.0, y: 50.0 };
        assert!(over_window(corner, corner));
        assert!(over_window(Point { x: 519.0, y: 739.0 }, corner));
        assert!(!over_window(Point { x: 520.0, y: 300.0 }, corner));
        assert!(!over_window(Point { x: 300.0, y: 49.0 }, corner));
    }

    #[test]
    fn comes_back_when_its_screen_is_gone() {
        assert_eq!(settle(Some(Point { x: 2500.0, y: 300.0 }), &[LAPTOP]), Some(Point { x: 1020.0, y: 135.0 }));
        assert_eq!(settle(None, &[]), None);
    }
}
