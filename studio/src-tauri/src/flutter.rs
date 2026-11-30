//! Studio's "Run on this computer" (DESKTOP.md, Phase 4): the Flutter project
//! the code review shows, written to a working folder and run with the
//! person's own Flutter SDK, its output streamed back to the page.
//!
//! What runs is only ever the `flutter` executable found on PATH, with fixed
//! subcommands (`pub get`, `run -d <device>`), a device from a fixed list, and
//! hot reload / restart as the only input. The files go under the app's data
//! folder, at relative paths that can't climb out of it. Studio's detached
//! preview windows can't call any of this. The web side is `flutter` in
//! `src/platform/desktop.ts`.

use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_opener::OpenerExt;

/// A generated project is a few dozen files; this is far past any real one.
const MAX_FILES: usize = 2_000;
const MAX_BYTES: usize = 20 * 1024 * 1024;

#[derive(Deserialize)]
pub struct FlutterFile {
    path: String,
    source: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlutterStatus {
    found: bool,
    executable: Option<String>,
    /// What `flutter run -d` may target from this computer, the desktop first.
    devices: Vec<&'static str>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct LogLine {
    project_id: String,
    /// "out", "err", or "info" (the app's own: "Getting packages…").
    stream: &'static str,
    line: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Exited {
    pub(crate) project_id: String,
    /// "create", "pub get" or "run": which step ended.
    pub(crate) step: &'static str,
    pub(crate) code: Option<i32>,
    /// Ended by Stop, rather than by itself.
    pub(crate) stopped: bool,
}

/// A device `flutter devices` found (a connected Android phone, an emulator).
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FoundDevice {
    pub id: String,
    pub name: String,
    pub emulator: bool,
}

/// The Android devices the last search found: the only ids, besides this
/// computer's own (devices()), that `flutter run -d` is given.
#[derive(Default)]
pub struct Found(Mutex<HashSet<String>>);

/// The Android devices in `flutter devices --machine` output: a JSON array,
/// sometimes after a line or two of other text.
pub fn android_devices(output: &str) -> Vec<FoundDevice> {
    let (Some(start), Some(end)) = (output.find('['), output.rfind(']')) else { return vec![] };
    let Ok(serde_json::Value::Array(list)) = serde_json::from_str::<serde_json::Value>(&output[start..=end]) else { return vec![] };
    list.iter()
        .filter(|device| device["targetPlatform"].as_str().is_some_and(|platform| platform.starts_with("android")))
        .filter_map(|device| {
            let id = device["id"].as_str()?.to_string();
            // An id goes on a command line: plain characters only.
            if id.is_empty() || id.len() > 128 || !id.chars().all(|c| c.is_ascii_alphanumeric() || "-_.:".contains(c)) {
                return None;
            }
            Some(FoundDevice {
                name: device["name"].as_str().unwrap_or(&id).to_string(),
                emulator: device["emulator"].as_bool().unwrap_or(false),
                id,
            })
        })
        .collect()
}

/// The run in charge of each project, by project id.
#[derive(Default)]
pub struct Runs(pub(crate) Mutex<HashMap<String, Arc<Running>>>);

#[derive(Default)]
pub(crate) struct Running {
    child: Mutex<Option<Child>>,
    stdin: Mutex<Option<ChildStdin>>,
    pub(crate) stopped: AtomicBool,
}

/// The devices `flutter run -d` may target on this OS.
pub fn devices() -> Vec<&'static str> {
    let desktop = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    };
    vec![desktop, "chrome", "web-server"]
}

/// `flutter` on PATH: `flutter.bat` on Windows, `flutter` elsewhere.
pub fn find_flutter(path: Option<OsString>) -> Option<PathBuf> {
    let names: &[&str] = if cfg!(target_os = "windows") { &["flutter.bat", "flutter.exe"] } else { &["flutter"] };
    std::env::split_paths(&path?)
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .find(|candidate| candidate.is_file())
}

/// The folder `flutter run -d <device>` needs: `windows/`, `macos/`, `linux/`,
/// `web/`, or (any other: a found Android device) `android/`.
pub fn platform_for(device: &str) -> &'static str {
    match device {
        "windows" => "windows",
        "macos" => "macos",
        "linux" => "linux",
        "chrome" | "web-server" => "web",
        _ => "android",
    }
}

/// The pubspec's `name:`, if it's a valid Dart package name (it's passed to
/// flutter create, which otherwise takes the folder's name: a project id).
pub fn package_name(folder: &Path) -> Option<String> {
    let pubspec = std::fs::read_to_string(folder.join("pubspec.yaml")).ok()?;
    let name = pubspec.lines().find_map(|line| line.strip_prefix("name:"))?.trim().trim_matches(['"', '\'']);
    let valid = name.chars().next().is_some_and(|c| c.is_ascii_lowercase() || c == '_')
        && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
    valid.then(|| name.to_string())
}

/// A project id is the folder's name: letters, digits, `-` and `_`.
pub fn valid_project_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// A generated file's path inside the project folder: relative, made of plain
/// names only (no `..`, no root or drive), so it can't land anywhere else.
pub fn safe_relative(path: &str) -> Option<PathBuf> {
    let candidate = Path::new(path);
    if path.is_empty() || path.contains('\\') || path.contains(':') || candidate.is_absolute() {
        return None;
    }
    // Strictly: `components()` would quietly drop a `.` or an empty segment.
    if path.split('/').any(|segment| segment.is_empty() || segment == "." || segment == "..") {
        return None;
    }
    let mut out = PathBuf::new();
    for part in candidate.components() {
        match part {
            Component::Normal(name) => out.push(name),
            _ => return None,
        }
    }
    (!out.as_os_str().is_empty()).then_some(out)
}

/// Terminal colour and cursor codes, which a log panel would show as noise.
pub fn strip_ansi(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                // Parameters, then one final letter.
                for next in chars.by_ref() {
                    if next.is_ascii_alphabetic() || next == '~' {
                        break;
                    }
                }
            }
            continue;
        }
        if c != '\r' {
            out.push(c);
        }
    }
    out
}

/// Writes the project: `lib/` is replaced each time (a removed page's file
/// mustn't linger), everything else (build caches, .dart_tool) is kept so
/// the next run is quick.
pub fn write_project(folder: &Path, files: &[FlutterFile]) -> Result<(), String> {
    if files.is_empty() || files.len() > MAX_FILES {
        return Err("The Flutter project is empty or too large to write.".into());
    }
    if files.iter().map(|file| file.source.len()).sum::<usize>() > MAX_BYTES {
        return Err("The Flutter project is too large to write.".into());
    }
    let mut paths = Vec::with_capacity(files.len());
    for file in files {
        paths.push(safe_relative(&file.path).ok_or_else(|| format!("Refusing to write {:?}: not a path inside the project.", file.path))?);
    }
    let lib = folder.join("lib");
    if lib.exists() {
        std::fs::remove_dir_all(&lib).map_err(|error| format!("Could not clear the old lib folder: {error}"))?;
    }
    for (file, relative) in files.iter().zip(paths) {
        let target = folder.join(relative);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        std::fs::write(&target, &file.source).map_err(|error| format!("Could not write {}: {error}", file.path))?;
    }
    Ok(())
}

fn project_folder(app: &AppHandle, project_id: &str) -> Result<PathBuf, String> {
    if !valid_project_id(project_id) {
        return Err("Not a project id.".into());
    }
    let dir = app.path().app_data_dir().map_err(|error| error.to_string())?;
    Ok(dir.join("flutter").join(project_id))
}

// Studio's detached preview windows only draw the project; they don't run it.
use crate::access::editor_window;

fn command(executable: &Path, folder: &Path, args: &[&str]) -> Command {
    let mut command = Command::new(executable);
    command
        .args(args)
        .current_dir(folder)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // No console window flashing up behind the app: its output comes here.
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

fn pump(app: AppHandle, project_id: String, stream: &'static str, source: impl Read + Send + 'static) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        let mut reader = BufReader::new(source);
        let mut buffer = Vec::new();
        while reader.read_until(b'\n', &mut buffer).map(|read| read > 0).unwrap_or(false) {
            let line = strip_ansi(String::from_utf8_lossy(&buffer).trim_end_matches(['\n', '\r']));
            let _ = app.emit("flutter-log", LogLine { project_id: project_id.clone(), stream, line });
            buffer.clear();
        }
    })
}

pub(crate) fn info(app: &AppHandle, project_id: &str, line: impl Into<String>) {
    let _ = app.emit("flutter-log", LogLine { project_id: project_id.into(), stream: "info", line: line.into() });
}

/// One step (`pub get`, then `run`), its output streamed, until it ends or is stopped.
pub(crate) fn step(app: &AppHandle, run: &Running, project_id: &str, executable: &Path, folder: &Path, args: &[&str]) -> Result<Option<i32>, String> {
    let mut child = command(executable, folder, args).spawn().map_err(|error| format!("Flutter could not be started: {error}"))?;
    let readers = [
        child.stdout.take().map(|out| pump(app.clone(), project_id.into(), "out", out)),
        child.stderr.take().map(|err| pump(app.clone(), project_id.into(), "err", err)),
    ];
    *run.stdin.lock().unwrap() = child.stdin.take();
    *run.child.lock().unwrap() = Some(child);
    let code = loop {
        {
            let mut slot = run.child.lock().unwrap();
            match slot.as_mut().map(|child| child.try_wait()) {
                Some(Ok(Some(status))) => break status.code(),
                Some(Ok(None)) => {}
                // Taken (stopped) or unreadable: it's over either way.
                _ => break None,
            }
        }
        thread::sleep(Duration::from_millis(150));
    };
    run.stdin.lock().unwrap().take();
    run.child.lock().unwrap().take();
    for reader in readers.into_iter().flatten() {
        let _ = reader.join();
    }
    Ok(code)
}

/// Ends a run: `q` first (flutter run closes the app it started), then the
/// process and what it started, if it's still there after a moment.
fn stop_run(run: &Running) {
    run.stopped.store(true, Ordering::SeqCst);
    if let Some(stdin) = run.stdin.lock().unwrap().as_mut() {
        let _ = stdin.write_all(b"q\n");
        let _ = stdin.flush();
    }
    let deadline = Instant::now() + Duration::from_secs(3);
    while Instant::now() < deadline {
        match run.child.lock().unwrap().as_mut().map(|child| child.try_wait()) {
            Some(Ok(None)) => {}
            _ => return,
        }
        thread::sleep(Duration::from_millis(100));
    }
    if let Some(child) = run.child.lock().unwrap().as_mut() {
        kill_tree(child);
    }
}

/// `flutter` is a script that starts Dart, which starts the app: on Windows,
/// killing the script alone leaves those running, so the whole tree goes.
fn kill_tree(child: &mut Child) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill")
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .creation_flags(0x0800_0000)
            .status();
    }
    let _ = child.kill();
}

/// Stops every run: the app is quitting, and leaves nothing behind.
pub fn stop_all(app: &AppHandle) {
    let runs: Vec<Arc<Running>> = app.state::<Runs>().0.lock().unwrap().drain().map(|(_, run)| run).collect();
    for run in runs {
        stop_run(&run);
    }
}

/// Connected Android phones and running emulators (`flutter devices --machine`).
/// What it finds may then be run on; it takes a few seconds.
#[tauri::command]
pub async fn flutter_devices(window: WebviewWindow, found: State<'_, Found>) -> Result<Vec<FoundDevice>, String> {
    editor_window(&window)?;
    let executable = find_flutter(std::env::var_os("PATH")).ok_or("Flutter isn't installed, or isn't on PATH.")?;
    let output = command(&executable, &std::env::temp_dir(), &["devices", "--machine"])
        .stdin(Stdio::null())
        .output()
        .map_err(|error| format!("Flutter could not be started: {error}"))?;
    let devices = android_devices(&String::from_utf8_lossy(&output.stdout));
    *found.0.lock().unwrap() = devices.iter().map(|device| device.id.clone()).collect();
    Ok(devices)
}

#[tauri::command]
pub fn flutter_status() -> FlutterStatus {
    let executable = find_flutter(std::env::var_os("PATH"));
    FlutterStatus { found: executable.is_some(), executable: executable.map(|path| path.display().to_string()), devices: devices() }
}

/// Writes the project, then `flutter pub get` and `flutter run -d <device>`
/// in the background, its output as `flutter-log` events and its end as
/// `flutter-exit`. A project already running is stopped first. Returns the
/// folder it was written to.
#[tauri::command]
pub async fn flutter_run(
    app: AppHandle,
    window: WebviewWindow,
    runs: State<'_, Runs>,
    found: State<'_, Found>,
    project_id: String,
    files: Vec<FlutterFile>,
    device: String,
) -> Result<String, String> {
    editor_window(&window)?;
    // This computer's own targets, or an Android device the last search found.
    if !devices().contains(&device.as_str()) && !found.0.lock().unwrap().contains(&device) {
        return Err("Not a device Flutter can run on here. Search for devices again.".into());
    }
    let executable = find_flutter(std::env::var_os("PATH")).ok_or("Flutter isn't installed, or isn't on PATH.")?;
    let folder = project_folder(&app, &project_id)?;
    if let Some(previous) = runs.0.lock().unwrap().remove(&project_id) {
        stop_run(&previous);
    }
    std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    write_project(&folder, &files)?;

    let run = Arc::new(Running::default());
    runs.0.lock().unwrap().insert(project_id.clone(), run.clone());
    let worker_folder = folder.clone();
    thread::spawn(move || {
        let ended = |step: &'static str, code: Option<i32>| {
            let stopped = run.stopped.load(Ordering::SeqCst);
            let _ = app.emit("flutter-exit", Exited { project_id: project_id.clone(), step, code, stopped });
            // Only this run's own entry: a newer run for the project may have replaced it.
            let runs = app.state::<Runs>();
            let mut map = runs.0.lock().unwrap();
            if map.get(&project_id).is_some_and(|current| Arc::ptr_eq(current, &run)) {
                map.remove(&project_id);
            }
        };
        // The generated project is lib/ and a pubspec: the device's platform
        // folder (windows/, web/…) comes from flutter create, once; pub get is
        // the next step, which reports dependency problems on its own.
        let platform = platform_for(&device);
        if !worker_folder.join(platform).is_dir() {
            let Some(name) = package_name(&worker_folder) else {
                info(&app, &project_id, "pubspec.yaml has no valid package name.");
                return ended("create", None);
            };
            info(&app, &project_id, format!("Adding the {platform} platform…"));
            match step(&app, &run, &project_id, &executable, &worker_folder, &["create", "--no-pub", "--platforms", platform, "--project-name", &name, "."]) {
                Ok(Some(0)) if !run.stopped.load(Ordering::SeqCst) => {}
                Ok(code) => return ended("create", code),
                Err(error) => {
                    info(&app, &project_id, error);
                    return ended("create", None);
                }
            }
        }
        info(&app, &project_id, "Getting packages…");
        match step(&app, &run, &project_id, &executable, &worker_folder, &["pub", "get"]) {
            Ok(Some(0)) if !run.stopped.load(Ordering::SeqCst) => {}
            Ok(code) => return ended("pub get", code),
            Err(error) => {
                info(&app, &project_id, error);
                return ended("pub get", None);
            }
        }
        info(&app, &project_id, format!("Running on {device}…"));
        match step(&app, &run, &project_id, &executable, &worker_folder, &["run", "-d", &device]) {
            Ok(code) => ended("run", code),
            Err(error) => {
                info(&app, &project_id, error);
                ended("run", None)
            }
        }
    });
    Ok(folder.display().to_string())
}

/// Rewrites a running project's files (a hot reload picks them up).
#[tauri::command]
pub async fn flutter_write(app: AppHandle, window: WebviewWindow, project_id: String, files: Vec<FlutterFile>) -> Result<(), String> {
    editor_window(&window)?;
    let folder = project_folder(&app, &project_id)?;
    std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    write_project(&folder, &files)
}

/// Hot reload (`r`) or hot restart (`R`): the only keys passed on to `flutter run`.
#[tauri::command]
pub fn flutter_input(window: WebviewWindow, runs: State<'_, Runs>, project_id: String, key: String) -> Result<(), String> {
    editor_window(&window)?;
    if key != "r" && key != "R" {
        return Err("Only hot reload (r) and hot restart (R).".into());
    }
    let run = runs.0.lock().unwrap().get(&project_id).cloned().ok_or("This project isn't running.")?;
    let mut stdin = run.stdin.lock().unwrap();
    let stdin = stdin.as_mut().ok_or("The app isn't running yet.")?;
    stdin.write_all(key.as_bytes()).and_then(|_| stdin.flush()).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn flutter_stop(window: WebviewWindow, runs: State<'_, Runs>, project_id: String) -> Result<(), String> {
    editor_window(&window)?;
    let run = runs.0.lock().unwrap().get(&project_id).cloned();
    if let Some(run) = run {
        stop_run(&run);
    }
    Ok(())
}

/// Shows the written project in the file manager.
#[tauri::command]
pub fn flutter_open_folder(app: AppHandle, window: WebviewWindow, project_id: String) -> Result<(), String> {
    editor_window(&window)?;
    let folder = project_folder(&app, &project_id)?;
    if !folder.is_dir() {
        return Err("Run the project once to create its folder.".into());
    }
    app.opener().open_path(folder.display().to_string(), None::<&str>).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(path: &str, source: &str) -> FlutterFile {
        FlutterFile { path: path.into(), source: source.into() }
    }

    #[test]
    fn generated_paths_stay_inside_the_project() {
        assert_eq!(safe_relative("lib/main.dart"), Some(PathBuf::from("lib").join("main.dart")));
        assert_eq!(safe_relative("pubspec.yaml"), Some(PathBuf::from("pubspec.yaml")));
        for bad in ["", "../escape.dart", "lib/../../x", "/etc/passwd", "C:/x.dart", "lib\\x.dart", "./", "lib/./x"] {
            assert_eq!(safe_relative(bad), None, "{bad:?}");
        }
    }

    #[test]
    fn project_ids_are_plain_names() {
        assert!(valid_project_id("3b3d0c79-8b27-4437-823c-e9ff44ea2e19"));
        for bad in ["", "..", "a/b", "a\\b", "a b", &"x".repeat(65)] {
            assert!(!valid_project_id(bad), "{bad:?}");
        }
    }

    #[test]
    fn only_this_computers_devices() {
        let list = devices();
        assert_eq!(list.len(), 3);
        assert!(list.contains(&"chrome"));
        assert!(!list.contains(&"android"));
    }

    #[test]
    fn each_device_needs_its_platform_folder() {
        assert_eq!(platform_for("windows"), "windows");
        assert_eq!(platform_for("chrome"), "web");
        assert_eq!(platform_for("web-server"), "web");
        assert_eq!(platform_for("emulator-5554"), "android");
    }

    #[test]
    fn only_android_devices_with_plain_ids_are_found() {
        let output = r#"Waiting for another flutter command to release the startup lock...
[
  {"name":"Pixel 7","id":"28041FDH2001X4","isSupported":true,"targetPlatform":"android-arm64","emulator":false},
  {"name":"sdk gphone64 x86 64","id":"emulator-5554","targetPlatform":"android-x64","emulator":true},
  {"name":"Windows","id":"windows","targetPlatform":"windows-x64","emulator":false},
  {"name":"Bad","id":"x; rm -rf /","targetPlatform":"android-arm","emulator":false}
]"#;
        assert_eq!(
            android_devices(output),
            vec![
                FoundDevice { id: "28041FDH2001X4".into(), name: "Pixel 7".into(), emulator: false },
                FoundDevice { id: "emulator-5554".into(), name: "sdk gphone64 x86 64".into(), emulator: true },
            ]
        );
        assert!(android_devices("No devices found").is_empty());
        assert!(android_devices("[not json]").is_empty());
    }

    #[test]
    fn the_package_name_comes_from_the_pubspec() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("pubspec.yaml"), "name: desktop_qa\ndescription: x\n").unwrap();
        assert_eq!(package_name(dir.path()), Some("desktop_qa".into()));
        std::fs::write(dir.path().join("pubspec.yaml"), "name: Bad-Name\n").unwrap();
        assert_eq!(package_name(dir.path()), None);
        std::fs::write(dir.path().join("pubspec.yaml"), "name: \"x; rm\"\n").unwrap();
        assert_eq!(package_name(dir.path()), None);
    }

    #[test]
    fn colour_codes_are_stripped() {
        assert_eq!(strip_ansi("\u{1b}[1mFlutter\u{1b}[0m run key commands.\r"), "Flutter run key commands.");
        assert_eq!(strip_ansi("plain"), "plain");
    }

    #[test]
    fn flutter_is_found_on_path_only() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(find_flutter(Some(dir.path().as_os_str().to_owned())), None);
        let name = if cfg!(target_os = "windows") { "flutter.bat" } else { "flutter" };
        std::fs::write(dir.path().join(name), "").unwrap();
        assert_eq!(find_flutter(Some(dir.path().as_os_str().to_owned())), Some(dir.path().join(name)));
        assert_eq!(find_flutter(None), None);
    }

    #[test]
    fn writing_replaces_lib_and_keeps_the_rest() {
        let dir = tempfile::tempdir().unwrap();
        write_project(dir.path(), &[file("lib/old.dart", "old"), file("pubspec.yaml", "name: a")]).unwrap();
        std::fs::create_dir_all(dir.path().join(".dart_tool")).unwrap();
        write_project(dir.path(), &[file("lib/main.dart", "main"), file("pubspec.yaml", "name: b")]).unwrap();
        assert!(!dir.path().join("lib/old.dart").exists(), "a removed file doesn't linger");
        assert_eq!(std::fs::read_to_string(dir.path().join("lib/main.dart")).unwrap(), "main");
        assert_eq!(std::fs::read_to_string(dir.path().join("pubspec.yaml")).unwrap(), "name: b");
        assert!(dir.path().join(".dart_tool").is_dir(), "caches are kept");
    }

    #[test]
    fn nothing_is_written_if_any_path_escapes() {
        let dir = tempfile::tempdir().unwrap();
        let error = write_project(dir.path(), &[file("lib/main.dart", "x"), file("../evil.dart", "x")]).unwrap_err();
        assert!(error.contains("evil"));
        assert!(!dir.path().join("lib").exists(), "checked before anything is written");
    }

    #[test]
    fn empty_or_huge_projects_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        assert!(write_project(dir.path(), &[]).is_err());
        let big = "x".repeat(MAX_BYTES + 1);
        assert!(write_project(dir.path(), &[file("lib/main.dart", &big)]).is_err());
    }
}
