//! The person's own git, in a project's folder (desktop only). The web side
//! is `git` in `src/platform/desktop.ts`; the panel is SourceControlDialog.
//!
//! Studio holds no credentials and talks to no host itself: it runs `git`,
//! which signs in however it already does (a credential helper, SSH keys).
//! Arguments are built here, one by one, never through a shell. Only folders
//! the person chose (folders::Granted) are touched, and git never waits on a
//! prompt that nobody will see (GIT_TERMINAL_PROMPT=0). A pull only ever
//! fast-forwards: one that would need a merge is left to the person, in
//! their terminal or editor, rather than leaving the folder half-merged.

use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Serialize;
use tauri::{AppHandle, State, WebviewWindow};

use crate::access::editor_window;
use crate::flutter::safe_relative;
use crate::folders::Granted;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct GitChange {
    pub path: String,
    /// "M", "A", "D", "R", or "?" (not tracked yet).
    pub status: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct GitStatus {
    pub repo: bool,
    pub branch: Option<String>,
    pub remote: Option<String>,
    pub ahead: Option<u32>,
    pub behind: Option<u32>,
    pub changes: Vec<GitChange>,
}

fn git_command(folder: &Path) -> Command {
    let mut command = Command::new("git");
    command
        .current_dir(folder)
        .env("GIT_TERMINAL_PROMPT", "0")
        // Plain, untranslated output: what the status parser reads.
        .env("LC_ALL", "C")
        .env("GIT_OPTIONAL_LOCKS", "0");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // no console window
    }
    command
}

/// Runs git with these arguments in the folder: what it said, or (failing) its own words.
fn run(folder: &Path, args: &[&str]) -> Result<String, String> {
    let output = git_command(folder).args(args).output().map_err(|error| format!("Could not run git ({error}). Is it installed?"))?;
    let said = format!("{}{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr)).trim().to_string();
    if output.status.success() {
        Ok(said)
    } else {
        Err(if said.is_empty() { format!("git {} failed.", args.first().unwrap_or(&"")) } else { said })
    }
}

/// `## main...origin/main [ahead 1, behind 2]`: the branch, and how far it is from its upstream.
pub fn parse_branch(line: &str) -> (Option<String>, Option<u32>, Option<u32>) {
    let rest = line.trim_start_matches("## ").trim();
    if let Some(name) = rest.strip_prefix("No commits yet on ") {
        return (Some(name.trim().to_string()), None, None);
    }
    if rest.starts_with("HEAD (no branch)") {
        return (None, None, None);
    }
    let (names, counts) = match rest.split_once(" [") {
        Some((names, counts)) => (names, Some(counts.trim_end_matches(']'))),
        None => (rest, None),
    };
    let (branch, upstream) = match names.split_once("...") {
        Some((branch, upstream)) => (branch, Some(upstream)),
        None => (names, None),
    };
    if upstream.is_none() {
        return (Some(branch.to_string()), None, None);
    }
    let mut ahead = 0;
    let mut behind = 0;
    for part in counts.unwrap_or("").split(", ") {
        if let Some(n) = part.strip_prefix("ahead ") {
            ahead = n.parse().unwrap_or(0);
        } else if let Some(n) = part.strip_prefix("behind ") {
            behind = n.parse().unwrap_or(0);
        }
    }
    (Some(branch.to_string()), Some(ahead), Some(behind))
}

/// `git status --porcelain` lines (after the branch line) as changes.
pub fn parse_changes(lines: &[&str]) -> Vec<GitChange> {
    lines
        .iter()
        .filter(|line| line.len() > 3)
        .map(|line| {
            let code = &line[..2];
            let path = line[3..].rsplit(" -> ").next().unwrap_or(&line[3..]).trim_matches('"').to_string();
            let status = if code == "??" {
                "?"
            } else if code.contains('R') {
                "R"
            } else if code.contains('D') {
                "D"
            } else if code.contains('A') {
                "A"
            } else {
                "M"
            };
            GitChange { path, status: status.to_string() }
        })
        .collect()
}

/// A remote's address as git takes it: no option-like or blank addresses.
pub fn valid_remote(url: &str) -> bool {
    let url = url.trim();
    !url.is_empty() && url.len() <= 500 && !url.starts_with('-') && !url.chars().any(|c| c.is_whitespace() || c.is_control())
}

fn folder_for(app: &AppHandle, granted: &Granted, path: &str) -> Result<PathBuf, String> {
    granted.check(app, path)
}

#[tauri::command]
pub fn git_available() -> bool {
    git_command(Path::new(".")).arg("--version").output().map(|out| out.status.success()).unwrap_or(false)
}

#[tauri::command]
pub async fn git_status(app: AppHandle, window: WebviewWindow, granted: State<'_, Granted>, path: String) -> Result<GitStatus, String> {
    editor_window(&window)?;
    let folder = folder_for(&app, &granted, &path)?;
    if run(&folder, &["rev-parse", "--is-inside-work-tree"]).is_err() {
        return Ok(GitStatus { repo: false, branch: None, remote: None, ahead: None, behind: None, changes: vec![] });
    }
    let status = run(&folder, &["status", "--porcelain=v1", "--branch", "--untracked-files=all", "--", "."])?;
    let lines: Vec<&str> = status.lines().collect();
    let (branch, ahead, behind) = lines.first().map(|line| parse_branch(line)).unwrap_or((None, None, None));
    let remote = run(&folder, &["remote", "get-url", "origin"]).ok().filter(|url| !url.is_empty());
    Ok(GitStatus { repo: true, branch, remote, ahead, behind, changes: parse_changes(lines.get(1..).unwrap_or(&[])) })
}

#[tauri::command]
pub async fn git_diff(app: AppHandle, window: WebviewWindow, granted: State<'_, Granted>, path: String, file: String) -> Result<String, String> {
    editor_window(&window)?;
    let folder = folder_for(&app, &granted, &path)?;
    let relative = safe_relative(&file).ok_or("Not a file in this folder.")?;
    let tracked = run(&folder, &["ls-files", "--error-unmatch", "--", &file]).is_ok();
    if !tracked {
        // Not in git yet: all of it is new.
        return std::fs::read_to_string(folder.join(relative)).map_err(|error| error.to_string());
    }
    let has_head = run(&folder, &["rev-parse", "--verify", "HEAD"]).is_ok();
    run(&folder, &if has_head { vec!["diff", "HEAD", "--", &file] } else { vec!["diff", "--cached", "--", &file] })
}

#[tauri::command]
pub async fn git_init(app: AppHandle, window: WebviewWindow, granted: State<'_, Granted>, path: String) -> Result<String, String> {
    editor_window(&window)?;
    let folder = folder_for(&app, &granted, &path)?;
    let said = run(&folder, &["init"])?;
    // What a Duet project builds into, and duet dev's own folder, aren't sources.
    let ignore = folder.join(".gitignore");
    if !ignore.exists() {
        let _ = std::fs::write(&ignore, "dist/\n.duet/\nnode_modules/\n");
    }
    Ok(said)
}

#[tauri::command]
pub async fn git_set_remote(app: AppHandle, window: WebviewWindow, granted: State<'_, Granted>, path: String, url: String) -> Result<String, String> {
    editor_window(&window)?;
    let folder = folder_for(&app, &granted, &path)?;
    if !valid_remote(&url) {
        return Err("That isn't a remote address git takes (https://… or git@…).".into());
    }
    run(&folder, &["remote", "add", "origin", url.trim()])
}

#[tauri::command]
pub async fn git_commit(
    app: AppHandle,
    window: WebviewWindow,
    granted: State<'_, Granted>,
    path: String,
    message: String,
    paths: Vec<String>,
) -> Result<String, String> {
    editor_window(&window)?;
    let folder = folder_for(&app, &granted, &path)?;
    if message.trim().is_empty() || message.len() > 8 * 1024 {
        return Err("A commit needs a message.".into());
    }
    if paths.iter().any(|p| safe_relative(p).is_none()) {
        return Err("Refusing to commit a path outside the folder.".into());
    }
    let mut add = vec!["add", "--all", "--"];
    if paths.is_empty() {
        add.push(".");
    } else {
        add.extend(paths.iter().map(String::as_str));
    }
    run(&folder, &add)?;
    run(&folder, &["commit", "-m", message.trim()])
}

#[tauri::command]
pub async fn git_push(app: AppHandle, window: WebviewWindow, granted: State<'_, Granted>, path: String) -> Result<String, String> {
    editor_window(&window)?;
    let folder = folder_for(&app, &granted, &path)?;
    match run(&folder, &["push"]) {
        // A branch's first push: it goes to origin under its own name, and tracks it from then on.
        Err(said) if said.contains("no upstream branch") => run(&folder, &["push", "--set-upstream", "origin", "HEAD"]),
        other => other,
    }
}

#[tauri::command]
pub async fn git_pull(app: AppHandle, window: WebviewWindow, granted: State<'_, Granted>, path: String) -> Result<String, String> {
    editor_window(&window)?;
    let folder = folder_for(&app, &granted, &path)?;
    run(&folder, &["pull", "--ff-only"]).map_err(|said| {
        if said.contains("Not possible to fast-forward") || said.contains("diverged") {
            format!("{said}\n\nThe branch and this folder both have new commits. Merge or rebase them in your terminal (Open in terminal), then reload the project from its folder.")
        } else {
            said
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_branch_line_says_how_far_from_upstream() {
        assert_eq!(parse_branch("## main...origin/main [ahead 2, behind 1]"), (Some("main".into()), Some(2), Some(1)));
        assert_eq!(parse_branch("## main...origin/main"), (Some("main".into()), Some(0), Some(0)));
        assert_eq!(parse_branch("## main"), (Some("main".into()), None, None));
        assert_eq!(parse_branch("## No commits yet on main"), (Some("main".into()), None, None));
        assert_eq!(parse_branch("## HEAD (no branch)"), (None, None, None));
    }

    #[test]
    fn changes_read_as_one_letter_each() {
        let changes = parse_changes(&[" M pages/home.duet", "?? components/Card.duet", " D old.duet", "R  a.duet -> b.duet", "A  lib.duet"]);
        let got: Vec<(String, String)> = changes.into_iter().map(|c| (c.status, c.path)).collect();
        assert_eq!(
            got,
            vec![
                ("M".into(), "pages/home.duet".into()),
                ("?".into(), "components/Card.duet".into()),
                ("D".into(), "old.duet".into()),
                ("R".into(), "b.duet".into()),
                ("A".into(), "lib.duet".into()),
            ]
        );
    }

    #[test]
    fn remotes_are_addresses_not_options() {
        assert!(valid_remote("https://github.com/you/site.git"));
        assert!(valid_remote("git@github.com:you/site.git"));
        for bad in ["", "--upload-pack=x", "a b", "x\ny"] {
            assert!(!valid_remote(bad), "{bad:?}");
        }
    }

    #[test]
    fn a_real_repository_commits_with_the_persons_git() {
        if !git_available() {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        run(root, &["init", "-q"]).unwrap();
        run(root, &["config", "user.email", "studio@example.com"]).unwrap();
        run(root, &["config", "user.name", "Studio test"]).unwrap();
        std::fs::write(root.join("duet.json"), "{}").unwrap();
        let status = run(root, &["status", "--porcelain=v1", "--branch", "--untracked-files=all"]).unwrap();
        let lines: Vec<&str> = status.lines().collect();
        assert_eq!(parse_changes(&lines[1..]), vec![GitChange { path: "duet.json".into(), status: "?".into() }]);
        run(root, &["add", "--all", "--", "."]).unwrap();
        run(root, &["commit", "-q", "-m", "First"]).unwrap();
        assert_eq!(run(root, &["log", "--format=%s"]).unwrap(), "First");
    }
}
