//! Project folders (desktop): Duet projects on disk, as the duet CLI keeps
//! them. The web side is `folders` in `src/platform/desktop.ts`, and what a
//! project's files are is `src/lib/studio/projectFolder.ts`.
//!
//! The page never gets the file system. It can read and write only inside
//! folders the person chose in the native dialog (remembered in the app's
//! data folder, as a browser remembers a granted folder), and only a
//! project's own files there: duet.json, the .duet sources and messages.
//! Nothing else in the folder is read, written or removed.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::access::editor_window;
use crate::flutter::safe_relative;

/// The most a project's file may be: a source is capped at 64 KB in Studio;
/// messages and settings are small.
const MAX_FILE: u64 = 4 * 1024 * 1024;
/// The most files a project's folder gives Studio.
const MAX_FILES: usize = 600;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct FolderFile {
    pub path: String,
    pub content: String,
}

/// The folders the person chose, which Studio may use: loaded once, kept in
/// `<app data>/folders.json`.
#[derive(Default)]
pub struct Granted(Mutex<Option<BTreeSet<PathBuf>>>);

fn granted_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|error| error.to_string())?.join("folders.json"))
}

impl Granted {
    fn with<T>(&self, app: &AppHandle, work: impl FnOnce(&mut BTreeSet<PathBuf>) -> T) -> Result<T, String> {
        let mut held = self.0.lock().map_err(|_| "Folders are unavailable.")?;
        if held.is_none() {
            let saved = std::fs::read_to_string(granted_file(app)?).ok();
            *held = Some(saved.and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default());
        }
        Ok(work(held.as_mut().expect("loaded above")))
    }

    fn remember(&self, app: &AppHandle, folder: PathBuf) -> Result<(), String> {
        let all = self.with(app, |set| {
            set.insert(folder);
            set.clone()
        })?;
        let file = granted_file(app)?;
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir).map_err(|error| error.to_string())?;
        }
        std::fs::write(file, serde_json::to_string(&all).map_err(|error| error.to_string())?).map_err(|error| error.to_string())
    }

    /// The folder, if the person chose it (or one it's inside): else why not.
    pub fn check(&self, app: &AppHandle, path: &str) -> Result<PathBuf, String> {
        let folder = PathBuf::from(path);
        if !folder.is_absolute() {
            return Err("Not a folder on this computer.".into());
        }
        let allowed = self.with(app, |set| set.iter().any(|chosen| folder.starts_with(chosen)))?;
        if !allowed {
            return Err("Studio may only use folders you chose: open this one again.".into());
        }
        Ok(folder)
    }
}

/// Whether a file in a project folder is one Studio reads: projectFolder.ts's isFolderProjectFile.
pub fn is_project_file(path: &str) -> bool {
    let source = |name: &str| name.ends_with(".duet") || name.ends_with(".flx");
    let plain = |name: &str| !name.is_empty() && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    match path.split('/').collect::<Vec<_>>().as_slice() {
        [name] => {
            *name == "duet.json"
                || *name == "flux.json"
                || ["main", "shell", "lib"].iter().any(|base| *name == format!("{base}.duet") || *name == format!("{base}.flx"))
        }
        [dir, name] if *dir == "pages" || *dir == "components" => source(name) && plain(name.rsplit_once('.').map_or("", |(stem, _)| stem)),
        [dir, name] if *dir == "messages" => name.ends_with(".json") && plain(name.trim_end_matches(".json")),
        _ => false,
    }
}

/// Only Studio's own sources may be removed: never settings, never anything else.
fn removable(path: &str) -> bool {
    is_project_file(path) && path != "duet.json" && path != "flux.json" && !path.ends_with(".flx")
}

/// A project folder's files: the ones Studio reads, nothing else.
pub fn read_project(root: &Path) -> Result<Vec<FolderFile>, String> {
    let mut out = Vec::new();
    let mut take = |relative: String, path: &Path| -> Result<(), String> {
        if !is_project_file(&relative) || out.len() >= MAX_FILES {
            return Ok(());
        }
        let meta = std::fs::metadata(path).map_err(|error| error.to_string())?;
        if !meta.is_file() || meta.len() > MAX_FILE {
            return Ok(());
        }
        let content = std::fs::read_to_string(path).map_err(|error| format!("{relative}: {error}"))?;
        out.push(FolderFile { path: relative, content });
        Ok(())
    };
    let entries = std::fs::read_dir(root).map_err(|error| format!("Could not read the folder: {error}"))?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let path = entry.path();
        if path.is_dir() {
            if ["pages", "components", "messages"].contains(&name.as_str()) {
                for inner in std::fs::read_dir(&path).map_err(|error| error.to_string())?.flatten() {
                    let inner_name = inner.file_name().to_string_lossy().to_string();
                    take(format!("{name}/{inner_name}"), &inner.path())?;
                }
            }
        } else {
            take(name, &path)?;
        }
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

/// Writes and removes a project's own files in its folder.
pub fn write_project(root: &Path, files: &[FolderFile], remove: &[String]) -> Result<(), String> {
    for file in files {
        if !is_project_file(&file.path) {
            return Err(format!("Refusing to write {:?}: not one of a project's files.", file.path));
        }
        if file.content.len() as u64 > MAX_FILE {
            return Err(format!("{} is too large to save.", file.path));
        }
    }
    for path in remove {
        if !removable(path) {
            return Err(format!("Refusing to remove {path:?}: Studio only removes its own sources."));
        }
    }
    for file in files {
        let relative = safe_relative(&file.path).ok_or_else(|| format!("Refusing to write {:?}: not a path inside the folder.", file.path))?;
        let target = root.join(relative);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        std::fs::write(&target, &file.content).map_err(|error| format!("Could not save {}: {error}", file.path))?;
    }
    for path in remove {
        if let Some(relative) = safe_relative(path) {
            match std::fs::remove_file(root.join(relative)) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(format!("Could not remove {path}: {error}")),
            }
        }
    }
    Ok(())
}

/// Asks the person for a project folder; Studio may use it from then on.
#[tauri::command]
pub async fn folder_pick(app: AppHandle, window: WebviewWindow, granted: State<'_, Granted>) -> Result<Option<String>, String> {
    editor_window(&window)?;
    let Some(chosen) = app.dialog().file().set_title("Choose a Duet project folder").blocking_pick_folder() else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|error| error.to_string())?;
    granted.remember(&app, path.clone())?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
pub fn folder_read(app: AppHandle, window: WebviewWindow, granted: State<'_, Granted>, path: String) -> Result<Vec<FolderFile>, String> {
    editor_window(&window)?;
    read_project(&granted.check(&app, &path)?)
}

#[tauri::command]
pub fn folder_write(
    app: AppHandle,
    window: WebviewWindow,
    granted: State<'_, Granted>,
    path: String,
    files: Vec<FolderFile>,
    remove: Vec<String>,
) -> Result<(), String> {
    editor_window(&window)?;
    write_project(&granted.check(&app, &path)?, &files, &remove)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_projects_own_files() {
        for good in ["duet.json", "flux.json", "main.duet", "shell.duet", "lib.duet", "pages/home.duet", "pages/about.flx", "components/Header.duet", "messages/en.json"] {
            assert!(is_project_file(good), "{good}");
        }
        for bad in ["package.json", "custom/Map.tsx", "pages/a/b.duet", "pages/.duet", "public/logo.png", "../duet.json", "pages/x.txt", ".git/config", "messages/en.yaml"] {
            assert!(!is_project_file(bad), "{bad}");
        }
        assert!(removable("pages/home.duet") && !removable("duet.json") && !removable("pages/home.flx"));
    }

    #[test]
    fn a_project_is_read_and_written_and_nothing_else_is_touched() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("pages")).unwrap();
        std::fs::create_dir_all(root.join("custom")).unwrap();
        std::fs::write(root.join("duet.json"), "{}").unwrap();
        std::fs::write(root.join("pages/home.duet"), "Page()").unwrap();
        std::fs::write(root.join("custom/Map.tsx"), "keep me").unwrap();
        std::fs::write(root.join("README.md"), "keep me").unwrap();

        let read = read_project(root).unwrap();
        assert_eq!(read.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), vec!["duet.json", "pages/home.duet"]);

        let file = |path: &str, content: &str| FolderFile { path: path.into(), content: content.into() };
        write_project(root, &[file("pages/about.duet", "Page(name: \"About\")")], &["pages/home.duet".into()]).unwrap();
        assert!(!root.join("pages/home.duet").exists());
        assert_eq!(std::fs::read_to_string(root.join("pages/about.duet")).unwrap(), "Page(name: \"About\")");
        assert_eq!(std::fs::read_to_string(root.join("custom/Map.tsx")).unwrap(), "keep me");

        assert!(write_project(root, &[file("README.md", "x")], &[]).is_err());
        assert!(write_project(root, &[file("../escape.duet", "x")], &[]).is_err());
        assert!(write_project(root, &[], &["duet.json".into()]).is_err());
        assert!(write_project(root, &[], &["custom/Map.tsx".into()]).is_err());
        assert_eq!(std::fs::read_to_string(root.join("README.md")).unwrap(), "keep me");
    }
}
