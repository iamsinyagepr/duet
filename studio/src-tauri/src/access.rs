//! Which windows may call what (REPORT.md S06).
//!
//! Studio's detached preview windows (`studio-preview-<project>`) only draw a
//! project from what the editor sends them. They aren't a place to hold or use
//! credentials, so the commands that read or write the keychain, the Studio
//! project store, files, or open other windows refuse them, and keychain
//! changes aren't broadcast to them. A compromised preview can't reach the
//! sign-in that way. (Window management, `menu_run` and `window_close`, stays
//! open to them: their shortcuts and close button use it.)

use tauri::{AppHandle, Emitter, EventTarget, Runtime, WebviewWindow};

const PREVIEW: &str = "studio-preview-";

/// Whether a window label is one of the app's editor windows (not a preview).
pub fn is_editor(label: &str) -> bool {
    !label.starts_with(PREVIEW)
}

/// Refuses a command called from a preview window.
pub fn editor_window<R: Runtime>(window: &WebviewWindow<R>) -> Result<(), String> {
    if is_editor(window.label()) {
        Ok(())
    } else {
        Err("Not from a preview window.".into())
    }
}

/// Emits an event to the editor windows only (never to previews).
pub fn emit_to_editors<R: Runtime, S: serde::Serialize + Clone>(app: &AppHandle<R>, event: &str, payload: S) {
    let _ = app.emit_filter(event, payload, |target| match target {
        EventTarget::WebviewWindow { label } | EventTarget::Window { label } | EventTarget::Webview { label } => is_editor(label),
        _ => false,
    });
}

#[cfg(test)]
mod tests {
    use super::is_editor;

    #[test]
    fn previews_are_not_editors() {
        assert!(is_editor("main"));
        assert!(is_editor("w-2"));
        assert!(is_editor("studio-panel-5f0c2d4e"));
        assert!(!is_editor("studio-preview-5f0c2d4e"));
    }
}
