//! Credentials in the OS keychain: the control-plane session
//! (`upskale.session`) and each instance's tenant token
//! (`upskale.tenant.<instanceId>`).
//!
//! One keychain entry per secret, rather than one blob: Windows' Credential
//! Manager caps an entry at 2,560 bytes, and a few tenant tokens would pass
//! that. A keychain can't list its own entries, so an index entry keeps the
//! names, and `secrets_load` reads them all at startup (the webview then
//! answers reads from memory: route guards need the session synchronously).
//!
//! Entries are filed under the app's identifier (`dev.upskalelabs.console`;
//! a test build has its own), as "<name>.<identifier>" in Credential Manager.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;

const INDEX: &str = "__index";

/// Where the secrets are kept: the OS keychain, or memory in tests.
pub trait Vault: Send + Sync {
    fn get(&self, name: &str) -> Result<Option<String>, String>;
    fn set(&self, name: &str, value: &str) -> Result<(), String>;
    fn delete(&self, name: &str) -> Result<(), String>;
}

pub struct KeyringVault {
    service: String,
}

impl KeyringVault {
    pub fn new(service: &str) -> Self {
        Self { service: service.to_string() }
    }

    fn entry(&self, name: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(&self.service, name).map_err(|error| error.to_string())
    }
}

impl Vault for KeyringVault {
    fn get(&self, name: &str) -> Result<Option<String>, String> {
        match self.entry(name)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    fn set(&self, name: &str, value: &str) -> Result<(), String> {
        self.entry(name)?.set_password(value).map_err(|error| error.to_string())
    }

    fn delete(&self, name: &str) -> Result<(), String> {
        match self.entry(name)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

/// The secrets and their index. Every change goes through one lock, so two
/// windows saving at once can't lose a name from the index.
pub struct Secrets {
    vault: Box<dyn Vault>,
    lock: Mutex<()>,
}

impl Secrets {
    pub fn new(vault: impl Vault + 'static) -> Self {
        Self { vault: Box::new(vault), lock: Mutex::new(()) }
    }

    fn names(&self) -> Result<BTreeSet<String>, String> {
        Ok(match self.vault.get(INDEX)? {
            // A damaged index reads as empty rather than locking the person
            // out of the app; they sign in again and it's rewritten.
            Some(json) => serde_json::from_str(&json).unwrap_or_default(),
            None => BTreeSet::new(),
        })
    }

    fn save_names(&self, names: &BTreeSet<String>) -> Result<(), String> {
        if names.is_empty() {
            return self.vault.delete(INDEX);
        }
        let json = serde_json::to_string(names).map_err(|error| error.to_string())?;
        self.vault.set(INDEX, &json)
    }

    /// Every secret by name. Names in the index whose entry has gone (deleted
    /// by hand in the OS) are left out.
    pub fn load(&self) -> Result<BTreeMap<String, String>, String> {
        let _guard = self.lock.lock().map_err(|_| "secrets lock poisoned".to_string())?;
        let mut found = BTreeMap::new();
        for name in self.names()? {
            if let Some(value) = self.vault.get(&name)? {
                found.insert(name, value);
            }
        }
        Ok(found)
    }

    pub fn set(&self, name: &str, value: &str) -> Result<(), String> {
        check_name(name)?;
        let _guard = self.lock.lock().map_err(|_| "secrets lock poisoned".to_string())?;
        self.vault.set(name, value)?;
        let mut names = self.names()?;
        if names.insert(name.to_string()) {
            self.save_names(&names)?;
        }
        Ok(())
    }

    pub fn remove(&self, name: &str) -> Result<(), String> {
        check_name(name)?;
        let _guard = self.lock.lock().map_err(|_| "secrets lock poisoned".to_string())?;
        self.vault.delete(name)?;
        let mut names = self.names()?;
        if names.remove(name) {
            self.save_names(&names)?;
        }
        Ok(())
    }
}

/// Only the app's own names: the webview can't read or overwrite the index,
/// or anything else filed under this service.
fn check_name(name: &str) -> Result<(), String> {
    if name.starts_with("upskale.") && name.len() <= 200 {
        Ok(())
    } else {
        Err(format!("not a secret this app keeps: {name}"))
    }
}

#[tauri::command]
pub fn secrets_load(window: tauri::WebviewWindow, secrets: tauri::State<'_, Secrets>) -> Result<BTreeMap<String, String>, String> {
    crate::access::editor_window(&window)?;
    secrets.load()
}

/// A change every window hears (`secret-changed`), so each one's copy in
/// memory stays the same as the keychain: sign out in one, signed out in all.
#[derive(Clone, serde::Serialize)]
pub struct Changed {
    pub key: String,
    pub value: Option<String>,
}

#[tauri::command]
pub fn secret_set(app: tauri::AppHandle, window: tauri::WebviewWindow, secrets: tauri::State<'_, Secrets>, name: String, value: String) -> Result<(), String> {
    crate::access::editor_window(&window)?;
    secrets.set(&name, &value)?;
    crate::access::emit_to_editors(&app, "secret-changed", Changed { key: name, value: Some(value) });
    Ok(())
}

#[tauri::command]
pub fn secret_remove(app: tauri::AppHandle, window: tauri::WebviewWindow, secrets: tauri::State<'_, Secrets>, name: String) -> Result<(), String> {
    crate::access::editor_window(&window)?;
    secrets.remove(&name)?;
    crate::access::emit_to_editors(&app, "secret-changed", Changed { key: name, value: None });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[derive(Default, Clone)]
    struct MemoryVault(Arc<Mutex<BTreeMap<String, String>>>);

    impl Vault for MemoryVault {
        fn get(&self, name: &str) -> Result<Option<String>, String> {
            Ok(self.0.lock().unwrap().get(name).cloned())
        }
        fn set(&self, name: &str, value: &str) -> Result<(), String> {
            self.0.lock().unwrap().insert(name.to_string(), value.to_string());
            Ok(())
        }
        fn delete(&self, name: &str) -> Result<(), String> {
            self.0.lock().unwrap().remove(name);
            Ok(())
        }
    }

    #[test]
    fn a_saved_secret_comes_back_on_the_next_load() {
        let vault = MemoryVault::default();
        let secrets = Secrets::new(vault.clone());
        secrets.set("upskale.session", "token-1").unwrap();
        secrets.set("upskale.tenant.abc", "tenant-1").unwrap();
        // A fresh start: a new Secrets over the same keychain.
        let loaded = Secrets::new(vault).load().unwrap();
        assert_eq!(loaded.get("upskale.session").map(String::as_str), Some("token-1"));
        assert_eq!(loaded.get("upskale.tenant.abc").map(String::as_str), Some("tenant-1"));
        assert_eq!(loaded.len(), 2, "the index itself is not a secret");
    }

    #[test]
    fn overwriting_keeps_one_name_and_removing_clears_it() {
        let vault = MemoryVault::default();
        let secrets = Secrets::new(vault.clone());
        secrets.set("upskale.session", "one").unwrap();
        secrets.set("upskale.session", "two").unwrap();
        assert_eq!(secrets.load().unwrap().get("upskale.session").map(String::as_str), Some("two"));
        secrets.remove("upskale.session").unwrap();
        assert!(secrets.load().unwrap().is_empty());
        assert!(vault.0.lock().unwrap().is_empty(), "no index left behind once nothing is kept");
    }

    #[test]
    fn an_entry_deleted_outside_the_app_is_skipped() {
        let vault = MemoryVault::default();
        let secrets = Secrets::new(vault.clone());
        secrets.set("upskale.session", "token").unwrap();
        secrets.set("upskale.tenant.abc", "tenant").unwrap();
        vault.0.lock().unwrap().remove("upskale.session");
        let loaded = secrets.load().unwrap();
        assert_eq!(loaded.keys().collect::<Vec<_>>(), vec!["upskale.tenant.abc"]);
    }

    #[test]
    fn a_damaged_index_reads_as_signed_out() {
        let vault = MemoryVault::default();
        vault.set(INDEX, "not json").unwrap();
        assert!(Secrets::new(vault).load().unwrap().is_empty());
    }

    #[test]
    fn the_webview_cannot_touch_other_names() {
        let secrets = Secrets::new(MemoryVault::default());
        assert!(secrets.set(INDEX, "[]").is_err());
        assert!(secrets.set("someone.elses", "x").is_err());
        assert!(secrets.remove(INDEX).is_err());
    }
}
