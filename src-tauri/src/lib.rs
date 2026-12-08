//! Agent Island — a Dynamic-Island style monitor for parallel AI coding agents.

pub mod aggregator;
#[cfg(test)]
pub mod prop;
#[cfg(test)]
mod properties;
pub mod i18n;
pub mod model;
pub mod settings;
pub mod sources;
pub mod timeutil;
pub mod tray;
pub mod webhook;
pub mod window;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};

use aggregator::Aggregator;
use model::Snapshot;
use settings::{Settings, SettingsPatch};
use sources::files::home_dir;
use sources::Source;
use webhook::WebhookStore;
use window::HitRect;

pub struct AppState {
    pub settings: Mutex<Settings>,
    pub settings_path: PathBuf,
    pub snapshot: Arc<Mutex<Option<Snapshot>>>,
    pub hit: Arc<Mutex<Option<HitRect>>>,
    pub tray: Mutex<Option<tray::TrayHandles>>,
    pub webhook_status: Mutex<String>,
}

/// Builds the read-only collectors rooted at the user's home directory.
pub fn default_sources() -> Vec<Box<dyn Source>> {
    let home = home_dir();
    vec![
        Box::new(sources::claude::ClaudeSource::new(home.join(".claude").join("projects"))),
        Box::new(sources::codex::CodexSource::new(home.join(".codex"))),
        Box::new(sources::t3::T3Source::new(home.join(".t3"))),
        Box::new(sources::antigravity::AntigravitySource::new(&home.join(".gemini"))),
        Box::new(sources::deepseek::DeepSeekSource::new(&home.join(".dsh"))),
        Box::new(sources::zcode::ZCodeSource::new(&home.join(".zcode"))),
    ]
}

#[tauri::command]
fn get_snapshot(state: tauri::State<'_, AppState>) -> Option<Snapshot> {
    state.snapshot.lock().unwrap().clone()
}

#[tauri::command]
fn get_settings(state: tauri::State<'_, AppState>) -> Settings {
    state.settings.lock().unwrap().clone()
}

#[tauri::command]
fn update_settings(app: AppHandle, patch: SettingsPatch) -> Settings {
    apply_settings(&app, patch)
}

#[tauri::command]
fn get_webhook_status(state: tauri::State<'_, AppState>) -> String {
    state.webhook_status.lock().unwrap().clone()
}

#[tauri::command]
fn set_hit_region(state: tauri::State<'_, AppState>, rect: Option<HitRect>) {
    *state.hit.lock().unwrap() = rect;
}

/// Called by the UI when a text field gains/loses focus (see window.rs).
#[tauri::command]
fn set_keyboard_focus(window: tauri::WebviewWindow, enable: bool) {
    window::set_keyboard_focus(&window, enable);
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// Applies a settings change from the tray or the UI, persists it, syncs the
/// tray check marks and notifies the frontend.
pub fn apply_settings(app: &AppHandle, patch: SettingsPatch) -> Settings {
    let state = app.state::<AppState>();
    let s = {
        let mut s = state.settings.lock().unwrap();
        s.apply(&patch);
        s.clone()
    };
    if let Err(e) = s.save(&state.settings_path) {
        eprintln!("[agent-island] failed to save settings: {e}");
    }
    let visible = app
        .get_webview_window("island")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(true);
    if let Some(t) = state.tray.lock().unwrap().as_ref() {
        t.sync(&s, visible);
    }
    let _ = app.emit("island://settings", &s);
    s
}

fn spawn_poller(app: AppHandle, store: WebhookStore) {
    std::thread::Builder::new()
        .name("poller".into())
        .spawn(move || {
            let mut agg = Aggregator::new(default_sources(), store);
            // Only wake the WebView and the tray when something visible changed.
            let mut last: Option<Snapshot> = None;
            let mut last_tip = String::new();
            loop {
                let state = app.state::<AppState>();
                let settings = state.settings.lock().unwrap().clone();
                for src in agg.sources.iter_mut() {
                    src.configure(&settings);
                }
                let snap = agg.tick(settings.demo);
                let active = snap.agents.iter().filter(|a| a.status.is_active()).count();
                *state.snapshot.lock().unwrap() = Some(snap.clone());
                if !last.as_ref().is_some_and(|l| l.same_content(&snap)) {
                    let _ = app.emit("island://snapshot", &snap);
                    last = Some(snap);
                }
                let tip = i18n::tray_tooltip(settings.lang(), active);
                if tip != last_tip {
                    if let Some(tray) = app.tray_by_id(tray::TRAY_ID) {
                        let _ = tray.set_tooltip(Some(&tip));
                    }
                    last_tip = tip;
                }
                std::thread::sleep(Duration::from_millis(settings.poll_interval_ms));
            }
        })
        .expect("spawn poller");
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_snapshot,
            get_settings,
            update_settings,
            get_webhook_status,
            set_hit_region,
            set_keyboard_focus,
            quit_app
        ])
        .setup(|app| {
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| home_dir().join(".agent-island"));
            let settings_path = settings::settings_path(config_dir);
            let mut settings = Settings::load(&settings_path);
            settings.system_language = i18n::system_locale().unwrap_or_default();
            let snapshot = Arc::new(Mutex::new(None));
            let hit = Arc::new(Mutex::new(None));
            let store = WebhookStore::default();

            let webhook_status = match webhook::spawn_server(
                settings.webhook_port,
                store.clone(),
                snapshot.clone(),
            ) {
                Ok(()) => format!("listening on http://127.0.0.1:{}/api/event", settings.webhook_port),
                Err(e) => format!("webhook disabled: port {} unavailable ({e})", settings.webhook_port),
            };
            eprintln!("[agent-island] {webhook_status}");

            app.manage(AppState {
                settings: Mutex::new(settings.clone()),
                settings_path,
                snapshot,
                hit: hit.clone(),
                tray: Mutex::new(None),
                webhook_status: Mutex::new(webhook_status),
            });

            let handles = tray::build(app.handle(), &settings)?;
            *app.state::<AppState>().tray.lock().unwrap() = Some(handles);

            if let Some(win) = app.get_webview_window("island") {
                window::position_top_center(&win);
                window::apply_win32_styles(&win);
                let _ = win.set_ignore_cursor_events(true);
                let _ = win.show();
                window::spawn_hit_test_loop(win, hit);
            }

            spawn_poller(app.handle().clone(), store);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Agent Island");
}
