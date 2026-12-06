//! Duet Studio on the desktop: the same app the browser gets (studio/src),
//! in a window, with what a browser can't give it: project folders read and
//! written as they are, the person's own git, Claude Code and foreman,
//! Flutter runs and builds. The web side of each command is
//! `src/platform/desktop.ts`.

mod access;
mod bridge;
mod claude;
mod edition;
mod files;
mod folders;
mod foreman;
mod build;
mod flutter;
mod git;
mod menu;
mod secrets;
mod store;
mod updates;

use secrets::{KeyringVault, Secrets};
use store::Store;
use tauri::Manager;
use tauri_plugin_notification::NotificationExt;

/// An OS notification (a new order, a till left open: src/platform/watch.ts).
#[tauri::command]
fn notify(app: tauri::AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification().builder().title(title).body(body).show().map_err(|error| error.to_string())
}

pub fn run() {
    tauri::Builder::default()
        // First: Studio started again (`duet studio <dir>` while it's open)
        // hands its folder to this one instead of opening a second app.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| folders::launched_again(app, args)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .on_menu_event(|app, event| menu::handle(app, event.id().as_ref()))
        .on_window_event(|window, event| {
            // A closed editor takes its detached preview with it.
            if let tauri::WindowEvent::Destroyed = event {
                menu::closed(window.app_handle(), window.label());
            }
        })
        .setup(|app| {
            // The app's own updates, checked in the background (Velopack).
            updates::start(app.handle().clone());

            // Keychain entries are filed under the app's identifier, so a
            // build with another identifier (a test build) never sees the
            // real one's sign-in, as its webview storage doesn't either.
            let service = app.config().identifier.clone();
            app.manage(Secrets::new(KeyringVault::new(&service)));

            // The database lives in the app's data folder (also per
            // identifier). If it can't be opened the app still runs, on an
            // in-memory one.
            let store = app
                .path()
                .app_data_dir()
                .map_err(|error| error.to_string())
                .and_then(|dir| Store::open(&dir.join("console.db")))
                .unwrap_or_else(|error| {
                    eprintln!("console.db could not be opened ({error}); nothing will be kept between runs");
                    Store::in_memory()
                });
            app.manage(store);

            // The main window fits the screen it opens on (1440×900 where there's
            // room): one bigger than the screen opens maximized, and a maximized
            // window can't be dragged by its title bar.
            if let Some(main) = app.get_webview_window("main") {
                let place = menu::fit_to_screen(&main, 1440.0, 900.0);
                let _ = main.set_size(tauri::LogicalSize::new(place.width, place.height));
                let _ = main.set_position(tauri::LogicalPosition::new(place.x, place.y));
            }
            app.manage(menu::Opened::default());
            app.manage(folders::Granted::default());
            app.manage(folders::Launched::default());
            folders::launched_at_start(app.handle());
            app.manage(flutter::Runs::default());
            app.manage(flutter::Found::default());
            app.manage(claude::Sessions::default());
            app.manage(claude::Turns::default());
            app.manage(bridge::StudioBridge::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            secrets::secrets_load,
            secrets::secret_set,
            secrets::secret_remove,
            store::store_load,
            store::store_set,
            store::store_remove,
            store::studio_load,
            store::studio_save,
            store::studio_load_others,
            files::file_pick,
            files::file_save,
            menu::menu_run,
            menu::window_open,
            menu::window_close,
            notify,
            flutter::flutter_status,
            flutter::flutter_devices,
            flutter::flutter_run,
            build::storefront_build_local,
            flutter::flutter_write,
            flutter::flutter_input,
            flutter::flutter_stop,
            flutter::flutter_open_folder,
            claude::claude_status,
            claude::claude_setup,
            claude::claude_sign_in,
            claude::claude_prepare,
            claude::claude_open_terminal,
            claude::claude_send,
            claude::claude_cancel,
            claude::claude_close,
            bridge::studio_tool_result,
            foreman::foreman_status,
            foreman::foreman_send,
            folders::folder_pick,
            folders::folder_launched,
            folders::folder_read,
            folders::folder_write,
            git::git_available,
            git::git_status,
            git::git_diff,
            git::git_init,
            git::git_set_remote,
            git::git_commit,
            git::git_push,
            git::git_pull,
            updates::update_ready,
            updates::update_apply,
        ])
        .build(tauri::generate_context!())
        .expect("the Duet Studio window could not start")
        .run(|app, event| {
            // Quitting takes any Flutter app Studio started with it.
            if let tauri::RunEvent::Exit = event {
                flutter::stop_all(app);
                claude::stop_all(app);
            }
        });
}
