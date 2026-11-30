//! The app's own database: SQLite at `<app data>/console.db`. It holds
//! remembered UI (`storage` on the web side: periods, widths, trading hours
//! until the tenant API has them) and Studio's projects, one snapshot per
//! account. The web side is `src/platform/desktopStore.ts`.
//!
//! If the file can't be opened the app still starts, on an in-memory database
//! (nothing is kept between runs, and Studio says "Kept in this tab"), the
//! same "degraded, not down" rule the Go servers follow.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};

const MAX_KEY: usize = 200;
const MAX_VALUE: usize = 1024 * 1024;
/// Studio caps a project at 512 KB of sources and 50 revisions; this leaves
/// room for many projects without letting the webview fill the disk.
const MAX_SNAPSHOT: usize = 64 * 1024 * 1024;

/// Each entry upgrades the schema by one version (`PRAGMA user_version`).
const MIGRATIONS: &[&str] = &[
    "CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
     CREATE TABLE studio (
       account_id TEXT PRIMARY KEY,
       snapshot   TEXT NOT NULL,
       updated_at TEXT NOT NULL
     );",
];

pub struct Store {
    conn: Mutex<Connection>,
}

impl Store {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|error| error.to_string())?;
        }
        let conn = Connection::open(path).map_err(|error| error.to_string())?;
        conn.pragma_update(None, "journal_mode", "WAL").map_err(|error| error.to_string())?;
        Self::ready(conn)
    }

    pub fn in_memory() -> Self {
        let conn = Connection::open_in_memory().expect("an in-memory SQLite database");
        Self::ready(conn).expect("the in-memory schema")
    }

    fn ready(conn: Connection) -> Result<Self, String> {
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|error| error.to_string())?;
        let version = usize::try_from(version).map_err(|_| "the database's version isn't one this app knows".to_string())?;
        for (index, sql) in MIGRATIONS.iter().enumerate().skip(version) {
            conn.execute_batch(&format!("BEGIN; {sql} PRAGMA user_version = {}; COMMIT;", index + 1))
                .map_err(|error| format!("database migration {} failed: {error}", index + 1))?;
        }
        Ok(Self { conn: Mutex::new(conn) })
    }

    fn conn(&self) -> Result<std::sync::MutexGuard<'_, Connection>, String> {
        self.conn.lock().map_err(|_| "database lock poisoned".to_string())
    }

    pub fn load_all(&self) -> Result<BTreeMap<String, String>, String> {
        let conn = self.conn()?;
        let mut statement = conn.prepare("SELECT key, value FROM kv").map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))
            .map_err(|error| error.to_string())?;
        rows.collect::<Result<_, _>>().map_err(|error| error.to_string())
    }

    pub fn set(&self, key: &str, value: &str) -> Result<(), String> {
        if key.is_empty() || key.len() > MAX_KEY {
            return Err("a setting's name must be 1 to 200 characters".into());
        }
        if value.len() > MAX_VALUE {
            return Err(format!("{key}: a setting is limited to 1 MB"));
        }
        self.conn()?
            .execute(
                "INSERT INTO kv (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )
            .map(|_| ())
            .map_err(|error| error.to_string())
    }

    pub fn remove(&self, key: &str) -> Result<(), String> {
        self.conn()?
            .execute("DELETE FROM kv WHERE key = ?1", params![key])
            .map(|_| ())
            .map_err(|error| error.to_string())
    }

    pub fn studio_load(&self, account_id: &str) -> Result<Option<String>, String> {
        self.conn()?
            .query_row("SELECT snapshot FROM studio WHERE account_id = ?1", params![account_id], |row| row.get(0))
            .optional()
            .map_err(|error| error.to_string())
    }

    /// Every snapshot saved under another owner: the projects of the
    /// accounts this computer had when Studio needed a sign-in, for a
    /// device's own Studio to take in on its first run.
    pub fn studio_load_others(&self, account_id: &str) -> Result<Vec<String>, String> {
        let conn = self.conn()?;
        let mut query = conn
            .prepare("SELECT snapshot FROM studio WHERE account_id <> ?1 ORDER BY updated_at DESC")
            .map_err(|error| error.to_string())?;
        let rows = query
            .query_map(params![account_id], |row| row.get::<_, String>(0))
            .map_err(|error| error.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())
    }

    pub fn studio_save(&self, account_id: &str, snapshot: &str) -> Result<(), String> {
        if account_id.is_empty() || account_id.len() > MAX_KEY {
            return Err("not an account id".into());
        }
        if snapshot.len() > MAX_SNAPSHOT {
            return Err("Studio's projects are limited to 64 MB in all".into());
        }
        // The web side validates a snapshot's shape; this only refuses what
        // isn't JSON, so a bad write can't replace good data with garbage.
        serde_json::from_str::<serde_json::Value>(snapshot).map_err(|_| "a Studio snapshot must be JSON".to_string())?;
        self.conn()?
            .execute(
                "INSERT INTO studio (account_id, snapshot, updated_at) VALUES (?1, ?2, datetime('now'))
                 ON CONFLICT(account_id) DO UPDATE SET snapshot = excluded.snapshot, updated_at = excluded.updated_at",
                params![account_id, snapshot],
            )
            .map(|_| ())
            .map_err(|error| error.to_string())
    }
}

#[tauri::command]
pub fn store_load(store: tauri::State<'_, Store>) -> Result<BTreeMap<String, String>, String> {
    store.load_all()
}

// Like the keychain's, each change is heard by every window (`store-changed`).
#[tauri::command]
pub fn store_set(app: tauri::AppHandle, store: tauri::State<'_, Store>, key: String, value: String) -> Result<(), String> {
    store.set(&key, &value)?;
    let _ = tauri::Emitter::emit(&app, "store-changed", crate::secrets::Changed { key, value: Some(value) });
    Ok(())
}

#[tauri::command]
pub fn store_remove(app: tauri::AppHandle, store: tauri::State<'_, Store>, key: String) -> Result<(), String> {
    store.remove(&key)?;
    let _ = tauri::Emitter::emit(&app, "store-changed", crate::secrets::Changed { key, value: None });
    Ok(())
}

#[tauri::command]
pub fn studio_load(window: tauri::WebviewWindow, store: tauri::State<'_, Store>, account_id: String) -> Result<Option<String>, String> {
    crate::access::editor_window(&window)?;
    store.studio_load(&account_id)
}

#[tauri::command]
pub fn studio_load_others(window: tauri::WebviewWindow, store: tauri::State<'_, Store>, account_id: String) -> Result<Vec<String>, String> {
    crate::access::editor_window(&window)?;
    store.studio_load_others(&account_id)
}

#[tauri::command]
pub fn studio_save(window: tauri::WebviewWindow, store: tauri::State<'_, Store>, account_id: String, snapshot: String) -> Result<(), String> {
    crate::access::editor_window(&window)?;
    store.studio_save(&account_id, &snapshot)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_survive_reopening_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested").join("console.db");
        {
            let store = Store::open(&path).unwrap();
            store.set("upskale.rail", "collapsed").unwrap();
            store.set("upskale.rail", "open").unwrap();
            store.set("upskale.period", "7d").unwrap();
            store.remove("upskale.period").unwrap();
        }
        let store = Store::open(&path).unwrap();
        let all = store.load_all().unwrap();
        assert_eq!(all.get("upskale.rail").map(String::as_str), Some("open"));
        assert_eq!(all.len(), 1);
    }

    #[test]
    fn studio_snapshots_are_per_account() {
        let store = Store::in_memory();
        assert_eq!(store.studio_load("a").unwrap(), None);
        store.studio_save("a", r#"{"schemaVersion":1,"projects":[],"library":["x"]}"#).unwrap();
        store.studio_save("b", r#"{"schemaVersion":1,"projects":[],"library":[]}"#).unwrap();
        store.studio_save("a", r#"{"schemaVersion":1,"projects":[],"library":["y"]}"#).unwrap();
        assert!(store.studio_load("a").unwrap().unwrap().contains("\"y\""));
        assert!(store.studio_load("b").unwrap().unwrap().contains("\"library\":[]"));
        assert_eq!(store.studio_load_others("a").unwrap().len(), 1, "b's, not a's own");
    }

    #[test]
    fn bad_writes_are_refused_and_change_nothing() {
        let store = Store::in_memory();
        store.studio_save("a", r#"{"schemaVersion":1}"#).unwrap();
        assert!(store.studio_save("a", "not json").is_err());
        assert_eq!(store.studio_load("a").unwrap().as_deref(), Some(r#"{"schemaVersion":1}"#));
        assert!(store.set("", "x").is_err());
        assert!(store.set(&"k".repeat(201), "x").is_err());
        assert!(store.set("k", &"v".repeat(MAX_VALUE + 1)).is_err());
        assert!(store.load_all().unwrap().is_empty());
    }

    #[test]
    fn reopening_runs_no_migration_twice() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("console.db");
        Store::open(&path).unwrap().set("k", "v").unwrap();
        // Would fail ("table kv already exists") if the version weren't kept.
        let store = Store::open(&path).unwrap();
        assert_eq!(store.load_all().unwrap().get("k").map(String::as_str), Some("v"));
    }
}
