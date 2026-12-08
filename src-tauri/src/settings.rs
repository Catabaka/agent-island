//! User settings, persisted as JSON in the app's own config directory
//! (`%APPDATA%\dev.agentisland.app\settings.json`). No agent config is touched.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Show four simulated agents instead of real data.
    pub demo: bool,
    /// Slide the island away when nothing is running.
    pub auto_hide: bool,
    /// Hide Claude Code sessions launched by T3 Code (T3 already reports them).
    pub dedupe_t3_claude: bool,
    pub webhook_port: u16,
    pub poll_interval_ms: u64,
    /// UI language preference: `"auto"` (follow the system), `"en"` or `"zh-CN"`.
    pub language: String,
    /// Detected OS display language (informational, filled at runtime, never persisted).
    #[serde(skip_deserializing, skip_serializing_if = "String::is_empty")]
    pub system_language: String,
    /// What the idle capsule shows: `"dots"`, `"clawd"`, `"kaomoji"` or `"text"`.
    /// (Auto-hide is the separate `auto_hide` flag and wins when it is on.)
    /// Called `idleMode` before v0.2; old settings files still load.
    #[serde(alias = "idleMode")]
    pub idle_style: String,
    /// Clawd's idle routine: clip ids it picks from between walks (see
    /// src/lib/clawdCatalog.ts). Empty = all built-in idle clips.
    pub clawd_idle_set: Vec<String>,
    /// Let Clawd walk around inside the idle capsule (otherwise it stays put).
    pub clawd_wander: bool,
    /// Clawd's working set: one clip per agent state; empty = built-in default.
    pub clawd_work: ClawdWork,
    /// Index into the built-in kaomoji presets (the UI wraps it).
    pub kaomoji_index: u32,
    /// Cycle through the kaomoji presets instead of showing one.
    pub kaomoji_rotate: bool,
    /// Custom idle line (also Clawd's optional caption); empty means "use the
    /// localized default" in text mode and "no caption" with Clawd.
    pub idle_text: String,
    /// Right-hand indicator while working: `"waveform"`, `"clawd"`, `"text"` or `"mascot"`.
    pub active_indicator: String,
    /// Custom status text/emoji; empty means "use the localized default".
    pub active_text: String,
}

pub const IDLE_STYLES: [&str; 4] = ["dots", "clawd", "kaomoji", "text"];
/// Upper bound on the idle set; the catalog has far fewer idle clips.
pub const CLAWD_SET_MAX: usize = 32;

/// Clip id per agent state. Ids are only shape-checked here; the UI falls
/// back to its default for ids it doesn't know (the catalog lives in the UI).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ClawdWork {
    pub running: String,
    pub thinking: String,
    pub waiting: String,
    pub done: String,
    pub error: String,
}

impl ClawdWork {
    fn normalize(&mut self) {
        for v in [&mut self.running, &mut self.thinking, &mut self.waiting, &mut self.done, &mut self.error] {
            if !is_clip_id(v) {
                v.clear();
            }
        }
    }
}

/// `[a-z0-9_]{1,32}`
pub fn is_clip_id(v: &str) -> bool {
    !v.is_empty() && v.len() <= 32 && v.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}
pub const ACTIVE_INDICATORS: [&str; 4] = ["waveform", "clawd", "text", "mascot"];
/// Maximum lengths in characters (Unicode scalar values).
pub const IDLE_TEXT_MAX: usize = 40;
pub const ACTIVE_TEXT_MAX: usize = 20;

impl Default for Settings {
    fn default() -> Self {
        Self {
            demo: false,
            auto_hide: false,
            dedupe_t3_claude: true,
            webhook_port: 47890,
            poll_interval_ms: 1500,
            language: "auto".into(),
            system_language: String::new(),
            idle_style: "dots".into(),
            clawd_idle_set: Vec::new(),
            clawd_wander: true,
            clawd_work: ClawdWork::default(),
            kaomoji_index: 0,
            kaomoji_rotate: false,
            idle_text: String::new(),
            active_indicator: "waveform".into(),
            active_text: String::new(),
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub demo: Option<bool>,
    pub auto_hide: Option<bool>,
    pub dedupe_t3_claude: Option<bool>,
    pub language: Option<String>,
    #[serde(alias = "idleMode")]
    pub idle_style: Option<String>,
    pub clawd_idle_set: Option<Vec<String>>,
    pub clawd_wander: Option<bool>,
    pub clawd_work: Option<ClawdWork>,
    pub kaomoji_index: Option<u32>,
    pub kaomoji_rotate: Option<bool>,
    pub idle_text: Option<String>,
    pub active_indicator: Option<String>,
    pub active_text: Option<String>,
}

impl Settings {
    /// Reads the settings file. Never fails: a missing or unreadable file
    /// gives the defaults, and a field with the wrong type falls back to its
    /// default without losing the other fields.
    pub fn load(path: &Path) -> Self {
        let raw = std::fs::read_to_string(path).ok();
        let value = raw.and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok());
        let mut s = value.map(Self::from_value_lenient).unwrap_or_default();
        s.poll_interval_ms = s.poll_interval_ms.clamp(500, 10_000);
        s.language = normalize_language(&s.language);
        s.normalize_appearance();
        s
    }

    /// Deserializes field by field: every field that parses on its own is kept.
    fn from_value_lenient(v: serde_json::Value) -> Self {
        use serde_json::Value;
        let Value::Object(fields) = v else { return Self::default() };
        if let Ok(s) = serde_json::from_value(Value::Object(fields.clone())) {
            return s;
        }
        let mut merged = match serde_json::to_value(Self::default()) {
            Ok(Value::Object(m)) => m,
            _ => return Self::default(),
        };
        for (k, val) in fields {
            // Legacy alias: `idleMode` is the old name of `idleStyle`.
            let key = if k == "idleMode" { "idleStyle".to_string() } else { k };
            let mut trial = merged.clone();
            trial.insert(key, val);
            if serde_json::from_value::<Self>(Value::Object(trial.clone())).is_ok() {
                merged = trial;
            }
        }
        serde_json::from_value(Value::Object(merged)).unwrap_or_default()
    }

    /// The language actually used for UI text.
    pub fn lang(&self) -> crate::i18n::Lang {
        crate::i18n::Lang::resolve(&self.language)
    }

    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let mut persisted = self.clone();
        persisted.system_language.clear();
        std::fs::write(path, serde_json::to_string_pretty(&persisted)?)
    }

    pub fn apply(&mut self, p: &SettingsPatch) {
        if let Some(v) = p.demo {
            self.demo = v;
        }
        if let Some(v) = p.auto_hide {
            self.auto_hide = v;
        }
        if let Some(v) = p.dedupe_t3_claude {
            self.dedupe_t3_claude = v;
        }
        if let Some(v) = &p.language {
            self.language = normalize_language(v);
        }
        if let Some(v) = &p.idle_style {
            self.idle_style = v.clone();
        }
        if let Some(v) = &p.clawd_idle_set {
            self.clawd_idle_set = v.clone();
        }
        if let Some(v) = p.clawd_wander {
            self.clawd_wander = v;
        }
        if let Some(v) = &p.clawd_work {
            self.clawd_work = v.clone();
        }
        if let Some(v) = p.kaomoji_index {
            self.kaomoji_index = v;
        }
        if let Some(v) = p.kaomoji_rotate {
            self.kaomoji_rotate = v;
        }
        if let Some(v) = &p.idle_text {
            self.idle_text = v.clone();
        }
        if let Some(v) = &p.active_indicator {
            self.active_indicator = v.clone();
        }
        if let Some(v) = &p.active_text {
            self.active_text = v.clone();
        }
        self.normalize_appearance();
    }

    /// Unknown modes fall back to the defaults; custom text is cleaned and capped,
    /// so a hand-edited settings.json can never break the layout.
    fn normalize_appearance(&mut self) {
        if !IDLE_STYLES.contains(&self.idle_style.as_str()) {
            self.idle_style = IDLE_STYLES[0].into();
        }
        let mut seen = std::collections::HashSet::new();
        self.clawd_idle_set.retain(|id| is_clip_id(id) && seen.insert(id.clone()));
        self.clawd_idle_set.truncate(CLAWD_SET_MAX);
        self.clawd_work.normalize();
        if !ACTIVE_INDICATORS.contains(&self.active_indicator.as_str()) {
            self.active_indicator = ACTIVE_INDICATORS[0].into();
        }
        self.kaomoji_index = self.kaomoji_index.min(999);
        self.idle_text = clean_text(&self.idle_text, IDLE_TEXT_MAX);
        self.active_text = clean_text(&self.active_text, ACTIVE_TEXT_MAX);
    }
}

/// One line of display text: control characters dropped, whitespace collapsed,
/// trimmed and hard-capped at `max` characters.
///
/// Whitespace is Unicode `White_Space` (`char::is_whitespace`); the UI's
/// `cleanText` uses the same set (checked exhaustively by both test suites
/// against `src/lib/whitespace.json`). The cut never leaves a trailing space,
/// so the function is idempotent.
pub fn clean_text(v: &str, max: usize) -> String {
    let no_ctrl: String = v.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let capped: String = no_ctrl.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(max).collect();
    capped.trim_end().to_string()
}

/// Maps any input to a stored preference: `"auto"` or a supported code.
pub fn normalize_language(v: &str) -> String {
    if v == "auto" {
        return v.to_string();
    }
    crate::i18n::Lang::parse(v)
        .map(|l| l.code().to_string())
        .unwrap_or_else(|| "auto".to_string())
}

pub fn settings_path(config_dir: PathBuf) -> PathBuf {
    config_dir.join("settings.json")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let p = settings_path(dir.path().join("cfg"));
        assert_eq!(Settings::load(&p), Settings::default());
        let mut s = Settings::default();
        s.apply(&SettingsPatch {
            demo: Some(true),
            auto_hide: Some(true),
            language: Some("zh".into()),
            ..Default::default()
        });
        s.system_language = "zh-CN".into();
        s.save(&p).unwrap();
        let loaded = Settings::load(&p);
        assert!(loaded.demo && loaded.auto_hide && loaded.dedupe_t3_claude);
        assert_eq!(loaded.language, "zh-CN");
        assert_eq!(loaded.system_language, "", "detected language must not be persisted");
        std::fs::write(&p, r#"{"demo":true,"pollIntervalMs":1}"#).unwrap();
        let partial = Settings::load(&p);
        assert!(partial.demo);
        assert_eq!(partial.webhook_port, 47890);
        assert_eq!(partial.poll_interval_ms, 500);
        assert_eq!(partial.language, "auto");
        std::fs::write(&p, r#"{"language":"fr-FR"}"#).unwrap();
        assert_eq!(Settings::load(&p).language, "auto");
    }

    #[test]
    fn appearance_defaults_patch_and_normalization() {
        let d = Settings::default();
        assert_eq!((d.idle_style.as_str(), d.active_indicator.as_str()), ("dots", "waveform"));
        assert!(d.clawd_idle_set.is_empty() && d.clawd_wander);
        assert_eq!(d.clawd_work, ClawdWork::default());

        let mut s = Settings::default();
        s.apply(&SettingsPatch {
            idle_style: Some("kaomoji".into()),
            kaomoji_index: Some(3),
            kaomoji_rotate: Some(true),
            idle_text: Some("  Stay\n  hungry \t✨ ".into()),
            active_indicator: Some("mascot".into()),
            active_text: Some("⚡ 搬砖中".into()),
            ..Default::default()
        });
        assert_eq!(s.idle_style, "kaomoji");
        assert_eq!(s.kaomoji_index, 3);
        assert!(s.kaomoji_rotate);
        assert_eq!(s.idle_text, "Stay hungry ✨");
        assert_eq!(s.active_indicator, "mascot");
        assert_eq!(s.active_text, "⚡ 搬砖中");

        // Unknown values fall back, long text is capped by characters (not bytes).
        s.apply(&SettingsPatch {
            idle_style: Some("gif".into()),
            active_indicator: Some("".into()),
            active_text: Some("搬".repeat(50)),
            ..Default::default()
        });
        assert_eq!(s.idle_style, "dots");
        assert_eq!(s.active_indicator, "waveform");
        assert_eq!(s.active_text.chars().count(), ACTIVE_TEXT_MAX);

        // Hand-edited files are normalized on load; older files get defaults.
        let dir = tempfile::tempdir().unwrap();
        let p = settings_path(dir.path().to_path_buf());
        std::fs::write(&p, r#"{"idleMode":"text","idleText":"x\u0007y","activeIndicator":"bogus"}"#).unwrap();
        let l = Settings::load(&p);
        assert_eq!((l.idle_style.as_str(), l.idle_text.as_str(), l.active_indicator.as_str()), ("text", "x y", "waveform"));
        std::fs::write(&p, r#"{"demo":true}"#).unwrap();
        assert_eq!(Settings::load(&p).idle_style, "dots");
    }

    #[test]
    fn clawd_sets_and_legacy_keys() {
        let dir = tempfile::tempdir().unwrap();
        let p = settings_path(dir.path().to_path_buf());
        // v0.1 used `idleMode`; v0.2's single `clawdIdle` choice is simply ignored.
        std::fs::write(&p, r#"{"idleMode":"kaomoji","clawdIdle":"coffee","activeIndicator":"clawd"}"#).unwrap();
        let mut s = Settings::load(&p);
        assert_eq!(s.idle_style, "kaomoji");
        assert_eq!(s.active_indicator, "clawd");
        assert!(s.clawd_idle_set.is_empty() && s.clawd_wander);

        s.apply(&SettingsPatch {
            idle_style: Some("clawd".into()),
            clawd_idle_set: Some(vec!["doze".into(), "tea".into(), "doze".into(), "Bad Id".into(), "../x".into()]),
            clawd_wander: Some(false),
            clawd_work: Some(ClawdWork { running: "keyboard_smash".into(), error: "<script>".into(), ..Default::default() }),
            ..Default::default()
        });
        assert_eq!(s.clawd_idle_set, vec!["doze", "tea"], "deduped, invalid ids dropped");
        assert!(!s.clawd_wander);
        assert_eq!(s.clawd_work.running, "keyboard_smash");
        assert_eq!(s.clawd_work.error, "", "invalid id falls back to the default");
        s.save(&p).unwrap();
        let raw = std::fs::read_to_string(&p).unwrap();
        assert!(raw.contains(r#""idleStyle": "clawd""#) && !raw.contains("idleMode") && !raw.contains("clawdIdle\""), "{raw}");
        assert!(raw.contains(r#""clawdIdleSet""#) && raw.contains(r#""running": "keyboard_smash""#), "{raw}");
        let back = Settings::load(&p);
        assert_eq!(back, s);

        // A patch from an older UI build still applies.
        let patch: SettingsPatch = serde_json::from_str(r#"{"idleMode":"text"}"#).unwrap();
        s.apply(&patch);
        assert_eq!(s.idle_style, "text");
    }
}
