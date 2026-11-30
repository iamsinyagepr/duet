// No console window behind the app in release builds on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // First, before anything else: when the installer or an update runs the
    // app to set itself up, Velopack does its work here and may exit or
    // restart the process (src/updates.rs).
    velopack::VelopackApp::build().run();
    duet_studio_lib::run()
}
