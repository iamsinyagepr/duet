//! The desktop app's own updates (Velopack). The installed app checks the
//! public releases repo a little after it starts and every few hours after,
//! downloads a newer version quietly, and tells the window, which offers
//! "Restart to update" in its title bar; the update is applied on that
//! restart. Releases are published by .github/workflows/desktop-release.yml.
//!
//! A build that wasn't installed by Velopack's Setup.exe (`tauri dev`, a
//! plain `cargo run`) has nothing to update: Velopack says it isn't
//! installed, and this never checks.

use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use velopack::{sources::GithubSource, UpdateCheck, UpdateInfo, UpdateManager};

/// Where releases are published: a public repo holding only the installers
/// and update packages, no source, one per app (edition.rs).
use crate::edition::RELEASES;

/// How long after starting the first check waits (the app opens first), and
/// how often it checks after.
const FIRST_CHECK: Duration = Duration::from_secs(30);
const EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// What the window hears when an update has downloaded: its version.
const READY_EVENT: &str = "desktop-update-ready";

/// A downloaded update, waiting for a restart.
#[derive(Default)]
pub struct Updates {
    ready: Mutex<Option<UpdateInfo>>,
}

fn manager() -> Option<UpdateManager> {
    // Unauthenticated: the repo is public, and 60 requests an hour per
    // address is far more than a check every few hours needs.
    UpdateManager::new(GithubSource::new(RELEASES, None, false), None, None).ok()
}

/// Starts checking in the background (lib.rs's setup).
pub fn start(app: AppHandle) {
    app.manage(Updates::default());
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_CHECK);
        loop {
            // Not installed by Velopack: nothing to check, ever.
            let Some(updates) = manager() else { return };
            check(&app, &updates);
            std::thread::sleep(EVERY);
        }
    });
}

fn check(app: &AppHandle, updates: &UpdateManager) {
    let state = app.state::<Updates>();
    if state.ready.lock().map(|ready| ready.is_some()).unwrap_or(true) {
        return; // One already waiting for the restart.
    }
    let info = match updates.check_for_updates() {
        Ok(UpdateCheck::UpdateAvailable(info)) => *info,
        // Up to date, nothing published yet, or offline: try again later.
        _ => return,
    };
    if updates.download_updates(&info, None).is_err() {
        return;
    }
    let version = info.TargetFullRelease.Version.clone();
    if let Ok(mut ready) = state.ready.lock() {
        *ready = Some(info);
    }
    let _ = app.emit(READY_EVENT, version);
}

/// The version downloaded and waiting for a restart, if any (a window
/// opened after the event asks).
#[tauri::command]
pub fn update_ready(state: tauri::State<'_, Updates>) -> Option<String> {
    state
        .ready
        .lock()
        .ok()
        .and_then(|ready| ready.as_ref().map(|info| info.TargetFullRelease.Version.clone()))
}

/// Restarts into the downloaded update: the app exits, Velopack applies it,
/// and the new version opens.
#[tauri::command]
pub fn update_apply(state: tauri::State<'_, Updates>) -> Result<(), String> {
    let ready = state.ready.lock().map_err(|error| error.to_string())?;
    let info = ready.as_ref().ok_or("No update is waiting.")?;
    let updates = manager().ok_or("This copy wasn't installed by the installer, so it can't update itself.")?;
    updates.apply_updates_and_restart(info).map_err(|error| error.to_string())
}
