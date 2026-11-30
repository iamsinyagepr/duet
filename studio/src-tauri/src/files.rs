//! Files through native open and save dialogs: an image to upload, a Studio
//! project to import or export. The dialog and the reading and writing happen
//! here, so the webview gets no file-system permission at all: it can only
//! receive the one file the person picked, or hand over bytes for the place
//! they chose. The web side is `pickFile` / `saveFile` in
//! `src/platform/desktop.ts`.

use std::path::{Path, PathBuf};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

/// Uploads are images and project files; nothing bigger is useful here.
const MAX_FILE: u64 = 25 * 1024 * 1024;

#[derive(Serialize)]
pub struct PickedFile {
    name: String,
    mime: String,
    /// The file's bytes, base64.
    data: String,
}

/// An `accept` list (`image/png`, `.upskale.json`, `application/json`) as the
/// dialog's file extensions.
pub fn extensions_for(accept: &[String]) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    for item in accept {
        let item = item.trim().to_ascii_lowercase();
        let extensions: Vec<&str> = match item.as_str() {
            "image/png" => vec!["png"],
            "image/jpeg" | "image/jpg" => vec!["jpg", "jpeg"],
            "image/webp" => vec!["webp"],
            "image/gif" => vec!["gif"],
            "application/json" => vec!["json"],
            "application/pdf" => vec!["pdf"],
            // ".upskale.json": a dialog filter is one extension, the last.
            other if other.starts_with('.') => other.rsplit('.').next().into_iter().collect(),
            _ => vec![],
        };
        for extension in extensions {
            if !extension.is_empty() && !found.iter().any(|known| known == extension) {
                found.push(extension.to_string());
            }
        }
    }
    found
}

pub fn mime_for(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("json") => "application/json",
        Some("pdf") => "application/pdf",
        _ => "application/octet-stream",
    }
}

pub fn read_picked(path: &Path) -> Result<PickedFile, String> {
    let size = std::fs::metadata(path).map_err(|error| error.to_string())?.len();
    if size > MAX_FILE {
        return Err("That file is over 25 MB.".into());
    }
    let bytes = std::fs::read(path).map_err(|error| error.to_string())?;
    Ok(PickedFile {
        name: path.file_name().and_then(|n| n.to_str()).unwrap_or("file").to_string(),
        mime: mime_for(path).to_string(),
        data: STANDARD.encode(bytes),
    })
}

/// Ask for one file, and read it. `None` when the person cancels.
#[tauri::command]
pub async fn file_pick(app: AppHandle, window: tauri::WebviewWindow, accept: Vec<String>) -> Result<Option<PickedFile>, String> {
    crate::access::editor_window(&window)?;
    let extensions = extensions_for(&accept);
    let mut dialog = app.dialog().file();
    if !extensions.is_empty() {
        let refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        dialog = dialog.add_filter("Supported files", &refs);
    }
    let Some(chosen) = dialog.blocking_pick_file() else { return Ok(None) };
    let path: PathBuf = chosen.into_path().map_err(|error| error.to_string())?;
    read_picked(&path).map(Some)
}

/// Ask where to save `name`, and write it there. `false` when the person cancels.
#[tauri::command]
pub async fn file_save(app: AppHandle, window: tauri::WebviewWindow, name: String, data: String) -> Result<bool, String> {
    crate::access::editor_window(&window)?;
    let bytes = STANDARD.decode(data.as_bytes()).map_err(|_| "the file's data wasn't readable".to_string())?;
    let mut dialog = app.dialog().file().set_file_name(&name);
    if let Some(extension) = Path::new(&name).extension().and_then(|e| e.to_str()) {
        dialog = dialog.add_filter(extension.to_ascii_uppercase(), &[extension]);
    }
    let Some(chosen) = dialog.blocking_save_file() else { return Ok(false) };
    let path = chosen.into_path().map_err(|error| error.to_string())?;
    std::fs::write(&path, bytes).map_err(|error| error.to_string())?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn strings(items: &[&str]) -> Vec<String> {
        items.iter().map(|item| item.to_string()).collect()
    }

    #[test]
    fn accept_lists_become_dialog_extensions() {
        assert_eq!(extensions_for(&strings(&["image/png", "image/jpeg", "image/webp"])), ["png", "jpg", "jpeg", "webp"]);
        assert_eq!(extensions_for(&strings(&[".upskale.json", "application/json"])), ["json"]);
        assert!(extensions_for(&strings(&["text/x-unknown"])).is_empty(), "no filter: any file");
    }

    #[test]
    fn a_picked_file_comes_back_named_typed_and_encoded() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Logo.PNG");
        std::fs::write(&path, [0x89, b'P', b'N', b'G']).unwrap();
        let picked = read_picked(&path).unwrap();
        assert_eq!(picked.name, "Logo.PNG");
        assert_eq!(picked.mime, "image/png");
        assert_eq!(STANDARD.decode(picked.data).unwrap(), [0x89, b'P', b'N', b'G']);
    }

    #[test]
    fn an_oversized_file_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("big.bin");
        let file = std::fs::File::create(&path).unwrap();
        file.set_len(MAX_FILE + 1).unwrap();
        assert!(read_picked(&path).is_err());
    }
}
