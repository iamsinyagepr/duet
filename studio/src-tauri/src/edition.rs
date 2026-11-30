//! Which desktop app this is: Duet Studio. The name and the releases repo can
//! be set at compile time (DUET_STUDIO_APP_NAME, DUET_STUDIO_RELEASES_REPO)
//! for a test build that must not update from the real one.

/// The app's name, wherever the shell shows one (windows, pages it serves).
pub const APP_NAME: &str = match option_env!("DUET_STUDIO_APP_NAME") {
    Some(name) => name,
    None => "Duet Studio",
};

/// Where this app's releases are published: a public repo of installers and
/// update packages. Studio's own, as it was when it shipped as Upskale
/// Studio, so installed copies keep updating.
pub const RELEASES: &str = match option_env!("DUET_STUDIO_RELEASES_REPO") {
    Some(repo) => repo,
    None => "https://github.com/iamsinyagepr/studio-desktop",
};
