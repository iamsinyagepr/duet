//! Studio's "Edit with Claude" (desktop only): one project at a time, edited
//! by the person's own Claude Code in a folder of its own.
//!
//! `claude_open` writes the project's sources (src/lib/studio/claudeWorkspace.ts
//! decides the layout), its CLAUDE.md and Claude Code's settings into
//! `<app data>/claude/<project id>`, starts `claude` there in a terminal, and
//! watches the folder: every saved change goes back to the editor windows as
//! `claude-files`, where it becomes an unsaved edit. The settings keep Claude
//! to edits in that folder, and run the bundled checker
//! (resources/upskale-studio.mjs) after each one. Studio's detached preview
//! windows can't call any of this.

use std::collections::{BTreeMap, HashMap};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use tauri::path::BaseDirectory;
use tauri::{AppHandle, Manager, State, WebviewWindow};

use crate::access::{editor_window, emit_to_editors};
use crate::flutter::{safe_relative, valid_project_id};

/// What Studio will take from the folder: a project is at most a few dozen
/// sources of 64 KB (appFiles.ts); this is comfortably past that.
// A Dart project's files (dartMode.ts allows 400), and Studio's own besides.
const MAX_FILES: usize = 420;
const MAX_BYTES: usize = 4 * 1024 * 1024;
/// Where claudeSettings() puts the checker's command, filled in here.
const CHECK_PLACEHOLDER: &str = "__UPSKALE_CHECK__";
const POLL: Duration = Duration::from_millis(600);

#[derive(Deserialize)]
pub struct SessionFile {
    path: String,
    content: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct FolderFile {
    path: String,
    content: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Changed {
    project_id: String,
    files: Vec<FolderFile>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeStatus {
    claude: Option<String>,
    node: Option<String>,
    /// None when it can't be told from here (a Mac's Keychain).
    signed_in: Option<bool>,
}

/// Whether a setup step is running: one at a time.
static SETTING_UP: AtomicBool = AtomicBool::new(false);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct SetupLine {
    step: String,
    line: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct SetupEnd {
    step: String,
    code: Option<i32>,
}

/// The open sessions' watchers, by project: setting the flag stops one.
#[derive(Default)]
pub struct Sessions(Mutex<HashMap<String, Arc<AtomicBool>>>);

fn find_on_path(path: Option<OsString>, names: &[&str]) -> Option<PathBuf> {
    std::env::split_paths(&path?)
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .find(|candidate| candidate.is_file())
}

/// Claude Code: on PATH, or where its own installer and npm put it, since an
/// app started from the desktop doesn't always see the shell's PATH.
pub(crate) fn find_claude() -> Option<PathBuf> {
    let names: &[&str] = if cfg!(target_os = "windows") { &["claude.exe", "claude.cmd"] } else { &["claude"] };
    find_on_path(std::env::var_os("PATH"), names).or_else(|| {
        let home = std::env::var_os(if cfg!(target_os = "windows") { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
        let mut places: Vec<PathBuf> = Vec::new();
        if let Some(home) = &home {
            places.push(home.join(".local").join("bin"));
            places.push(home.join(".claude").join("local"));
        }
        if let Some(npm) = std::env::var_os("APPDATA") {
            places.push(PathBuf::from(npm).join("npm"));
        }
        places.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
        find_on_path(std::env::join_paths(places).ok(), names)
    })
}

/// Node: on PATH, or where its installers put it (a Node installed while the
/// app is running isn't on the PATH the app started with).
pub(crate) fn find_node() -> Option<PathBuf> {
    let names: &[&str] = if cfg!(target_os = "windows") { &["node.exe"] } else { &["node"] };
    find_on_path(std::env::var_os("PATH"), names).or_else(|| {
        let mut places: Vec<PathBuf> = ["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from).to_vec();
        if let Some(programs) = std::env::var_os("ProgramFiles") {
            places.push(PathBuf::from(programs).join("nodejs"));
        }
        find_on_path(std::env::join_paths(places).ok(), names)
    })
}

/// Whether Claude Code has an account to work with: its stored sign-in
/// (Windows, Linux), or an API key. On a Mac the sign-in is in the Keychain,
/// which isn't read here: unknown.
fn signed_in() -> Option<bool> {
    if std::env::var_os("ANTHROPIC_API_KEY").is_some_and(|key| !key.is_empty()) {
        return Some(true);
    }
    if cfg!(target_os = "macos") {
        return None;
    }
    let home = std::env::var_os(if cfg!(target_os = "windows") { "USERPROFILE" } else { "HOME" })?;
    Some(PathBuf::from(home).join(".claude").join(".credentials.json").is_file())
}

/// The official installers, run on the person's say-so from Studio. Claude
/// Code's are Anthropic's own one-liners (claude.ai/install.*); Node comes
/// from the system's package manager.
pub fn installer(step: &str) -> Result<Command, String> {
    match step {
        "claude" if cfg!(target_os = "windows") => {
            let mut command = Command::new("powershell.exe");
            command.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "irm https://claude.ai/install.ps1 | iex"]);
            Ok(command)
        }
        "claude" => {
            let mut command = Command::new("/bin/bash");
            command.args(["-c", "curl -fsSL https://claude.ai/install.sh | bash"]);
            Ok(command)
        }
        "node" if cfg!(target_os = "windows") => {
            let winget = find_on_path(std::env::var_os("PATH"), &["winget.exe"])
                .ok_or("Windows' package manager (winget) isn't available here: install Node.js from nodejs.org.")?;
            let mut command = Command::new(winget);
            command.args([
                "install", "-e", "--id", "OpenJS.NodeJS.LTS", "--silent",
                "--accept-package-agreements", "--accept-source-agreements",
            ]);
            Ok(command)
        }
        "node" if cfg!(target_os = "macos") => {
            let brew = find_on_path(std::env::join_paths(["/opt/homebrew/bin", "/usr/local/bin"]).ok(), &["brew"])
                .ok_or("Homebrew isn't installed: install Node.js from nodejs.org.")?;
            let mut command = Command::new(brew);
            command.args(["install", "node"]);
            Ok(command)
        }
        "node" => Err("Install Node.js with your system's package manager, or from nodejs.org.".into()),
        _ => Err("Not a setup step.".into()),
    }
}

/// A file the folder holds for Studio: a source or a JSON file, a Flutter
/// component's Dart (dart/<id>.dart), or a Dart project's file (under lib/,
/// assets/ or test/, or its pubspec); not the session's own CLAUDE.md or
/// .claude settings, nor what Flutter makes (build/, .dart_tool/).
pub fn is_project_file(relative: &str) -> bool {
    !relative.starts_with('.')
        && !relative.contains("/.")
        // .duet, and .flx and .cdsl (Duet's former names), so a fresh session
        // clears an older session's sources.
        && (relative.ends_with(".duet")
            || relative.ends_with(".flx")
            || relative.ends_with(".cdsl")
            || relative.ends_with(".json")
            || (relative.starts_with("dart/") && relative.ends_with(".dart") && !relative["dart/".len()..].contains('/'))
            || relative == "pubspec.yaml"
            || relative == "analysis_options.yaml"
            || ["lib/", "assets/", "test/"].iter().any(|root| relative.starts_with(root)))
}

/// The project's files in the folder, read fresh.
pub fn read_folder(root: &Path) -> Vec<FolderFile> {
    let mut found = BTreeMap::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(relative) = path.strip_prefix(root) else { continue };
            let relative = relative.to_string_lossy().replace('\\', "/");
            if relative.starts_with('.') {
                continue;
            }
            if path.is_dir() {
                stack.push(path);
            } else if is_project_file(&relative) && found.len() < MAX_FILES {
                if let Ok(content) = std::fs::read_to_string(&path) {
                    found.insert(relative, content);
                }
            }
        }
    }
    found.into_iter().map(|(path, content)| FolderFile { path, content }).collect()
}

/// When each project file last changed: a cheap way to notice a save.
fn stamps(root: &Path) -> BTreeMap<String, (u64, Option<SystemTime>)> {
    let mut out = BTreeMap::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(relative) = path.strip_prefix(root) else { continue };
            let relative = relative.to_string_lossy().replace('\\', "/");
            if relative.starts_with('.') {
                continue;
            }
            if path.is_dir() {
                stack.push(path);
            } else if is_project_file(&relative) {
                let meta = entry.metadata().ok();
                out.insert(relative, (meta.as_ref().map_or(0, |m| m.len()), meta.and_then(|m| m.modified().ok())));
            }
        }
    }
    out
}

/// Writes a session's folder from scratch: the project's files, CLAUDE.md, and
/// Claude Code's settings with the checker's command filled in.
pub fn write_session(folder: &Path, files: &[SessionFile], context: &str, reference: &[SessionFile], settings: &str, check: &str) -> Result<(), String> {
    if files.is_empty() || files.len() > MAX_FILES {
        return Err("The project is empty or has too many files to open.".into());
    }
    if files.iter().map(|file| file.content.len()).sum::<usize>() > MAX_BYTES {
        return Err("The project is too large to open with Claude.".into());
    }
    let mut paths = Vec::with_capacity(files.len());
    for file in files {
        if !is_project_file(&file.path) {
            return Err(format!("Refusing to write {:?}: not a project file.", file.path));
        }
        paths.push(safe_relative(&file.path).ok_or_else(|| format!("Refusing to write {:?}: not a path inside the project.", file.path))?);
    }
    if reference.len() > MAX_FILES || reference.iter().any(|page| !is_reference_page(&page.path)) {
        return Err("Refusing to write the reference: each page is docs/<name>.md.".into());
    }
    let mut settings: serde_json::Value = serde_json::from_str(settings).map_err(|error| format!("The session settings aren't JSON: {error}"))?;
    fill_placeholder(&mut settings, check);

    if folder.exists() {
        std::fs::remove_dir_all(folder).map_err(|error| format!("Could not clear the last session's folder: {error}"))?;
    }
    std::fs::create_dir_all(folder.join(".claude")).map_err(|error| error.to_string())?;
    for (file, relative) in files.iter().zip(paths) {
        let target = folder.join(relative);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        std::fs::write(&target, &file.content).map_err(|error| format!("Could not write {}: {error}", file.path))?;
    }
    std::fs::write(folder.join("CLAUDE.md"), context).map_err(|error| error.to_string())?;
    // The DSL's full reference, a page per topic: Claude reads the page it
    // needs, so it isn't sent with every message as CLAUDE.md is. Not project
    // files (.md), so never read back into Studio.
    if !reference.is_empty() {
        std::fs::create_dir_all(folder.join(REFERENCE_DIR)).map_err(|error| error.to_string())?;
        for page in reference {
            std::fs::write(folder.join(&page.path), &page.content).map_err(|error| error.to_string())?;
        }
    }
    let pretty = serde_json::to_string_pretty(&settings).map_err(|error| error.to_string())?;
    std::fs::write(folder.join(".claude").join("settings.json"), pretty + "\n").map_err(|error| error.to_string())?;
    Ok(())
}

/// Where write_session puts the reference's pages.
pub const REFERENCE_DIR: &str = "docs";

/// A reference page's path: docs/<name>.md, the name lowercase letters,
/// digits and dashes. Nothing deeper, nothing else.
pub fn is_reference_page(path: &str) -> bool {
    path.strip_prefix("docs/")
        .and_then(|name| name.strip_suffix(".md"))
        .is_some_and(|name| !name.is_empty() && name.len() <= 40 && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'))
}

fn fill_placeholder(value: &mut serde_json::Value, check: &str) {
    match value {
        serde_json::Value::String(text) if text == CHECK_PLACEHOLDER => *text = check.to_string(),
        serde_json::Value::Array(items) => items.iter_mut().for_each(|item| fill_placeholder(item, check)),
        serde_json::Value::Object(map) => map.values_mut().for_each(|item| fill_placeholder(item, check)),
        _ => {}
    }
}

/// A path as Node can open it. Tauri resolves resources on Windows to
/// extended-length paths (`\\?\C:\...`), which Node can't load a script from:
/// it crashes before running a line. The plain form names the same file.
pub fn plain_path(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    match text.strip_prefix(r"\\?\") {
        Some(rest) => PathBuf::from(rest),
        None => path.to_path_buf(),
    }
}

/// The hook's command line: the bundled checker, run by the person's Node.
pub fn check_command(node: &Path, cli: &Path) -> String {
    format!("\"{}\" \"{}\" check --hook", node.display(), cli.display())
}

pub(crate) fn session_folder(app: &AppHandle, project_id: &str) -> Result<PathBuf, String> {
    if !valid_project_id(project_id) {
        return Err("Not a project id.".into());
    }
    let dir = app.path().app_data_dir().map_err(|error| error.to_string())?;
    Ok(dir.join("claude").join(project_id))
}

/// Claude Code in a terminal of its own, in the session's folder.
fn open_terminal(folder: &Path, title: &str, claude: &Path) -> Result<(), String> {
    let spawned = if cfg!(target_os = "windows") {
        let wt = find_on_path(std::env::var_os("PATH"), &["wt.exe"]);
        match wt {
            Some(wt) => Command::new(wt).args(["-d"]).arg(folder).args(["--title", title, "cmd", "/k"]).arg(claude).spawn(),
            None => Command::new("cmd").args(["/c", "start", title, "/D"]).arg(folder).args(["cmd", "/k"]).arg(claude).spawn(),
        }
    } else if cfg!(target_os = "macos") {
        let quoted = |path: &Path| path.display().to_string().replace('"', "\\\"");
        let script = format!(
            "tell application \"Terminal\"\n activate\n do script \"cd \" & quoted form of \"{}\" & \" && \" & quoted form of \"{}\"\nend tell",
            quoted(folder),
            quoted(claude)
        );
        Command::new("osascript").args(["-e", &script]).spawn()
    } else {
        Command::new("x-terminal-emulator").arg("-e").arg(claude).current_dir(folder).spawn()
    };
    spawned.map(|_| ()).map_err(|error| format!("Could not open a terminal for Claude: {error}"))
}

fn watch(app: AppHandle, project_id: String, folder: PathBuf, stop: Arc<AtomicBool>) {
    thread::spawn(move || {
        let mut last = stamps(&folder);
        while !stop.load(Ordering::Relaxed) {
            thread::sleep(POLL);
            let now = stamps(&folder);
            if now == last {
                continue;
            }
            // Wait for the save to settle: an editor can write a file in parts.
            thread::sleep(POLL);
            let settled = stamps(&folder);
            if settled != now || stop.load(Ordering::Relaxed) {
                last = now;
                continue;
            }
            last = settled;
            emit_to_editors(&app, "claude-files", Changed { project_id: project_id.clone(), files: read_folder(&folder) });
        }
    });
}

/// Whether this computer has what a session needs: Claude Code and Node.
#[tauri::command]
pub fn claude_status() -> ClaudeStatus {
    ClaudeStatus {
        claude: find_claude().map(|path| path.display().to_string()),
        node: find_node().map(|path| path.display().to_string()),
        signed_in: signed_in(),
    }
}

/// Installs what Claude mode needs ("claude" or "node"), in the background:
/// its output arrives as `claude-setup-log`, then `claude-setup-end`.
#[tauri::command]
pub fn claude_setup(app: AppHandle, window: WebviewWindow, step: String) -> Result<(), String> {
    editor_window(&window)?;
    let mut command = installer(&step)?;
    if SETTING_UP.swap(true, Ordering::SeqCst) {
        return Err("Something is already being installed.".into());
    }
    command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // no console window: its output comes here
    }
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            SETTING_UP.store(false, Ordering::SeqCst);
            return Err(format!("Could not start the installer: {error}"));
        }
    };
    let pump = |source: Box<dyn std::io::Read + Send>, app: AppHandle, step: String| {
        thread::spawn(move || {
            for line in BufReader::new(source).lines().map_while(Result::ok) {
                let line = crate::flutter::strip_ansi(&line);
                if !line.trim().is_empty() {
                    emit_to_editors(&app, "claude-setup-log", SetupLine { step: step.clone(), line });
                }
            }
        })
    };
    let readers: Vec<_> = [
        child.stdout.take().map(|out| Box::new(out) as Box<dyn std::io::Read + Send>),
        child.stderr.take().map(|err| Box::new(err) as Box<dyn std::io::Read + Send>),
    ]
    .into_iter()
    .flatten()
    .map(|source| pump(source, app.clone(), step.clone()))
    .collect();
    thread::spawn(move || {
        for reader in readers {
            let _ = reader.join();
        }
        let code = child.wait().ok().and_then(|status| status.code());
        SETTING_UP.store(false, Ordering::SeqCst);
        emit_to_editors(&app, "claude-setup-end", SetupEnd { step, code });
    });
    Ok(())
}

/// Opens Claude Code once in a terminal, where it walks the person through
/// signing in to their own Anthropic account in the browser.
#[tauri::command]
pub fn claude_sign_in(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    editor_window(&window)?;
    let claude = find_claude().ok_or("Install Claude Code first.")?;
    let folder = app.path().app_data_dir().map_err(|error| error.to_string())?.join("claude").join("sign-in");
    std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    open_terminal(&folder, "Sign in to Claude", &claude)
}

/// Writes (or rewrites) a project's session folder from the editor's current
/// draft, and makes sure it's being watched. Called before every message, so
/// Claude always starts from what Studio has, edits made there included.
#[allow(clippy::too_many_arguments)] // a command takes its inputs as arguments
#[tauri::command]
pub fn claude_prepare(
    app: AppHandle,
    window: WebviewWindow,
    sessions: State<'_, Sessions>,
    turns: State<'_, Turns>,
    bridge: State<'_, crate::bridge::StudioBridge>,
    project_id: String,
    files: Vec<SessionFile>,
    context: String,
    reference: Vec<SessionFile>,
    settings: String,
) -> Result<String, String> {
    editor_window(&window)?;
    find_claude().ok_or("Claude Code isn't installed: install it from claude.com/claude-code and sign in, then try again.")?;
    let node = find_node().ok_or("Node.js isn't installed: Studio's checker needs it. Install it from nodejs.org, then try again.")?;
    let cli = app
        .path()
        .resolve("resources/upskale-studio.mjs", BaseDirectory::Resource)
        .map_err(|error| error.to_string())?;
    if !cli.is_file() {
        return Err("Studio's checker is missing from this install.".into());
    }
    if turns.0.lock().map_err(|_| "Sessions are unavailable.")?.contains_key(&project_id) {
        return Err("Claude is still working on the last message.".into());
    }
    let folder = session_folder(&app, &project_id)?;
    write_session(&folder, &files, &context, &reference, &settings, &check_command(&plain_path(&node), &plain_path(&cli)))?;
    let flutter = crate::flutter::find_flutter(std::env::var_os("PATH")).map(|path| plain_path(&path));
    // The live tools (selection, select, open) reach this window through
    // Studio's bridge; without it they answer that Studio isn't open.
    let live = bridge.0.ensure(&app).ok().map(|(port, token)| LiveLink { port, token, project_id: project_id.clone() });
    bridge.0.answer_in(window.label())?;
    let mcp = serde_json::to_string_pretty(&studio_mcp_config(&plain_path(&node), &plain_path(&cli), &plain_path(&folder), flutter.as_deref(), live.as_ref()))
        .map_err(|error| error.to_string())?;
    std::fs::write(folder.join(STUDIO_MCP_FILE), mcp + "\n").map_err(|error| error.to_string())?;
    let mut open = sessions.0.lock().map_err(|_| "Sessions are unavailable.")?;
    if let std::collections::hash_map::Entry::Vacant(slot) = open.entry(project_id.clone()) {
        let stop = Arc::new(AtomicBool::new(false));
        watch(app.clone(), project_id, folder.clone(), stop.clone());
        slot.insert(stop);
    }
    Ok(folder.display().to_string())
}

/// The same session in a terminal, for a person who'd rather talk to Claude
/// Code directly. Its edits still arrive in Studio while the folder is watched.
#[tauri::command]
pub fn claude_open_terminal(app: AppHandle, window: WebviewWindow, project_id: String, title: String) -> Result<(), String> {
    editor_window(&window)?;
    let claude = find_claude().ok_or("Claude Code isn't installed.")?;
    let folder = session_folder(&app, &project_id)?;
    if !folder.is_dir() {
        return Err("Start the session first.".into());
    }
    let title: String = title.chars().filter(|c| !c.is_control() && *c != '"').take(60).collect();
    open_terminal(&folder, &format!("Claude - {title}"), &claude)
}

/// Claude Code's conversation id: what `--resume` takes. Checked, since it
/// goes on a command line.
pub fn valid_conversation_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

/// The replies being written, by project: one at a time each.
#[derive(Default)]
pub struct Turns(Mutex<HashMap<String, Arc<Mutex<Child>>>>);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TurnEvent {
    project_id: String,
    /// One line of `claude -p --output-format stream-json`, parsed; or
    /// `{ "type": "stderr", "text": ... }` for anything else it printed.
    event: serde_json::Value,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TurnEnd {
    project_id: String,
    code: Option<i32>,
}

fn emit_event(app: &AppHandle, project_id: &str, event: serde_json::Value) {
    emit_to_editors(app, "claude-event", TurnEvent { project_id: project_id.to_string(), event });
}

/// Claude Code's permission mode for a message. Only the two a headless run
/// can honour: nobody is there to answer "may I?", so "ask first" isn't one.
pub fn permission_mode(mode: &str) -> Option<&'static str> {
    match mode {
        "edit" => Some("acceptEdits"),
        "plan" => Some("plan"),
        _ => None,
    }
}

/// The model for a message (`--model`): a Claude model id such as
/// `claude-opus-5-5`, or Claude Code's default (whatever the person has set
/// there). Checked by shape, not a list, so a newer version needs no new app:
/// `claude-<family>-<version>`, the version one to three numbers.
pub fn model_flag(model: &str) -> Option<Option<&str>> {
    if model == "default" {
        return Some(None);
    }
    let rest = model.strip_prefix("claude-")?;
    let (family, version) = rest.split_once('-')?;
    let numbers: Vec<&str> = version.split('-').collect();
    let valid = matches!(family, "fable" | "opus" | "sonnet" | "haiku")
        && numbers.len() <= 3
        && numbers.iter().all(|part| !part.is_empty() && part.len() <= 2 && part.bytes().all(|b| b.is_ascii_digit()));
    valid.then_some(Some(model))
}

// No step limit (`--max-turns`) on any session: a change stopped halfway
// leaves a project half-edited, worse than a long run. The person stops one
// with Stop.

/// The only tools a Studio project's session has (`--tools`): its files'.
pub const STUDIO_TOOLS: &str = "Read,Edit,Write,Glob,Grep";

/// Studio's structural tools (the bundled `upskale-studio studio-mcp`), as
/// Claude Code names them: allowed by name, as a headless run must be.
pub const STUDIO_MCP_TOOLS: &str = "mcp__studio__outline,mcp__studio__insert,mcp__studio__replace,mcp__studio__remove,mcp__studio__move,mcp__studio__set,mcp__studio__wrap,mcp__studio__analyze,mcp__studio__lookup,mcp__studio__search,mcp__studio__example,mcp__studio__check,mcp__studio__selection,mcp__studio__select,mcp__studio__open";

/// Where a session's MCP server reaches the editor that has the project open.
pub struct LiveLink {
    pub port: u16,
    pub token: String,
    pub project_id: String,
}

/// Where a Studio project's session keeps its tools' `--mcp-config`: in
/// .claude/, which nothing reads back into Studio.
pub const STUDIO_MCP_FILE: &str = ".claude/studio-mcp.json";

/// The structural tools' server: the bundled CLI, run by the person's Node,
/// on the session's folder; told where Flutter is, for a Dart project's
/// analyze.
pub fn studio_mcp_config(node: &Path, cli: &Path, folder: &Path, flutter: Option<&Path>, live: Option<&LiveLink>) -> serde_json::Value {
    let mut env = serde_json::json!({ "UPSKALE_FLUTTER": flutter.map(|path| path.display().to_string()).unwrap_or_default() });
    if let Some(live) = live {
        env["UPSKALE_BRIDGE_PORT"] = live.port.to_string().into();
        env["UPSKALE_BRIDGE_TOKEN"] = live.token.clone().into();
        env["UPSKALE_PROJECT"] = live.project_id.clone().into();
    }
    serde_json::json!({
        "mcpServers": {
            "studio": {
                "type": "stdio",
                "command": node.display().to_string(),
                "args": [cli.display().to_string(), "studio-mcp", folder.display().to_string()],
                "env": env,
            },
        },
    })
}

/// A Studio project's session, kept to its folder and to the file tools, and
/// clear of the person's own Claude setup: their MCP servers and claude.ai
/// connectors, skills, plugins and settings each add thousands of tokens to
/// every step, and none of it has a place here. `--restricted` (newer Claude
/// Code) also confines the file tools to the folder and drops the shell;
/// --settings (Studio's permissions and checker) still applies under it,
/// but the folder's CLAUDE.md isn't loaded (a project file, skipped), so
/// under it the instructions (that CLAUDE.md) are the system prompt, in
/// place of Claude Code's own: CLAUDE.md says how to work here, and Claude
/// Code's general prompt (most of a first step's tokens) has no use here.
///
/// A quick edit (a text or an argument changed) needs none of that: only
/// Studio's tools, and its own short prompt in place of Claude Code's.
fn isolate_studio(command: &mut Command, restricted: bool, how: &StudioRun) {
    let tools = match how {
        StudioRun::Full(_) => STUDIO_TOOLS,
        StudioRun::Quick(_) => "",
    };
    command
        .args(["--strict-mcp-config", "--disable-slash-commands", "--tools", tools])
        .env("ENABLE_TOOL_SEARCH", "false")
        .env("ENABLE_CLAUDEAI_MCP_SERVERS", "false")
        .env("CLAUDE_CODE_DISABLE_BUNDLED_SKILLS", "1");
    if restricted {
        command.arg("--restricted");
    }
    match how {
        StudioRun::Full(instructions) if restricted => {
            command.arg("--system-prompt-file").arg(instructions);
        }
        StudioRun::Full(_) => {}
        StudioRun::Quick(prompt) => {
            command.arg("--system-prompt").arg(prompt);
        }
    }
}

/// How a Studio project's message runs: the full session (with its
/// CLAUDE.md), or a quick edit with its own prompt.
pub enum StudioRun<'a> {
    Full(&'a Path),
    Quick(&'a str),
}

/// Whether this Claude Code has `--restricted`: asked once, from its help.
fn supports_restricted(claude: &Path) -> bool {
    static KNOWN: OnceLock<bool> = OnceLock::new();
    *KNOWN.get_or_init(|| {
        let mut help = Command::new(claude);
        help.arg("--help").stdin(Stdio::null()).stderr(Stdio::null());
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            help.creation_flags(0x0800_0000);
        }
        help.output().map(|out| String::from_utf8_lossy(&out.stdout).contains("--restricted")).unwrap_or(false)
    })
}

/// How long Claude may think before answering (`MAX_THINKING_TOKENS`): none
/// at low, more at each step up.
pub fn thinking_tokens(effort: &str) -> Option<Option<u32>> {
    match effort {
        "low" => Some(None),
        "medium" => Some(Some(4_000)),
        "high" => Some(Some(16_000)),
        "max" => Some(Some(31_999)),
        _ => None,
    }
}

/// One message to Claude in the project's folder: `claude -p`, its reply
/// streamed back as `claude-event`s, then `claude-turn-end`. The message goes
/// in on stdin, never on the command line.
#[allow(clippy::too_many_arguments)] // a command takes its inputs as arguments
#[tauri::command]
pub fn claude_send(
    app: AppHandle,
    window: WebviewWindow,
    turns: State<'_, Turns>,
    project_id: String,
    message: String,
    resume: Option<String>,
    mode: String,
    effort: String,
    model: String,
    quick: Option<String>,
) -> Result<(), String> {
    editor_window(&window)?;
    let claude = find_claude().ok_or("Claude Code isn't installed.")?;
    if quick.as_deref().is_some_and(|prompt| prompt.trim().is_empty() || prompt.len() > 8 * 1024) {
        return Err("A quick edit's prompt must be some text, under 8 KB.".into());
    }
    let mode = permission_mode(&mode).ok_or("Not a mode Claude mode offers.")?;
    let thinking = thinking_tokens(&effort).ok_or("Not an effort level.")?;
    let model = model_flag(&model).ok_or("Not a model Claude mode offers.")?;
    let folder = session_folder(&app, &project_id)?;
    if !folder.join("CLAUDE.md").is_file() {
        return Err("The session's folder isn't ready.".into());
    }
    if message.trim().is_empty() || message.len() > 32 * 1024 {
        return Err("A message must be some text, under 32 KB.".into());
    }
    if let Some(id) = resume.as_deref() {
        if !valid_conversation_id(id) {
            return Err("Not a conversation id.".into());
        }
    }
    let mut running = turns.0.lock().map_err(|_| "Sessions are unavailable.")?;
    if running.contains_key(&project_id) {
        return Err("Claude is still working on the last message.".into());
    }

    let mut command = Command::new(&claude);
    command
        .args(["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", mode])
        .current_dir(&folder)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(id) = resume.as_deref() {
        command.args(["--resume", id]);
    }
    // The session's own settings (its permissions, and Studio's checker hook),
    // passed explicitly: Claude Code ignores a folder's .claude/settings.json
    // until someone has accepted its trust prompt there, which a headless run
    // in a folder of the app's own never has.
    let settings = folder.join(".claude").join("settings.json");
    if settings.is_file() {
        command.arg("--settings").arg(&settings);
    }
    // A Studio project's session: its folder and files only.
    {
        let instructions = plain_path(&folder.join("CLAUDE.md"));
        let how = match quick.as_deref() {
            Some(prompt) => StudioRun::Quick(prompt),
            None => StudioRun::Full(&instructions),
        };
        isolate_studio(&mut command, supports_restricted(&claude), &how);
        // Its structural tools (outline, insert, move...), when prepared.
        let tools = folder.join(STUDIO_MCP_FILE);
        if tools.is_file() {
            command.arg("--mcp-config").arg(&tools).arg("--allowedTools").arg(STUDIO_MCP_TOOLS);
        }
    }
    if let Some(model) = model {
        command.args(["--model", model]);
    }
    if let Some(tokens) = thinking {
        command.env("MAX_THINKING_TOKENS", tokens.to_string());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // no console window: its output comes here
    }
    let mut child = command.spawn().map_err(|error| format!("Could not start Claude Code: {error}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(message.as_bytes()).map_err(|error| error.to_string())?;
    }
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let child = Arc::new(Mutex::new(child));
    running.insert(project_id.clone(), child.clone());
    drop(running);

    let err_reader = stderr.map(|stderr| {
        let (app, project_id) = (app.clone(), project_id.clone());
        thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                let text = crate::flutter::strip_ansi(&line);
                if !text.trim().is_empty() {
                    emit_event(&app, &project_id, serde_json::json!({ "type": "stderr", "text": text }));
                }
            }
        })
    });
    thread::spawn(move || {
        if let Some(stdout) = stdout {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                let event = serde_json::from_str(&line).unwrap_or_else(|_| serde_json::json!({ "type": "stderr", "text": line }));
                emit_event(&app, &project_id, event);
            }
        }
        if let Some(reader) = err_reader {
            let _ = reader.join();
        }
        let code = child.lock().ok().and_then(|mut child| child.wait().ok()).and_then(|status| status.code());
        if let Some(turns) = app.try_state::<Turns>() {
            if let Ok(mut running) = turns.0.lock() {
                running.remove(&project_id);
            }
        }
        emit_to_editors(&app, "claude-turn-end", TurnEnd { project_id, code });
    });
    Ok(())
}

fn kill_turn(turns: &Turns, project_id: &str) {
    if let Ok(running) = turns.0.lock() {
        if let Some(child) = running.get(project_id) {
            if let Ok(mut child) = child.lock() {
                let _ = child.kill();
            }
        }
    }
}

/// Stops the reply being written. What Claude already saved stays.
#[tauri::command]
pub fn claude_cancel(window: WebviewWindow, turns: State<'_, Turns>, project_id: String) -> Result<(), String> {
    editor_window(&window)?;
    kill_turn(&turns, &project_id);
    Ok(())
}

/// Ends a project's session: stops watching its folder, and any reply.
#[tauri::command]
pub fn claude_close(window: WebviewWindow, sessions: State<'_, Sessions>, turns: State<'_, Turns>, project_id: String) -> Result<(), String> {
    editor_window(&window)?;
    if let Some(stop) = sessions.0.lock().map_err(|_| "Sessions are unavailable.")?.remove(&project_id) {
        stop.store(true, Ordering::Relaxed);
    }
    kill_turn(&turns, &project_id);
    Ok(())
}

pub fn stop_all(app: &AppHandle) {
    if let Some(turns) = app.try_state::<Turns>() {
        if let Ok(running) = turns.0.lock() {
            for child in running.values() {
                if let Ok(mut child) = child.lock() {
                    let _ = child.kill();
                }
            }
        }
    }
    if let Some(sessions) = app.try_state::<Sessions>() {
        if let Ok(mut open) = sessions.0.lock() {
            for (_, stop) in open.drain() {
                stop.store(true, Ordering::Relaxed);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(path: &str, content: &str) -> SessionFile {
        SessionFile { path: path.into(), content: content.into() }
    }

    #[test]
    fn a_message_takes_only_the_modes_and_efforts_offered() {
        assert_eq!(permission_mode("edit"), Some("acceptEdits"));
        assert_eq!(permission_mode("plan"), Some("plan"));
        for bad in ["", "bypassPermissions", "default", "--dangerously-skip-permissions"] {
            assert_eq!(permission_mode(bad), None, "{bad}");
        }
        assert_eq!(thinking_tokens("low"), Some(None));
        assert_eq!(thinking_tokens("max"), Some(Some(31_999)));
        assert_eq!(thinking_tokens("ultra"), None);
        assert_eq!(plain_path(Path::new(r"\\?\C:\app\resources\cli.mjs")), PathBuf::from(r"C:\app\resources\cli.mjs"));
        assert_eq!(plain_path(Path::new(r"\\?\UNC\server\share\cli.mjs")), PathBuf::from(r"\\server\share\cli.mjs"));
        assert_eq!(plain_path(Path::new("/usr/lib/app/cli.mjs")), PathBuf::from("/usr/lib/app/cli.mjs"));
        assert_eq!(model_flag("default"), Some(None));
        for good in ["claude-opus-5-5", "claude-fable-5-1", "claude-sonnet-5", "claude-haiku-4-5"] {
            assert_eq!(model_flag(good), Some(Some(good)), "{good}");
        }
        for bad in ["", "sonnet", "claude-", "claude-opus", "claude-opus-", "claude-gpt-5", "claude-opus-5-5;x", "--model", "claude-opus-5-5-20260401x"] {
            assert_eq!(model_flag(bad), None, "{bad}");
        }
    }

    #[test]
    fn setup_runs_only_its_own_installers() {
        assert!(installer("claude").is_ok());
        for bad in ["", "rm", "claude; rm -rf /", "../claude"] {
            assert!(installer(bad).is_err(), "{bad}");
        }
        let claude = installer("claude").unwrap();
        let args: Vec<_> = claude.get_args().map(|arg| arg.to_string_lossy().into_owned()).collect();
        assert!(args.iter().any(|arg| arg.contains("https://claude.ai/install.")), "{args:?}");
    }

    #[test]
    fn the_structural_tools_run_on_the_session_folder() {
        let config = studio_mcp_config(Path::new("node"), Path::new("cli.mjs"), Path::new("/f/p1"), Some(Path::new("/sdk/flutter")), None);
        let server = &config["mcpServers"]["studio"];
        assert_eq!(server["args"], serde_json::json!(["cli.mjs", "studio-mcp", "/f/p1"]));
        assert!(server["env"].get("UPSKALE_BRIDGE_PORT").is_none(), "no bridge, no live tools");
        for tool in ["lookup", "search", "example", "check", "selection", "select", "open"] {
            assert!(STUDIO_MCP_TOOLS.split(',').any(|allowed| allowed == format!("mcp__studio__{tool}")), "{tool}");
        }
        assert!(STUDIO_MCP_TOOLS.split(',').all(|tool| tool.starts_with("mcp__studio__")));
        assert!(!is_project_file(STUDIO_MCP_FILE), "it would be read back into Studio as a project file");
    }

    #[test]
    fn the_live_tools_are_told_where_the_editor_is() {
        let live = LiveLink { port: 4321, token: "secret".into(), project_id: "p1".into() };
        let config = studio_mcp_config(Path::new("node"), Path::new("cli.mjs"), Path::new("/f/p1"), None, Some(&live));
        let env = &config["mcpServers"]["studio"]["env"];
        assert_eq!(env["UPSKALE_BRIDGE_PORT"], "4321");
        assert_eq!(env["UPSKALE_BRIDGE_TOKEN"], "secret");
        assert_eq!(env["UPSKALE_PROJECT"], "p1");
    }

    #[test]
    fn a_studio_session_is_isolated() {
        let mut command = Command::new("claude");
        isolate_studio(&mut command, true, &StudioRun::Full(Path::new("/f/p1/CLAUDE.md")));
        let args: Vec<_> = command.get_args().map(|arg| arg.to_string_lossy().into_owned()).collect();
        for want in ["--strict-mcp-config", "--disable-slash-commands", "--restricted", STUDIO_TOOLS, "--system-prompt-file", "/f/p1/CLAUDE.md"] {
            assert!(args.iter().any(|arg| arg == want), "{want} missing from {args:?}");
        }
        assert!(!STUDIO_TOOLS.contains("Bash") && !STUDIO_TOOLS.contains("PowerShell"));
        let envs: Vec<_> = command.get_envs().map(|(key, _)| key.to_string_lossy().into_owned()).collect();
        assert!(envs.contains(&"ENABLE_CLAUDEAI_MCP_SERVERS".to_string()), "{envs:?}");

        let mut older = Command::new("claude");
        isolate_studio(&mut older, false, &StudioRun::Full(Path::new("/f/p1/CLAUDE.md")));
        // Without --restricted, Claude Code loads the folder's CLAUDE.md itself: not twice.
        assert!(!older.get_args().any(|arg| arg == "--restricted" || arg == "--system-prompt-file"));

        // A quick edit: no built-in tools, its own prompt in place of Claude Code's, no CLAUDE.md.
        let mut quick = Command::new("claude");
        isolate_studio(&mut quick, true, &StudioRun::Quick("Edit one widget."));
        let args: Vec<_> = quick.get_args().map(|arg| arg.to_string_lossy().into_owned()).collect();
        let at = args.iter().position(|arg| arg == "--tools").unwrap();
        assert_eq!(args[at + 1], "", "{args:?}");
        let at = args.iter().position(|arg| arg == "--system-prompt").unwrap();
        assert_eq!(args[at + 1], "Edit one widget.");
        assert!(!args.iter().any(|arg| arg == "--system-prompt-file"));
    }

    #[test]
    fn only_conversation_ids_go_on_the_command_line() {
        assert!(valid_conversation_id("3f2c9a10-5b7e-4c1d-9e8f-0a1b2c3d4e5f"));
        for bad in ["", "--dangerously-skip-permissions", "a b", "x;rm", "../x"] {
            assert!(!valid_conversation_id(bad), "{bad}");
        }
    }

    #[test]
    fn only_project_files_count() {
        assert!(is_project_file("main.duet"));
        assert!(is_project_file("pages/home.duet"));
        assert!(is_project_file("pages/home.flx"));
        assert!(is_project_file("pages.json"));
        assert!(!is_project_file("CLAUDE.md"));
        assert!(!is_project_file(".claude/settings.json"));
        assert!(!is_project_file("notes.txt"));
        assert!(is_project_file("dart/rating-stars.dart"));
        assert!(!is_project_file("dart/deep/x.dart"));
        // A Dart project's files; not what Flutter makes beside them.
        assert!(is_project_file("lib/main.dart") && is_project_file("lib/pages/menu.dart") && is_project_file("pubspec.yaml"));
        assert!(!is_project_file("build/app.dill") && !is_project_file(".dart_tool/package_config.json") && !is_project_file("lib/.hidden.dart"));
        assert!(!is_project_file("pages/.hidden.duet"));
        assert!(is_project_file("pages/home.cdsl"), "a former session's source, to clear");
    }

    #[test]
    fn a_session_folder_holds_the_project_and_its_settings() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("p1");
        let settings = r#"{"hooks":{"PostToolUse":[{"hooks":[{"type":"command","command":"__UPSKALE_CHECK__"}]}]}}"#;
        let reference = [file("docs/layout.md", "# Layout"), file("docs/functions.md", "# Functions")];
        write_session(&folder, &[file("main.duet", "Component()"), file("components/Card.duet", "C")], "# ctx", &reference, settings, "\"node\" \"cli\" check --hook").unwrap();
        assert_eq!(std::fs::read_to_string(folder.join("CLAUDE.md")).unwrap(), "# ctx");
        assert_eq!(std::fs::read_to_string(folder.join("docs/layout.md")).unwrap(), "# Layout");
        for bad in ["docs/../CLAUDE.md", "docs/a/b.md", "notes.md", "docs/Layout.md", "docs/x.txt", "docs/.md"] {
            assert!(write_session(&folder, &[file("main.duet", "C")], "# ctx", &[file(bad, "x")], settings, "c").is_err(), "{bad}");
        }
        let written = std::fs::read_to_string(folder.join(".claude/settings.json")).unwrap();
        assert!(written.contains("check --hook") && !written.contains(CHECK_PLACEHOLDER));
        let files = read_folder(&folder);
        assert_eq!(files.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), vec!["components/Card.duet", "main.duet"]);
    }

    #[test]
    fn a_session_refuses_paths_outside_the_project() {
        let dir = tempfile::tempdir().unwrap();
        for bad in ["../x.duet", "CLAUDE.md", ".claude/settings.json", "C:/x.duet", "run.sh"] {
            assert!(write_session(&dir.path().join("p"), &[file(bad, "x")], "", &[], "{}", "c").is_err(), "{bad}");
        }
    }

    #[test]
    fn a_fresh_session_drops_the_last_ones_files() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("p");
        write_session(&folder, &[file("main.duet", "a"), file("components/Old.duet", "o")], "", &[], "{}", "c").unwrap();
        write_session(&folder, &[file("main.duet", "b")], "", &[], "{}", "c").unwrap();
        assert_eq!(read_folder(&folder), vec![FolderFile { path: "main.duet".into(), content: "b".into() }]);
    }
}
