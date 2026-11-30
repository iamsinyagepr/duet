//! A storefront build on this computer (desktop only): what upskale-builds'
//! storefront.yml does on GitHub, run with the person's own Flutter SDK.
//!
//! The console fetches the compiled project (upskale-backend's signed source
//! link, the same tarball the workflow fetches) and hands its files here,
//! binary ones included, base64. This writes them to a folder of its own,
//! adds the platform (`flutter create`), the business's branding, and for
//! Android its upload key and release signing, then `flutter build`. Its
//! output is `flutter-log` events under the build's id ("build-<id>"), its
//! end a `flutter-exit` with the step "build"; the console reports that end to
//! upskale-backend. The outputs are opened in the file manager.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::thread;

use base64::Engine;
use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_opener::OpenerExt;

use crate::access::editor_window;
use crate::flutter::{find_flutter, package_name, safe_relative, Exited, Running, Runs};

/// One file of the compiled project: its path, and its bytes as base64.
#[derive(Deserialize)]
pub struct BuildFile {
    path: String,
    data: String,
}

/// A build's id as a folder and a run: plain characters only.
pub fn valid_build_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn build_folder(app: &AppHandle, build_id: &str) -> Result<PathBuf, String> {
    if !valid_build_id(build_id) {
        return Err("Not a build id.".into());
    }
    let dir = app.path().app_data_dir().map_err(|error| error.to_string())?;
    Ok(dir.join("builds").join(build_id))
}

/// Writes the project's files, binary ones too, inside folder only.
fn write_files(folder: &Path, files: &[BuildFile]) -> Result<(), String> {
    if files.is_empty() || files.len() > 2000 {
        return Err("The project is empty or has too many files.".into());
    }
    for file in files {
        let relative = safe_relative(&file.path).ok_or_else(|| format!("Refusing to write {:?}: not a path inside the project.", file.path))?;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(file.data.as_bytes())
            .map_err(|_| format!("{} isn't readable.", file.path))?;
        let target = folder.join(relative);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        std::fs::write(&target, bytes).map_err(|error| format!("Could not write {}: {error}", file.path))?;
    }
    Ok(())
}

/// Every file under from, copied over to (the workflow's `cp -r branding/x/. y/`).
fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    if !from.is_dir() {
        return Ok(());
    }
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.path().is_dir() {
            std::fs::create_dir_all(&target)?;
            copy_tree(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

/// Text for an attribute: what HTML and XML need escaped.
pub fn escape(value: &str) -> String {
    value.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// The page's title, and the business's theme colour, in web/index.html.
pub fn brand_index_html(html: &str, name: &str, theme: Option<&str>) -> String {
    let mut out = html.to_string();
    if let (Some(start), Some(end)) = (out.find("<title>"), out.find("</title>")) {
        if start < end {
            out.replace_range(start..end + "</title>".len(), &format!("<title>{}</title>", escape(name)));
        }
    }
    if let Some(theme) = theme.filter(|t| t.len() == 7 && t.starts_with('#') && t[1..].bytes().all(|b| b.is_ascii_hexdigit())) {
        out = out.replacen("</head>", &format!("  <meta name=\"theme-color\" content=\"{theme}\">\n</head>"), 1);
    }
    out
}

/// The manifest's permissions (network, location) and the app's name.
pub fn brand_manifest(xml: &str, name: &str) -> String {
    let mut out = xml.to_string();
    for permission in ["INTERNET", "ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION"] {
        let tag = format!("android.permission.{permission}");
        if !out.contains(&tag) {
            out = out.replacen("<application", &format!("<uses-permission android:name=\"{tag}\" />\n    <application"), 1);
        }
    }
    if let Some(start) = out.find("android:label=\"") {
        let value = start + "android:label=\"".len();
        if let Some(close) = out[value..].find('"') {
            out.replace_range(value..value + close, &escape(name));
        }
    }
    out
}

/// The Kotlin Gradle build with the app's id and release signing with the
/// upload key, or None when what flutter create writes isn't there to change.
pub fn sign_gradle_kts(src: &str, application_id: &str) -> Option<String> {
    let mut out = format!("import java.io.FileInputStream\nimport java.util.Properties\n\n{src}");
    let android = out.find("\nandroid {")?;
    out.insert_str(
        android,
        "\nval keystoreProperties = Properties().apply {\n    load(FileInputStream(rootProject.file(\"key.properties\")))\n}\n",
    );
    let id = out.find("applicationId = \"")?;
    let value = id + "applicationId = \"".len();
    let close = out[value..].find('"')?;
    out.replace_range(value..value + close, application_id);
    let debug = "signingConfig = signingConfigs.getByName(\"debug\")";
    if !out.contains(debug) {
        return None;
    }
    out = out.replace(debug, "signingConfig = signingConfigs.getByName(\"release\")");
    let types = out.find("\n    buildTypes {")?;
    out.insert_str(
        types,
        "\n    signingConfigs {\n        create(\"release\") {\n            keyAlias = keystoreProperties.getProperty(\"keyAlias\")\n            keyPassword = keystoreProperties.getProperty(\"keyPassword\")\n            storeFile = file(keystoreProperties.getProperty(\"storeFile\"))\n            storePassword = keystoreProperties.getProperty(\"storePassword\")\n            storeType = \"pkcs12\"\n        }\n    }\n",
    );
    Some(out)
}

/// key=value lines (the workflow's app.properties), as pairs.
fn properties(text: &str) -> Vec<(String, String)> {
    text.lines().filter_map(|line| line.split_once('=')).map(|(k, v)| (k.trim().to_string(), v.trim().to_string())).collect()
}

fn prop(props: &[(String, String)], key: &str) -> Option<String> {
    props.iter().find(|(k, _)| k == key).map(|(_, v)| v.clone())
}

/// Adds the platform and the business's branding (and, for Android, its
/// signing) to a project flutter create has made, as the workflow does.
fn prepare(folder: &Path, platform: &str, app_name: &str) -> Result<Vec<String>, String> {
    let theme = std::fs::read_to_string(folder.join("branding/theme_color")).ok().map(|t| t.trim().to_string());
    let io = |error: std::io::Error| error.to_string();
    if platform == "web" {
        copy_tree(&folder.join("branding/web"), &folder.join("web")).map_err(io)?;
        let index = folder.join("web/index.html");
        let html = std::fs::read_to_string(&index).map_err(io)?;
        std::fs::write(&index, brand_index_html(&html, app_name, theme.as_deref())).map_err(io)?;
        return Ok(vec!["build".into(), "web".into(), "--release".into()]);
    }
    // Android: the launcher icon (no adaptive one, which would hide it), the
    // upload key, the manifest and the release signing.
    if folder.join("branding/android").is_dir() {
        copy_tree(&folder.join("branding/android"), &folder.join("android/app/src/main/res")).map_err(io)?;
        let _ = std::fs::remove_dir_all(folder.join("android/app/src/main/res/mipmap-anydpi-v26"));
    }
    let signing = folder.join("android-signing");
    if !signing.join("upload.p12").is_file() {
        return Err("No upload key in the project.".into());
    }
    std::fs::rename(signing.join("upload.p12"), folder.join("android/app/upload.p12")).map_err(io)?;
    std::fs::rename(signing.join("key.properties"), folder.join("android/key.properties")).map_err(io)?;
    let app = properties(&std::fs::read_to_string(signing.join("app.properties")).map_err(io)?);
    let _ = std::fs::remove_dir_all(&signing);
    let manifest = folder.join("android/app/src/main/AndroidManifest.xml");
    let xml = std::fs::read_to_string(&manifest).map_err(io)?;
    std::fs::write(&manifest, brand_manifest(&xml, app_name)).map_err(io)?;
    let gradle = folder.join("android/app/build.gradle.kts");
    let src = std::fs::read_to_string(&gradle).map_err(|_| "This Flutter writes a Gradle build this can't sign: build in the cloud instead.".to_string())?;
    let id = prop(&app, "applicationId").ok_or("No application id in the project.")?;
    let signed = sign_gradle_kts(&src, &id).ok_or("Could not set the app id or release signing: build in the cloud instead.")?;
    std::fs::write(&gradle, signed).map_err(io)?;
    let code = prop(&app, "versionCode").unwrap_or_else(|| "1".into());
    let name = prop(&app, "versionName").unwrap_or_else(|| "1.0.0".into());
    Ok(vec!["build".into(), "appbundle".into(), "--release".into(), "--build-number".into(), code, "--build-name".into(), name])
}

/// Builds a storefront on this computer: writes the project, adds the
/// platform and branding, gets packages and builds, in the background.
/// Returns the folder. Android and web; iOS needs a Mac, and is built in the cloud.
#[tauri::command]
pub async fn storefront_build_local(
    app: AppHandle,
    window: WebviewWindow,
    runs: State<'_, Runs>,
    build_id: String,
    platform: String,
    app_name: String,
    files: Vec<BuildFile>,
) -> Result<String, String> {
    editor_window(&window)?;
    if platform != "web" && platform != "android" {
        return Err("Only the website and the Android app build on this computer.".into());
    }
    let executable = find_flutter(std::env::var_os("PATH")).ok_or("Flutter isn't installed, or isn't on PATH.")?;
    let folder = build_folder(&app, &build_id)?;
    if folder.exists() {
        std::fs::remove_dir_all(&folder).map_err(|error| error.to_string())?;
    }
    std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    write_files(&folder, &files)?;

    let run_id = format!("build-{build_id}");
    let run = Arc::new(Running::default());
    runs.0.lock().unwrap().insert(run_id.clone(), run.clone());
    let worker = folder.clone();
    thread::spawn(move || {
        let ended = |step: &'static str, code: Option<i32>| {
            let stopped = run.stopped.load(std::sync::atomic::Ordering::SeqCst);
            let _ = app.emit("flutter-exit", Exited { project_id: run_id.clone(), step, code, stopped });
            app.state::<Runs>().0.lock().unwrap().remove(&run_id);
        };
        let say = |line: &str| crate::flutter::info(&app, &run_id, line.to_string());
        let Some(name) = package_name(&worker) else {
            say("pubspec.yaml has no valid package name.");
            return ended("build", None);
        };
        say(&format!("Adding the {platform} platform…"));
        match crate::flutter::step(&app, &run, &run_id, &executable, &worker, &["create", "--no-pub", "--platforms", &platform, "--project-name", &name, "--org", "dev.upskalelabs", "."]) {
            Ok(Some(0)) => {}
            Ok(code) => return ended("build", code),
            Err(error) => {
                say(&error);
                return ended("build", None);
            }
        }
        say("Adding your icon, name and signing…");
        let args = match prepare(&worker, &platform, &app_name) {
            Ok(args) => args,
            Err(error) => {
                say(&error);
                return ended("build", None);
            }
        };
        say("Getting packages…");
        match crate::flutter::step(&app, &run, &run_id, &executable, &worker, &["pub", "get"]) {
            Ok(Some(0)) => {}
            Ok(code) => return ended("build", code),
            Err(error) => {
                say(&error);
                return ended("build", None);
            }
        }
        say(if platform == "web" { "Building the website…" } else { "Building the Android app…" });
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        match crate::flutter::step(&app, &run, &run_id, &executable, &worker, &args) {
            Ok(code) => {
                if code == Some(0) {
                    let out = if platform == "web" { worker.join("build/web") } else { worker.join("build/app/outputs/bundle/release") };
                    say(&format!("Done: {}", out.display()));
                    let _ = app.opener().open_path(out.display().to_string(), None::<&str>);
                }
                ended("build", code)
            }
            Err(error) => {
                say(&error);
                ended("build", None)
            }
        }
    });
    Ok(folder.display().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_ids_are_plain() {
        assert!(valid_build_id("3f1c2b9e-0000-4000-8000-000000000000"));
        for bad in ["", "../x", "a/b", "a b"] {
            assert!(!valid_build_id(bad), "{bad}");
        }
    }

    #[test]
    fn the_page_is_named_and_coloured() {
        let html = brand_index_html("<head><title>x</title></head>", "Tip & Tap", Some("#00d2a6"));
        assert!(html.contains("<title>Tip &amp; Tap</title>"));
        assert!(html.contains("content=\"#00d2a6\""));
        assert!(!brand_index_html("<head></head>", "a", Some("red")).contains("theme-color"));
    }

    #[test]
    fn the_manifest_gets_permissions_and_the_name() {
        let xml = brand_manifest("<manifest>\n    <application android:label=\"app\">", "Tip \"Tap\"");
        assert!(xml.contains("android.permission.INTERNET"));
        assert!(xml.contains("android:label=\"Tip &quot;Tap&quot;\""));
    }

    #[test]
    fn gradle_is_signed_for_release() {
        let src = "plugins {}\n\nandroid {\n    defaultConfig {\n        applicationId = \"dev.upskalelabs.x\"\n    }\n\n    buildTypes {\n        release {\n            signingConfig = signingConfigs.getByName(\"debug\")\n        }\n    }\n}\n";
        let out = sign_gradle_kts(src, "com.tiptap.app").expect("signed");
        assert!(out.contains("applicationId = \"com.tiptap.app\""));
        assert!(out.contains("signingConfigs.getByName(\"release\")"));
        assert!(out.contains("create(\"release\")"));
        assert!(out.find("keystoreProperties = ").unwrap() < out.find("\nandroid {").unwrap());
        assert!(sign_gradle_kts("android {}", "x").is_none());
    }
}
