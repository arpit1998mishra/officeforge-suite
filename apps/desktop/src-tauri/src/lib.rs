//! OfficeForge Suite - desktop shell
//! Designed and built by Arpit Mishra - https://arpitmishra.online
//!
//! The window loads the same React app as the website. This shell adds native
//! dialogs, file access, updates, and starts the local conversion engine
//! (the "sidecar") so files are processed on this computer.

use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::sync::Mutex;

use tauri::{Manager, RunEvent};
use tauri_plugin_shell::{process::CommandChild, ShellExt};

/// Port the sidecar listens on. Must match SIDECAR_ENDPOINT in runtimeBridge.ts.
const ENGINE_PORT: &str = "47600";

/// The running conversion engine, kept so it can be stopped when the app exits.
struct Engine(Mutex<Option<CommandChild>>);

/// Secret shared between this window and the engine for one run of the app.
struct EngineToken(String);

/// 128 bits of randomness from the operating system, as hex.
/// `RandomState` is seeded by the OS for every instance, so no extra crate is needed.
fn random_token() -> String {
    (0..2)
        .map(|i| {
            let mut hasher = RandomState::new().build_hasher();
            hasher.write_u64(i);
            hasher.write_u32(std::process::id());
            format!("{:016x}", hasher.finish())
        })
        .collect()
}

/// Lets the window read the token so it can talk to the engine.
#[tauri::command]
fn engine_token(token: tauri::State<'_, EngineToken>) -> String {
    token.0.clone()
}

fn start_engine(app: &tauri::AppHandle) {
    let command = match app.shell().sidecar("officeforge-engine") {
        Ok(command) => command,
        Err(err) => {
            eprintln!("OfficeForge: conversion engine not bundled: {err}");
            return;
        }
    };
    let spawned = command
        .env("OFFICEFORGE_PORT", ENGINE_PORT)
        .env("OFFICEFORGE_TOKEN", app.state::<EngineToken>().0.clone())
        // No upload limit on the desktop: nothing leaves the machine.
        .env("OFFICEFORGE_MAX_MB", "0")
        .spawn();
    match spawned {
        Ok((mut events, child)) => {
            // Drain the engine's output so its pipe never fills up.
            tauri::async_runtime::spawn(async move { while events.recv().await.is_some() {} });
            if let Ok(mut slot) = app.state::<Engine>().0.lock() {
                *slot = Some(child);
            }
        }
        Err(err) => eprintln!("OfficeForge: could not start the conversion engine: {err}"),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Engine(Mutex::new(None)))
        .manage(EngineToken(random_token()))
        .invoke_handler(tauri::generate_handler![engine_token])
        .setup(|app| {
            start_engine(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while starting OfficeForge Suite");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Ok(mut slot) = handle.state::<Engine>().0.lock() {
                if let Some(child) = slot.take() {
                    let _ = child.kill();
                }
            }
        }
    });
}
