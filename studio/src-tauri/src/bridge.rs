//! Studio's live tools' bridge (desktop only). A Studio session's MCP server
//! (the bundled `upskale-studio studio-mcp`) asks the editor that has the
//! project open what's selected, or to select or open something: it sends
//! each call over a local socket (127.0.0.1, with a token only this run
//! knows) to this bridge, which hands it to that window as
//! `studio-tool-call`. The editor answers with `studio_tool_result`.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State, WebviewWindow};

use crate::access::editor_window;

/// How long a tool call may wait for the editor.
const CALL_TIMEOUT: Duration = Duration::from_secs(10 * 60);
/// The most a tool call or its answer may be.
const MAX_MESSAGE: u64 = 1024 * 1024;
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ToolReply {
    pub ok: bool,
    pub content: String,
}

#[derive(Deserialize)]
struct ToolRequest {
    token: String,
    name: String,
    #[serde(default)]
    input: serde_json::Value,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ToolCall {
    call_id: String,
    name: String,
    input: serde_json::Value,
}

struct Running {
    port: u16,
    token: String,
}

/// The bridge: its socket once started, the window answering its calls, and
/// the calls waiting for an answer.
pub struct Bridge {
    running: Mutex<Option<Running>>,
    window: Arc<Mutex<Option<String>>>,
    pending: Arc<Mutex<HashMap<String, Sender<ToolReply>>>>,
    /// The event a call goes to the window as, and what to call that window in a refusal.
    event: &'static str,
    who: &'static str,
}

/// Studio's bridge.
pub struct StudioBridge(pub Bridge);

impl Default for StudioBridge {
    fn default() -> Self {
        Self(Bridge::new("studio-tool-call", "Studio"))
    }
}
fn new_token() -> Result<String, String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|error| error.to_string())?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

/// A tool name: lowercase words and underscores: lowercase words and underscores.
pub fn valid_tool_name(name: &str) -> bool {
    !name.is_empty() && name.len() <= 64 && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

/// Reads one line, of at most MAX_MESSAGE bytes.
fn read_line(stream: &TcpStream) -> Option<String> {
    let mut line = String::new();
    BufReader::new(stream.take(MAX_MESSAGE)).read_line(&mut line).ok()?;
    Some(line)
}

fn reply(mut stream: &TcpStream, answer: &ToolReply) {
    if let Ok(text) = serde_json::to_string(answer) {
        let _ = stream.write_all(text.as_bytes());
        let _ = stream.write_all(b"\n");
    }
}

/// One connection from the MCP server: one call, one answer.
fn serve(app: &AppHandle, stream: TcpStream, token: &str, window: &Mutex<Option<String>>, pending: &Mutex<HashMap<String, Sender<ToolReply>>>, event: &str, who: &str) {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let refuse = |content: &str| reply(&stream, &ToolReply { ok: false, content: content.into() });
    let Some(line) = read_line(&stream) else { return };
    let Ok(request) = serde_json::from_str::<ToolRequest>(&line) else { return refuse("Not a tool call.") };
    if request.token != token {
        return refuse("Not this app's session.");
    }
    if !valid_tool_name(&request.name) {
        return refuse(&format!("Not a tool {} has.", who.to_lowercase()));
    }
    let Some(label) = window.lock().ok().and_then(|label| label.clone()) else {
        return refuse(&format!("{who} isn't open."));
    };
    let call_id = format!("call-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let (send, receive) = mpsc::channel();
    if let Ok(mut waiting) = pending.lock() {
        waiting.insert(call_id.clone(), send);
    }
    let call = ToolCall { call_id: call_id.clone(), name: request.name, input: request.input };
    if app.emit_to(label.as_str(), event, call).is_err() {
        if let Ok(mut waiting) = pending.lock() {
            waiting.remove(&call_id);
        }
        return refuse(&format!("{who} couldn't be reached."));
    }
    let answer = receive
        .recv_timeout(CALL_TIMEOUT)
        .unwrap_or_else(|_| ToolReply { ok: false, content: format!("No answer from {} in time.", who.to_lowercase()) });
    if let Ok(mut waiting) = pending.lock() {
        waiting.remove(&call_id);
    }
    reply(&stream, &answer);
}

impl Bridge {
    pub fn new(event: &'static str, who: &'static str) -> Self {
        Self { running: Mutex::new(None), window: Arc::new(Mutex::new(None)), pending: Arc::new(Mutex::new(HashMap::new())), event, who }
    }

    /// Which window answers the calls: the one that last prepared a session.
    pub fn answer_in(&self, label: &str) -> Result<(), String> {
        *self.window.lock().map_err(|_| "The bridge is unavailable.")? = Some(label.to_string());
        Ok(())
    }

    /// Hands a window's answer to the call waiting for it.
    pub fn answer(&self, call_id: &str, ok: bool, content: String) -> Result<(), String> {
        let send = self.pending.lock().map_err(|_| "The bridge is unavailable.")?.remove(call_id);
        if let Some(send) = send {
            let content: String = content.chars().take(MAX_MESSAGE as usize / 2).collect();
            let _ = send.send(ToolReply { ok, content });
        }
        Ok(())
    }

    /// The bridge's port and token, starting it the first time.
    pub fn ensure(&self, app: &AppHandle) -> Result<(u16, String), String> {
        let mut running = self.running.lock().map_err(|_| "The bridge is unavailable.")?;
        if let Some(open) = running.as_ref() {
            return Ok((open.port, open.token.clone()));
        }
        let listener = TcpListener::bind("127.0.0.1:0").map_err(|error| format!("Could not open Studio's bridge: {error}"))?;
        let port = listener.local_addr().map_err(|error| error.to_string())?.port();
        let token = new_token()?;
        let (app, secret, window, pending, event, who) = (app.clone(), token.clone(), self.window.clone(), self.pending.clone(), self.event, self.who);
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (app, secret, window, pending) = (app.clone(), secret.clone(), window.clone(), pending.clone());
                thread::spawn(move || serve(&app, stream, &secret, &window, &pending, event, who));
            }
        });
        *running = Some(Running { port, token: token.clone() });
        Ok((port, token))
    }
}

/// Studio's answer to one of its sessions' live tool calls (selection, select, open).
#[tauri::command]
pub fn studio_tool_result(window: WebviewWindow, bridge: State<'_, StudioBridge>, call_id: String, ok: bool, content: String) -> Result<(), String> {
    editor_window(&window)?;
    bridge.0.answer(&call_id, ok, content)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tool_names_are_plain() {
        for good in ["selection", "select", "open", "a1"] {
            assert!(valid_tool_name(good), "{good}");
        }
        for bad in ["", "List", "list-stores", "x y", "a;b", &"a".repeat(65)] {
            assert!(!valid_tool_name(bad), "{bad}");
        }
    }
}
