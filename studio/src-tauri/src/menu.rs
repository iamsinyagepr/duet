//! The app's windows, the tray, and the app's own menu commands.
//!
//! The app's windows have no OS frame: the page draws the title bar, menus
//! included (src/components/DesktopTitleBar.tsx, src/platform/menuModel.ts).
//! A page's shortcuts are replayed in the page; the app's own items (New
//! window, Close window, Quit, Reload, Full screen, Documentation, Get in
//! touch) come here by `menu_run`, as do their keys: on Windows a native
//! accelerator never fires while the webview has the keyboard
//! (appCommandFor in menuModel.ts).

use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

/// Duet's site: its docs, and where to ask (its GitHub issues).
const SITE: &str = "https://iamsinyagepr.github.io/duet";

/// The app's own menu items, from a page (its title bar, or their keys). Only these.
///
/// Async on purpose: on Windows, a window made from a synchronous command
/// deadlocks its webview (it stays on about:blank; tauri-apps/tauri#4121).
#[tauri::command]
pub async fn menu_run(app: AppHandle, window: WebviewWindow, id: String) -> Result<(), String> {
    match id.as_str() {
        // On the window it was chosen in, whatever Windows thinks has focus.
        "new-window" | "close-window" | "quit" | "fullscreen" | "reload" | "docs" | "contact" => {
            handle_in(&app, Some(window), &id);
            Ok(())
        }
        _ => Err(format!("not an app command: {id}")),
    }
}

/// The window being used, or the main one (a click in the tray has none).
fn focused<R: Runtime>(app: &AppHandle<R>) -> Option<WebviewWindow<R>> {
    let windows = app.webview_windows();
    windows
        .values()
        .find(|window| window.is_focused().unwrap_or(false))
        .cloned()
        .or_else(|| windows.get("main").cloned())
}

pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    }
}

static WINDOWS: AtomicUsize = AtomicUsize::new(1);

/// Another window on the page `from` is showing. They share the keychain and
/// the database; each is labelled `w-<n>` (capabilities/default.json).
fn open_window<R: Runtime>(app: &AppHandle<R>, from: Option<&WebviewWindow<R>>) -> tauri::Result<()> {
    let path = from
        .and_then(|window| window.url().ok())
        .map(|url| url.path().trim_start_matches('/').to_string())
        .unwrap_or_default();
    let label = format!("w-{}", WINDOWS.fetch_add(1, Ordering::Relaxed));
    // No OS frame: the page draws the title bar (DesktopTitleBar.tsx).
    WebviewWindowBuilder::new(app, label, WebviewUrl::App(PathBuf::from(path)))
        .title(crate::edition::APP_NAME)
        .inner_size(1280.0, 840.0)
        .min_inner_size(960.0, 640.0)
        .decorations(false)
        .build()?;
    Ok(())
}

/// Windows a page opened with `window_open`, by label, and the window that
/// opened each: closing an opener closes what it opened (a project's detached
/// preview goes with its editor).
#[derive(Default)]
pub struct Opened(std::sync::Mutex<std::collections::HashMap<String, String>>);

/// Only these keys: a page can open its project's preview or output panel,
/// nothing else.
fn openable(key: &str) -> bool {
    (key.starts_with("studio-preview-") || key.starts_with("studio-panel-"))
        && key.len() <= 120
        && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// A window at an app route (never another site), under `key`. If it's open
/// already, it comes forward instead. No menu bar, no frame: it's a tool window.
///
/// Async: on Windows a window made from a synchronous command deadlocks its
/// webview (tauri-apps/tauri#4121).
#[tauri::command]
pub async fn window_open(
    app: AppHandle,
    window: WebviewWindow,
    key: String,
    path: String,
    title: String,
    width: f64,
    height: f64,
) -> Result<(), String> {
    // A preview doesn't open windows (S06): only the editor detaches things.
    crate::access::editor_window(&window)?;
    if !openable(&key) {
        return Err(format!("not a window this app opens: {key}"));
    }
    if !path.starts_with('/') || path.contains("://") || path.contains("..") {
        return Err("a window opens an app page, like /studio-preview/<id>".into());
    }
    if let Some(open) = app.get_webview_window(&key) {
        let _ = open.unminimize();
        let _ = open.show();
        return open.set_focus().map_err(|error| error.to_string());
    }
    // Frameless and see-through: only the device and the page's toolbar show,
    // whose grip, minimize, close and resize corner stand in for the OS frame
    // (capabilities/preview.json). No shadow: it would outline the invisible box.
    // Never bigger than the space it opens in (90% of the opener's monitor,
    // less the taskbar), centred there: a window reaching under the taskbar
    // hides its own resize corner.
    let place = fit_to_screen(&window, width, height);
    // The output panel draws itself the same way: the rounded panel as it is
    // in the editor, its tab bar the grip, its ✕ putting it back
    // (capabilities/panel-window.json lets it resize itself).
    let see_through = key.starts_with("studio-preview-") || key.starts_with("studio-panel-");
    let created = WebviewWindowBuilder::new(&app, &key, WebviewUrl::App(PathBuf::from(path.trim_start_matches('/'))))
        .title(title)
        .inner_size(place.width, place.height)
        .position(place.x, place.y)
        .min_inner_size(240.0, 320.0)
        .decorations(false)
        .transparent(see_through)
        .shadow(!see_through)
        .build()
        .map_err(|error| error.to_string())?;
    let _ = created.remove_menu();
    if let Ok(mut opened) = app.state::<Opened>().0.lock() {
        opened.insert(key, window.label().to_string());
    }
    Ok(())
}

/// Where a new window goes, in logical pixels.
#[derive(Debug, PartialEq)]
pub struct Place {
    pub width: f64,
    pub height: f64,
    pub x: f64,
    pub y: f64,
}

/// `width` × `height`, shrunk to fit the work area (the screen less the
/// taskbar) of the monitor `opener` is on, and centred in it.
pub fn fit_to_screen<R: Runtime>(opener: &WebviewWindow<R>, width: f64, height: f64) -> Place {
    let area = opener.current_monitor().ok().flatten().map(|monitor| {
        let scale = monitor.scale_factor();
        let work = monitor.work_area();
        let position = work.position.to_logical::<f64>(scale);
        let size = work.size.to_logical::<f64>(scale);
        (position.x, position.y, size.width, size.height)
    });
    fit(width, height, area.unwrap_or((0.0, 0.0, 2400.0, 2400.0)))
}

fn fit(width: f64, height: f64, (left, top, area_width, area_height): (f64, f64, f64, f64)) -> Place {
    let width = width.min(area_width * 0.9).clamp(240.0, 2400.0);
    let height = height.min(area_height * 0.9).clamp(320.0, 2400.0);
    Place { width, height, x: left + ((area_width - width) / 2.0).max(0.0), y: top + ((area_height - height) / 2.0).max(0.0) }
}

#[tauri::command]
pub async fn window_close(app: AppHandle, key: String) -> Result<(), String> {
    if !openable(&key) {
        return Err(format!("not a window this app opens: {key}"));
    }
    if let Some(window) = app.get_webview_window(&key) {
        window.close().map_err(|error| error.to_string())?;
    }
    Ok(())
}

/// A window went away: what it opened goes too, and it's forgotten.
pub fn closed<R: Runtime>(app: &AppHandle<R>, label: &str) {
    let children: Vec<String> = match app.state::<Opened>().0.lock() {
        Ok(mut opened) => {
            opened.remove(label);
            let children = opened.iter().filter(|(_, owner)| owner.as_str() == label).map(|(child, _)| child.clone()).collect();
            opened.retain(|_, owner| owner.as_str() != label);
            children
        }
        Err(_) => return,
    };
    for child in children {
        if let Some(window) = app.get_webview_window(&child) {
            let _ = window.close();
        }
    }
}

/// Every menu's items: the menu bar's and the tray's, on the window in use.
pub fn handle<R: Runtime>(app: &AppHandle<R>, id: &str) {
    handle_in(app, focused(app), id);
}

fn handle_in<R: Runtime>(app: &AppHandle<R>, window: Option<WebviewWindow<R>>, id: &str) {
    match id {
        "new-window" => {
            if let Err(error) = open_window(app, window.as_ref()) {
                eprintln!("could not open a window: {error}");
            }
        }
        // The main window hides (the tray keeps it, for notifications);
        // others close.
        "close-window" => {
            if let Some(window) = window {
                let _ = if window.label() == "main" { window.hide() } else { window.close() };
            }
        }
        "quit" => app.exit(0),
        "show" => show_main(app),
        "reload" => {
            if let Some(window) = window {
                let _ = window.eval("location.reload()");
            }
        }
        "fullscreen" => {
            if let Some(window) = window {
                let _ = window.set_fullscreen(!window.is_fullscreen().unwrap_or(false));
            }
        }
        "docs" => {
            let _ = app.opener().open_url(format!("{SITE}/docs"), None::<&str>);
        }
        "contact" => {
            let _ = app.opener().open_url("https://github.com/iamsinyagepr/duet/issues", None::<&str>);
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_fits_above_the_taskbar_and_is_centred() {
        // A phone preview (900 tall) on a 1366×768 laptop whose taskbar takes 40:
        // the work area is 1366×728, so the window and its resize corner sit above it.
        let place = fit(460.0, 900.0, (0.0, 0.0, 1366.0, 728.0));
        assert_eq!((place.width, place.height), (460.0, 655.2));
        assert!(place.y + place.height <= 728.0, "bottom edge above the taskbar");
        assert_eq!(place.x, 453.0);
        // Room to spare: as asked, centred.
        assert_eq!(fit(1280.0, 860.0, (0.0, 0.0, 2560.0, 1400.0)), Place { width: 1280.0, height: 860.0, x: 640.0, y: 270.0 });
        // A second monitor to the right: placed on it.
        assert_eq!(fit(400.0, 400.0, (1366.0, 0.0, 1920.0, 1040.0)).x, 1366.0 + 760.0);
        assert_eq!((fit(100.0, 100.0, (0.0, 0.0, 1366.0, 728.0)).width, fit(100.0, 100.0, (0.0, 0.0, 1366.0, 728.0)).height), (240.0, 320.0), "never smaller than usable");
    }

    #[test]
    fn only_project_windows_can_be_opened() {
        assert!(openable("studio-preview-5f0c2d4e-1111-4aaa-9bbb-123456789abc"));
        assert!(!openable("main"));
        assert!(!openable("w-2"));
        assert!(!openable("studio-preview-../../etc"));
        assert!(!openable(&format!("studio-preview-{}", "x".repeat(200))));
        assert!(openable("studio-panel-5f0c2d4e-1111-4aaa-9bbb-123456789abc"));
        assert!(!openable("studio-panel-../../etc"));
    }

}
