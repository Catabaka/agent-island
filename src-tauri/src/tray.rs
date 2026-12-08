//! System tray icon and menu (localised; relabelled live on language change).

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::i18n::{tr, Key, Lang, LANGS};
use crate::settings::{Settings, SettingsPatch};

pub const TRAY_ID: &str = "agent-island";
const LANG_PREFIX: &str = "lang:";

pub struct TrayHandles {
    pub toggle: MenuItem<Wry>,
    pub demo: CheckMenuItem<Wry>,
    pub auto_hide: CheckMenuItem<Wry>,
    pub dedupe: CheckMenuItem<Wry>,
    pub language: Submenu<Wry>,
    /// (stored preference value, item): "auto", "en", "zh-CN".
    pub languages: Vec<(String, CheckMenuItem<Wry>)>,
    pub recenter: MenuItem<Wry>,
    pub quit: MenuItem<Wry>,
}

impl TrayHandles {
    /// Syncs check marks and (re)labels every item in the current language.
    pub fn sync(&self, s: &Settings, island_visible: bool) {
        let lang = s.lang();
        let _ = self.demo.set_checked(s.demo);
        let _ = self.auto_hide.set_checked(s.auto_hide);
        let _ = self.dedupe.set_checked(s.dedupe_t3_claude);
        for (code, item) in &self.languages {
            let _ = item.set_checked(*code == s.language);
        }
        let _ = self.toggle.set_text(tr(
            lang,
            if island_visible { Key::HideIsland } else { Key::ShowIsland },
        ));
        let _ = self.demo.set_text(tr(lang, Key::Demo));
        let _ = self.auto_hide.set_text(tr(lang, Key::AutoHide));
        let _ = self.dedupe.set_text(tr(lang, Key::Dedupe));
        let _ = self.language.set_text(language_label(lang));
        if let Some((_, auto)) = self.languages.first() {
            let _ = auto.set_text(tr(lang, Key::FollowSystem));
        }
        let _ = self.recenter.set_text(tr(lang, Key::Recenter));
        let _ = self.quit.set_text(tr(lang, Key::Quit));
    }
}

/// "Language" in the current language, plus the English word so the menu is
/// findable even when set to a language the user can't read.
fn language_label(lang: Lang) -> String {
    match lang {
        Lang::En => tr(lang, Key::Language).to_string(),
        _ => format!("{} / Language", tr(lang, Key::Language)),
    }
}

pub fn build(app: &AppHandle, s: &Settings) -> tauri::Result<TrayHandles> {
    let lang = s.lang();
    let toggle = MenuItem::with_id(app, "toggle", tr(lang, Key::HideIsland), true, None::<&str>)?;
    let demo = CheckMenuItem::with_id(app, "demo", tr(lang, Key::Demo), true, s.demo, None::<&str>)?;
    let auto_hide =
        CheckMenuItem::with_id(app, "auto_hide", tr(lang, Key::AutoHide), true, s.auto_hide, None::<&str>)?;
    let dedupe = CheckMenuItem::with_id(
        app,
        "dedupe",
        tr(lang, Key::Dedupe),
        true,
        s.dedupe_t3_claude,
        None::<&str>,
    )?;

    let mut languages = vec![(
        "auto".to_string(),
        CheckMenuItem::with_id(
            app,
            format!("{LANG_PREFIX}auto"),
            tr(lang, Key::FollowSystem),
            true,
            s.language == "auto",
            None::<&str>,
        )?,
    )];
    for l in LANGS {
        languages.push((
            l.code().to_string(),
            CheckMenuItem::with_id(
                app,
                format!("{LANG_PREFIX}{}", l.code()),
                l.native_name(),
                true,
                s.language == l.code(),
                None::<&str>,
            )?,
        ));
    }
    let language = Submenu::with_id(app, "language", language_label(lang), true)?;
    language.append(&languages[0].1)?;
    language.append(&PredefinedMenuItem::separator(app)?)?;
    for (_, item) in &languages[1..] {
        language.append(item)?;
    }

    let recenter = MenuItem::with_id(app, "recenter", tr(lang, Key::Recenter), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", tr(lang, Key::Quit), true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &toggle,
            &PredefinedMenuItem::separator(app)?,
            &demo,
            &auto_hide,
            &dedupe,
            &language,
            &PredefinedMenuItem::separator(app)?,
            &recenter,
            &quit,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Agent Island")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| on_menu(app, event.id.as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_visibility(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(TrayHandles { toggle, demo, auto_hide, dedupe, language, languages, recenter, quit })
}

fn on_menu(app: &AppHandle, id: &str) {
    let state = app.state::<crate::AppState>();
    let current = state.settings.lock().unwrap().clone();
    let patch = match id {
        "toggle" => {
            toggle_visibility(app);
            return;
        }
        "demo" => SettingsPatch { demo: Some(!current.demo), ..Default::default() },
        "auto_hide" => SettingsPatch { auto_hide: Some(!current.auto_hide), ..Default::default() },
        "dedupe" => SettingsPatch {
            dedupe_t3_claude: Some(!current.dedupe_t3_claude),
            ..Default::default()
        },
        "recenter" => {
            if let Some(w) = app.get_webview_window("island") {
                crate::window::position_top_center(&w);
            }
            return;
        }
        "quit" => {
            app.exit(0);
            return;
        }
        other => match other.strip_prefix(LANG_PREFIX) {
            Some(code) => SettingsPatch { language: Some(code.to_string()), ..Default::default() },
            None => return,
        },
    };
    crate::apply_settings(app, patch);
}

pub fn toggle_visibility(app: &AppHandle) {
    let Some(w) = app.get_webview_window("island") else { return };
    let visible = w.is_visible().unwrap_or(true);
    if visible {
        let _ = w.hide();
    } else {
        crate::window::apply_win32_styles(&w);
        let _ = w.show();
    }
    let state = app.state::<crate::AppState>();
    let lang = state.settings.lock().unwrap().lang();
    let tray = state.tray.lock().unwrap();
    if let Some(t) = tray.as_ref() {
        let _ = t.toggle.set_text(tr(lang, if visible { Key::ShowIsland } else { Key::HideIsland }));
    }
}
