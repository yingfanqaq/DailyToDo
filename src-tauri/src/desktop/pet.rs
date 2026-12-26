//! The little figures that live on the desktop: a small see-through window of their own.
//! Clicks beside them go through to whatever is behind (the page toggles that).

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, LogicalPosition, Manager, Monitor, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use dailytodo_core::db::{get_kv, set_kv};
use dailytodo_core::models::CmdResult;

pub const LABEL: &str = "pet";
const KV_POSITION: &str = "pet_position";
/// Room for the figures at the bottom (up to 1.5x zoom) and their bubble above.
const WIDTH: f64 = 480.0;
const HEIGHT: f64 = 760.0;
/// Only transparent margins may extend beyond the work area.
const EDGE_SLACK_X: f64 = 180.0;
// Native fallback drags have no in-webview lift. Keep their original window limit.
const MAX_LIFT: f64 = if cfg!(target_os = "macos") { HEIGHT - 60.0 } else { 440.0 };
const BOTTOM_SLACK: f64 = 12.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// Portion of the native window in the work area, plus the figure's rise inside it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct VisibleBounds {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
    pub lift: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct Placement {
    window: Point,
    lift: f64,
}

impl Placement {
    /// Persist the same virtual top-left as older versions, independent of AppKit's limits.
    fn saved(self) -> Point {
        Point { x: self.window.x, y: self.window.y - self.lift }
    }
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

fn nearest_screen(p: Point, screens: &[Area]) -> Option<Area> {
    let feet = (p.x + WIDTH / 2.0, p.y + HEIGHT - 60.0);
    let distance = |a: &Area| {
        let dx = (a.x - feet.0).max(feet.0 - a.x - a.width).max(0.0);
        let dy = (a.y - feet.1).max(feet.1 - a.y - a.height).max(0.0);
        dx * dx + dy * dy
    };
    screens.iter().copied().min_by(|a, b| distance(a).total_cmp(&distance(b)))
}

/// The closest place where the visible pet body is comfortably on a screen; without a wish,
/// the bottom right corner of the first one. Invisible bubble padding may extend past screen edges.
fn settle(wish: Option<Point>, screens: &[Area]) -> Option<Point> {
    let first = *screens.first()?;
    let Some(p) = wish else {
        return Some(Point { x: first.x + first.width - WIDTH, y: first.y + first.height - HEIGHT });
    };
    let screen = nearest_screen(p, screens)?;
    let min_x = screen.x - EDGE_SLACK_X;
    let max_x = screen.x + screen.width - WIDTH + EDGE_SLACK_X;
    let min_y = screen.y - MAX_LIFT;
    let max_y = screen.y + screen.height - HEIGHT + BOTTOM_SLACK;
    Some(Point {
        x: p.x.min(max_x).max(min_x),
        y: p.y.min(max_y).max(min_y),
    })
}

/// AppKit clamps even borderless windows to the menu bar. Spend the rest of
/// the upward movement inside the webview, keeping screen-space feet continuous.
#[cfg(any(target_os = "macos", test))]
fn placement(wish: Point, screens: &[Area], max_lift: f64) -> Placement {
    let pos = settle(Some(wish), screens).unwrap_or(wish);
    let top = nearest_screen(pos, screens).map_or(pos.y, |screen| screen.y);
    Placement {
        window: Point { x: pos.x, y: pos.y.max(top) },
        lift: (top - pos.y).clamp(0.0, max_lift.clamp(0.0, MAX_LIFT)),
    }
}

fn bounds_on_screen(at: Placement, screens: &[Area]) -> VisibleBounds {
    let Placement { window: pos, lift } = at;
    let Some(screen) = nearest_screen(at.saved(), screens) else {
        return VisibleBounds { left: 0.0, top: 0.0, right: WIDTH, bottom: HEIGHT, lift };
    };
    let left = (screen.x - pos.x).clamp(0.0, WIDTH);
    let top = (screen.y - pos.y).clamp(0.0, HEIGHT);
    let right = (screen.x + screen.width - pos.x).clamp(left, WIDTH);
    let bottom = (screen.y + screen.height - pos.y).clamp(top, HEIGHT);
    VisibleBounds { left, top, right, bottom, lift }
}

pub fn visible_bounds(app: &AppHandle) -> CmdResult<VisibleBounds> {
    let Some(window) = app.get_webview_window(LABEL) else {
        return Ok(VisibleBounds { left: 0.0, top: 0.0, right: WIDTH, bottom: HEIGHT, lift: 0.0 });
    };
    let pos = position(&window)?;
    let lift = *LIFT.lock();
    Ok(bounds_on_screen(Placement { window: pos, lift }, &screens(app)))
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

#[cfg(target_os = "macos")]
fn left_button_down() -> bool {
    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn CGEventSourceButtonState(state_id: i32, button: u32) -> bool;
    }
    // SAFETY: plain CoreGraphics query; 0 = kCGEventSourceStateCombinedSessionState, 0 = left mouse button.
    unsafe { CGEventSourceButtonState(0, 0) }
}

/// How often the pointer is looked up, and how often the page hears of it while it is elsewhere:
/// eyes that follow from afar need less than a click that has to land.
const LOOK: Duration = Duration::from_millis(40);
const AFAR: Duration = Duration::from_millis(120);
/// The upper left corner of the window; `moved` keeps it up to date.
static CORNER: Mutex<Point> = Mutex::new(Point { x: 0.0, y: 0.0 });
static LIFT: Mutex<f64> = Mutex::new(0.0);
/// Goes up with each window, so that the watcher of the one before stops.
static WINDOWS: AtomicU64 = AtomicU64::new(0);
/// Non-zero while a native macOS drag loop is driving the pet window.
static DRAGGING: AtomicU64 = AtomicU64::new(0);
static DRAG_SEQ: AtomicU64 = AtomicU64::new(0);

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
            if DRAGGING.load(Ordering::Relaxed) != 0 {
                continue;
            }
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
            DRAGGING.store(0, Ordering::Relaxed);
            window.destroy().map_err(|e| e.to_string())
        }
        (None, true) => {
            let monitors = screens(app);
            let wish = settle(get_kv(conn, KV_POSITION)?, &monitors).unwrap_or(Point { x: 80.0, y: 80.0 });
            #[cfg(target_os = "macos")]
            let Placement { window: at, lift } = placement(wish, &monitors, MAX_LIFT);
            #[cfg(not(target_os = "macos"))]
            let (at, lift) = (wish, 0.0);
            *LIFT.lock() = lift;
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

/// Drives a direct CoreGraphics drag on macOS using logical screen coordinates so we never hit
/// tao's `performWindowDragWithEvent` 0x15 screen-vs-window coordinate teleport bug.
/// Returns `true` when Rust owns the full drag lifecycle and will emit `pet://dropped` on release.
pub fn start_drag(app: AppHandle, conn: Arc<Mutex<Connection>>, lift: f64, max_lift: f64) -> CmdResult<bool> {
    #[cfg(target_os = "macos")]
    {
        let Some(window) = app.get_webview_window(LABEL) else {
            return Ok(false);
        };
        let from = Placement { window: position(&window)?, lift: lift.clamp(0.0, MAX_LIFT) };
        let monitors = screens(&app);
        let Some(start_ptr) = pointer(&app) else {
            return Ok(false);
        };
        let offset = Point { x: from.window.x - start_ptr.x, y: from.saved().y - start_ptr.y };
        let gen = DRAG_SEQ.fetch_add(1, Ordering::Relaxed) + 1;
        let win_gen = WINDOWS.load(Ordering::Relaxed);
        DRAGGING.store(gen, Ordering::Relaxed);

        std::thread::spawn(move || {
            let mut last = from;
            let mut visible = bounds_on_screen(from, &monitors);
            while DRAGGING.load(Ordering::Relaxed) == gen
                && WINDOWS.load(Ordering::Relaxed) == win_gen
            {
                let down = left_button_down();
                if let Some(cur) = pointer(&app) {
                    let at = placement(Point { x: cur.x + offset.x, y: cur.y + offset.y }, &monitors, max_lift);
                    if at.window != last.window {
                        if window.set_position(LogicalPosition::new(at.window.x, at.window.y)).is_err() {
                            break;
                        }
                    }
                    // Carry the figure and its speech bubble together, including edge clipping.
                    if at != last {
                        let next = bounds_on_screen(at, &monitors);
                        if next != visible {
                            let _ = app.emit_to(LABEL, "pet://bounds", next);
                            visible = next;
                        }
                    }
                    last = at;
                }
                if !down { break; }
                std::thread::sleep(Duration::from_millis(8));
            }
            if DRAGGING
                .compare_exchange(gen, 0, Ordering::Relaxed, Ordering::Relaxed)
                .is_ok()
                && WINDOWS.load(Ordering::Relaxed) == win_gen
            {
                *LIFT.lock() = last.lift;
                // Never wait for the main thread to query a window while holding the DB lock.
                let _ = set_kv(&conn.lock(), KV_POSITION, &last.saved(), "local_only");
                let _ = app.emit_to(LABEL, "pet://bounds", visible);
                let _ = app.emit_to(LABEL, "pet://dropped", Point { x: 0.0, y: 0.0 });
            }
        });
        Ok(true)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, conn, lift, max_lift);
        Ok(false)
    }
}

/// After a drag: brings the window back onto the screen, remembers the place, and returns how
/// far it had to be moved, so the figures can stay where they were dropped.
pub fn dropped(app: &AppHandle, conn: &Connection) -> CmdResult<Point> {
    let Some(window) = app.get_webview_window(LABEL) else {
        return Ok(Point { x: 0.0, y: 0.0 });
    };
    let from = position(&window)?;
    let all_screens = screens(app);
    let to = settle(Some(from), &all_screens).unwrap_or(from);
    let dx = to.x - from.x;
    let dy = to.y - from.y;
    if dx.abs() > 0.5 || dy.abs() > 0.5 {
        window.set_position(LogicalPosition::new(to.x, to.y)).map_err(|e| e.to_string())?;
    }
    moved(to.x, to.y);
    set_kv(conn, KV_POSITION, &to, "local_only")?;
    let _ = app.emit_to(LABEL, "pet://bounds", bounds_on_screen(Placement { window: to, lift: 0.0 }, &all_screens));
    Ok(Point { x: if dx.abs() > 0.5 { dx } else { 0.0 }, y: if dy.abs() > 0.5 { dy } else { 0.0 } })
}

#[cfg(test)]
mod tests {
    use super::*;

    const LAPTOP: Area = Area { x: 0.0, y: 25.0, width: 1440.0, height: 800.0 };
    const DESK: Area = Area { x: 1440.0, y: 0.0, width: 1920.0, height: 1080.0 };

    #[test]
    #[cfg(target_os = "macos")]
    fn menu_bar_does_not_pin_the_figure_halfway_down_the_screen() {
        let screen = Area { x: 0.0, y: 38.0, width: 1710.0, height: 1074.0 };
        for height in [61.0, 194.0, 304.0, 456.0] {
            let max_lift = HEIGHT - 12.0 - height;
            let top = placement(Point { x: 500.0, y: -800.0 }, &[screen], max_lift);
            assert_eq!(top.window.y, screen.y);
            assert_eq!(top.window.y + HEIGHT - 12.0 - top.lift - height, screen.y);
            assert_eq!(placement(top.saved(), &[screen], max_lift), top);
            // The next drag starts at the figure's current position, including the previous lift.
            let mut down = top.saved();
            down.y += 60.0;
            let next = placement(down, &[screen], max_lift);
            assert_eq!(next.lift, top.lift - 60.0);
            down.y = 150.0;
            assert_eq!(placement(down, &[screen], max_lift).lift, 0.0);
        }
    }

    #[test]
    fn starts_in_the_corner_and_allows_edge_and_upper_screen_placement() {
        let corner = settle(None, &[LAPTOP, DESK]).unwrap();
        assert_eq!(corner, Point { x: 960.0, y: 65.0 });
        // Free placement anywhere including upper half and near left/right edges.
        let upper_left = Point { x: -120.0, y: -320.0 };
        assert_eq!(settle(Some(upper_left), &[LAPTOP]), Some(upper_left));
        // Dragged way past the left edge and bottom Dock -> clamped only to visible pet bounds.
        assert_eq!(settle(Some(Point { x: -300.0, y: 700.0 }), &[LAPTOP]), Some(Point { x: -180.0, y: 77.0 }));
        // Dragged past top menu bar -> head stays below menu bar.
        assert_eq!(placement(Point { x: 300.0, y: -600.0 }, &[LAPTOP], 440.0).saved(), Point { x: 300.0, y: -415.0 });
        // Secondary monitor keeps its own bounds.
        assert_eq!(settle(Some(Point { x: 2000.0, y: 900.0 }), &[LAPTOP, DESK]), Some(Point { x: 2000.0, y: 332.0 }));
        // Visible bounds report the on-screen portion when tucked at top-left.
        let b = bounds_on_screen(placement(upper_left, &[LAPTOP], MAX_LIFT), &[LAPTOP]);
        assert_eq!(b, VisibleBounds { left: 120.0, top: 0.0, right: WIDTH, bottom: HEIGHT, lift: 345.0 });
    }

    #[test]
    fn knows_when_the_pointer_is_over_it() {
        let corner = Point { x: 100.0, y: 50.0 };
        assert!(over_window(corner, corner));
        assert!(over_window(Point { x: 579.0, y: 809.0 }, corner));
        assert!(!over_window(Point { x: 580.0, y: 300.0 }, corner));
        assert!(!over_window(Point { x: 300.0, y: 49.0 }, corner));
    }

    #[test]
    fn comes_back_when_its_screen_is_gone() {
        assert_eq!(settle(Some(Point { x: 2500.0, y: 300.0 }), &[LAPTOP]), Some(Point { x: 1140.0, y: 77.0 }));
        assert_eq!(settle(None, &[]), None);
    }
}
