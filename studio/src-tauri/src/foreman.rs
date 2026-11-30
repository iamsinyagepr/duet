//! "Prompt at…" through foreman (desktop only): Upskale's terminal UI for
//! Claude Code agents (github.com/iamsinyagepr/foreman), when the person has
//! it installed. Otherwise Studio's own session takes the prompt (claude.rs).
//!
//! foreman reads requests from an inbox file in its data folder
//! (`inbox-<profile>.json`, polled every second, then deleted). Each Studio
//! project gets a profile of its own (`studio-<project id>`), so its prompts
//! reach the foreman window open on that project's session folder: the
//! folder `claude_prepare` writes and watches, so foreman's edits come back
//! into Studio as unsaved changes like any of Claude's. A request nobody
//! takes in a couple of seconds means no foreman has that profile open: one
//! is started in a terminal, and reads it as it starts.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, WebviewWindow};

use crate::access::editor_window;
use crate::claude::{plain_path, session_folder, STUDIO_MCP_FILE};

/// How long a running foreman may take to pick up a request (it polls every second).
const PICKUP: Duration = Duration::from_millis(2500);

/// foreman: on PATH, or where its own installer puts it (an app started from
/// the desktop doesn't always see the shell's PATH).
pub fn find_foreman() -> Option<PathBuf> {
    let names: &[&str] = if cfg!(target_os = "windows") { &["foreman.exe"] } else { &["foreman"] };
    let on_path = std::env::var_os("PATH").and_then(|path| {
        std::env::split_paths(&path).flat_map(|dir| names.iter().map(move |name| dir.join(name))).find(|candidate| candidate.is_file())
    });
    on_path.or_else(|| {
        let local = std::env::var_os("LOCALAPPDATA")?;
        let installed = PathBuf::from(local).join("Programs").join("foreman").join(names[0]);
        installed.is_file().then_some(installed)
    })
}

/// foreman's data folder, as it finds it: FOREMAN_HOME, UPSKALE_AGENTS_HOME,
/// else ~/.foreman.
pub fn foreman_home() -> Option<PathBuf> {
    for key in ["FOREMAN_HOME", "UPSKALE_AGENTS_HOME"] {
        if let Some(dir) = std::env::var_os(key).filter(|dir| !dir.is_empty()) {
            return Some(PathBuf::from(dir));
        }
    }
    let home = std::env::var_os(if cfg!(target_os = "windows") { "USERPROFILE" } else { "HOME" })?;
    Some(PathBuf::from(home).join(".foreman"))
}

/// A project's foreman profile: `studio-` and its id, as foreman names
/// profiles (lowercase letters, digits and single dashes).
pub fn profile_for(project_id: &str) -> String {
    let mut name = String::from("studio-");
    for c in project_id.chars().flat_map(char::to_lowercase) {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            name.push(c);
        } else if !name.ends_with('-') {
            name.push('-');
        }
    }
    name.trim_end_matches('-').to_string()
}

/// The inbox request for a prompt in a session folder: a tab named after the
/// project, with the session's tools and settings, straight to the edit (no
/// plan step: it's one place, already pointed at). The folder's CLAUDE.md
/// needs no passing: Claude Code loads it there by itself.
pub fn prompt_request(folder: &Path, title: &str, prompt: &str) -> serde_json::Value {
    serde_json::json!({
        "prompt": prompt,
        "dir": folder.display().to_string(),
        "name": title,
        "mcpConfig": folder.join(STUDIO_MCP_FILE).display().to_string(),
        "settings": folder.join(".claude").join("settings.json").display().to_string(),
        "build": true,
    })
}

/// Writes the request where foreman reads it, whole: to a temporary name,
/// then renamed into place, so foreman never reads half of it.
pub fn write_inbox(home: &Path, profile: &str, request: &serde_json::Value) -> Result<PathBuf, String> {
    std::fs::create_dir_all(home).map_err(|error| format!("Could not reach foreman's folder: {error}"))?;
    let inbox = home.join(format!("inbox-{profile}.json"));
    let partial = home.join(format!(".inbox-{profile}.json.part"));
    std::fs::write(&partial, request.to_string()).map_err(|error| error.to_string())?;
    std::fs::rename(&partial, &inbox).map_err(|error| error.to_string())?;
    Ok(inbox)
}

/// foreman in a terminal window of its own, on the project's profile and folder.
fn open_foreman(foreman: &Path, folder: &Path, profile: &str, title: &str) -> Result<(), String> {
    let spawned = if cfg!(target_os = "windows") {
        let wt = std::env::var_os("PATH").and_then(|path| std::env::split_paths(&path).map(|dir| dir.join("wt.exe")).find(|wt| wt.is_file()));
        match wt {
            Some(wt) => Command::new(wt)
                .args(["-d"])
                .arg(folder)
                .args(["--title", title])
                .arg(foreman)
                .args(["-profile", profile, "-dir"])
                .arg(folder)
                .spawn(),
            None => Command::new("cmd")
                .args(["/c", "start", title, "/D"])
                .arg(folder)
                .arg(foreman)
                .args(["-profile", profile, "-dir"])
                .arg(folder)
                .spawn(),
        }
    } else if cfg!(target_os = "macos") {
        let quoted = |text: &str| text.replace('\\', "\\\\").replace('"', "\\\"");
        let line = format!(
            "'{}' -profile {} -dir '{}'",
            foreman.display().to_string().replace('\'', "'\\''"),
            profile,
            folder.display().to_string().replace('\'', "'\\''")
        );
        let script = format!("tell application \"Terminal\"\n activate\n do script \"{}\"\nend tell", quoted(&line));
        Command::new("osascript").args(["-e", &script]).spawn()
    } else {
        Command::new("x-terminal-emulator").arg("-e").arg(foreman).args(["-profile", profile, "-dir"]).arg(folder).spawn()
    };
    spawned.map(|_| ()).map_err(|error| format!("Could not open a terminal for foreman: {error}"))
}

/// Where foreman is installed, or None: "Prompt at…" then goes to Studio's own session.
#[tauri::command]
pub fn foreman_status(window: WebviewWindow) -> Result<Option<String>, String> {
    editor_window(&window)?;
    Ok(find_foreman().map(|path| path.display().to_string()))
}

/// Sends a prompt to foreman on the project's (prepared) session folder: to
/// the foreman already open on it, or a new one in a terminal.
#[tauri::command]
pub fn foreman_send(app: AppHandle, window: WebviewWindow, project_id: String, title: String, prompt: String) -> Result<(), String> {
    editor_window(&window)?;
    let foreman = find_foreman().ok_or("foreman isn't installed.")?;
    if prompt.trim().is_empty() || prompt.len() > 32 * 1024 {
        return Err("A prompt must be some text, under 32 KB.".into());
    }
    let folder = session_folder(&app, &project_id)?;
    if !folder.join("CLAUDE.md").is_file() {
        return Err("The session's folder isn't ready.".into());
    }
    let folder = plain_path(&folder);
    let home = foreman_home().ok_or("Could not find foreman's folder.")?;
    let profile = profile_for(&project_id);
    let title: String = title.chars().filter(|c| !c.is_control() && *c != '"').take(60).collect();
    let inbox = write_inbox(&home, &profile, &prompt_request(&folder, &title, &prompt))?;
    // Still there after a running foreman would have taken it: none is open on
    // this project, so start one, which takes it as it starts.
    thread::spawn(move || {
        thread::sleep(PICKUP);
        if inbox.is_file() {
            let _ = open_foreman(&foreman, &folder, &profile, &format!("foreman - {title}"));
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_project_has_a_profile_of_its_own() {
        assert_eq!(profile_for("p1"), "studio-p1");
        assert_eq!(profile_for("Proj_42.x"), "studio-proj-42-x");
        assert_eq!(profile_for("a--b-"), "studio-a-b");
    }

    #[test]
    fn the_request_points_foreman_at_the_session() {
        let request = prompt_request(Path::new("/f/p1"), "Storefront", "make it bold");
        assert_eq!(request["prompt"], "make it bold");
        assert_eq!(request["name"], "Storefront");
        assert_eq!(request["build"], true);
        assert!(request["mcpConfig"].as_str().unwrap().ends_with("studio-mcp.json"));
        assert!(request["settings"].as_str().unwrap().ends_with("settings.json"));
        assert!(request.get("systemPromptFile").is_none(), "CLAUDE.md loads by itself there: not twice");
    }

    #[test]
    fn the_inbox_is_written_whole() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("foreman");
        let inbox = write_inbox(&home, "studio-p1", &serde_json::json!({ "prompt": "hi" })).unwrap();
        assert_eq!(inbox, home.join("inbox-studio-p1.json"));
        let read: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&inbox).unwrap()).unwrap();
        assert_eq!(read["prompt"], "hi");
        assert!(!home.join(".inbox-studio-p1.json.part").exists());
    }
}
