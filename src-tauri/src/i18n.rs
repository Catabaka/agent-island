//! Native-side localisation (tray menu + tray tooltip).
//! The webview UI has its own dictionaries in `src/i18n/`.
//!
//! Adding a language: add a `Lang` variant, its code in `Lang::code`/`parse`,
//! and one arm per key in `tr` — the exhaustive `match` makes a missing
//! translation a compile error.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum Lang {
    #[serde(rename = "en")]
    En,
    #[serde(rename = "zh-CN")]
    ZhCn,
}

/// Supported UI languages, in menu order. "auto" (follow the system) is the default preference.
pub const LANGS: [Lang; 2] = [Lang::En, Lang::ZhCn];

impl Lang {
    pub fn code(self) -> &'static str {
        match self {
            Lang::En => "en",
            Lang::ZhCn => "zh-CN",
        }
    }

    /// Native name, shown untranslated in the language menu.
    pub fn native_name(self) -> &'static str {
        match self {
            Lang::En => "English",
            Lang::ZhCn => "简体中文",
        }
    }

    /// Accepts BCP-47-ish tags: `zh`, `zh-CN`, `zh-Hans-CN`, `zh_TW`, `en-US` ...
    /// Every Chinese variant maps to Simplified Chinese until Traditional exists.
    pub fn parse(tag: &str) -> Option<Lang> {
        let t = tag.trim().to_ascii_lowercase().replace('_', "-");
        if t.starts_with("zh") {
            Some(Lang::ZhCn)
        } else if t.starts_with("en") {
            Some(Lang::En)
        } else {
            None
        }
    }

    /// Resolves a stored preference (`"auto"`, `"en"`, `"zh-CN"`) to a language.
    pub fn resolve(pref: &str) -> Lang {
        if pref == "auto" {
            system_lang()
        } else {
            Lang::parse(pref).unwrap_or_else(system_lang)
        }
    }
}

/// The OS display language, falling back to English.
pub fn system_lang() -> Lang {
    system_locale().as_deref().and_then(Lang::parse).unwrap_or(Lang::En)
}

/// The OS display language as a tag ("zh-CN", "en-US" ...), if it can be read.
pub fn system_locale() -> Option<String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Globalization::{GetUserDefaultUILanguage, LCIDToLocaleName};
        const LOCALE_NAME_MAX_LENGTH: usize = 85;
        let mut buf = [0u16; LOCALE_NAME_MAX_LENGTH];
        let n = unsafe {
            LCIDToLocaleName(
                GetUserDefaultUILanguage() as u32,
                buf.as_mut_ptr(),
                buf.len() as i32,
                0,
            )
        };
        if n > 1 {
            return Some(String::from_utf16_lossy(&buf[..(n - 1) as usize]));
        }
        None
    }
    #[cfg(not(windows))]
    {
        std::env::var("LANG").ok()
    }
}

#[derive(Debug, Clone, Copy)]
pub enum Key {
    HideIsland,
    ShowIsland,
    Demo,
    AutoHide,
    Dedupe,
    Language,
    FollowSystem,
    Recenter,
    Quit,
    TooltipIdle,
    TooltipOne,
    /// Contains `{n}`.
    TooltipMany,
}

pub fn tr(lang: Lang, key: Key) -> &'static str {
    use Key::*;
    match (lang, key) {
        (Lang::En, HideIsland) => "Hide island",
        (Lang::En, ShowIsland) => "Show island",
        (Lang::En, Demo) => "Demo mode (4 agents)",
        (Lang::En, AutoHide) => "Auto-hide when idle",
        (Lang::En, Dedupe) => "Merge T3-launched Claude sessions",
        (Lang::En, Language) => "Language",
        (Lang::En, FollowSystem) => "Follow system",
        (Lang::En, Recenter) => "Move to top center",
        (Lang::En, Quit) => "Quit Agent Island",
        (Lang::En, TooltipIdle) => "Agent Island · idle",
        (Lang::En, TooltipOne) => "Agent Island · 1 agent running",
        (Lang::En, TooltipMany) => "Agent Island · {n} agents running",

        (Lang::ZhCn, HideIsland) => "隐藏灵动岛",
        (Lang::ZhCn, ShowIsland) => "显示灵动岛",
        (Lang::ZhCn, Demo) => "演示模式（4 个 Agent）",
        (Lang::ZhCn, AutoHide) => "空闲时自动隐藏",
        (Lang::ZhCn, Dedupe) => "合并 T3 启动的 Claude 会话",
        (Lang::ZhCn, Language) => "语言",
        (Lang::ZhCn, FollowSystem) => "跟随系统",
        (Lang::ZhCn, Recenter) => "移回顶部居中",
        (Lang::ZhCn, Quit) => "退出 Agent Island",
        (Lang::ZhCn, TooltipIdle) => "Agent Island · 空闲",
        (Lang::ZhCn, TooltipOne) => "Agent Island · 1 个 Agent 运行中",
        (Lang::ZhCn, TooltipMany) => "Agent Island · {n} 个 Agent 运行中",
    }
}

pub fn tray_tooltip(lang: Lang, active: usize) -> String {
    match active {
        0 => tr(lang, Key::TooltipIdle).to_string(),
        1 => tr(lang, Key::TooltipOne).to_string(),
        n => tr(lang, Key::TooltipMany).replace("{n}", &n.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_tags() {
        assert_eq!(Lang::parse("zh-CN"), Some(Lang::ZhCn));
        assert_eq!(Lang::parse("zh_Hans_CN"), Some(Lang::ZhCn));
        assert_eq!(Lang::parse("zh-TW"), Some(Lang::ZhCn));
        assert_eq!(Lang::parse("en-US"), Some(Lang::En));
        assert_eq!(Lang::parse("ja-JP"), None);
    }

    #[test]
    fn resolve_explicit_and_fallback() {
        assert_eq!(Lang::resolve("en"), Lang::En);
        assert_eq!(Lang::resolve("zh-CN"), Lang::ZhCn);
        // Unknown preference falls back to the system language (some supported value).
        assert!(LANGS.contains(&Lang::resolve("klingon")));
        assert!(LANGS.contains(&Lang::resolve("auto")));
    }

    #[test]
    fn tooltip_plurals() {
        assert_eq!(tray_tooltip(Lang::En, 3), "Agent Island · 3 agents running");
        assert_eq!(tray_tooltip(Lang::ZhCn, 0), "Agent Island · 空闲");
        assert_eq!(tray_tooltip(Lang::ZhCn, 2), "Agent Island · 2 个 Agent 运行中");
    }

    #[test]
    fn system_locale_is_readable() {
        // Not asserting a value (depends on the machine), only that it doesn't panic.
        println!("system locale = {:?} -> {:?}", system_locale(), system_lang());
    }
}
