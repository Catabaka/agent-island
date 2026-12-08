//! Prints what Agent Island currently sees on this machine, using the same
//! read-only collectors as the app.
//!
//!     cargo run --example probe              # merged snapshot
//!     cargo run --example probe -- --all     # also include T3-launched Claude sessions
//!     cargo run --example probe -- --files   # raw parse of the newest Claude/Codex log

use agent_island_lib::settings::Settings;
use agent_island_lib::sources::files::{home_dir, recent_files};
use agent_island_lib::sources::{claude::ClaudeSource, codex::CodexSource, deepseek::DeepSeekSource};
use agent_island_lib::{aggregator::Aggregator, default_sources, webhook::WebhookStore};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let settings = Settings { dedupe_t3_claude: !args.iter().any(|a| a == "--all"), ..Default::default() };

    if args.iter().any(|a| a == "--files") {
        let home = home_dir();
        if let Some(f) = recent_files(&home.join(".claude").join("projects"), 1, "jsonl", 0, 1).first() {
            println!("claude newest: {}\n  {:?}\n", f.path.display(), ClaudeSource::parse_file(f, None));
        }
        if let Some(f) = recent_files(&home.join(".codex").join("sessions"), 3, "jsonl", 0, 1).first() {
            println!("codex newest: {}\n  {:?}\n", f.path.display(), CodexSource::parse_file(f, None));
        }
        if let Some(f) = recent_files(&home.join(".dsh").join("sessions"), 2, "zstd", 0, 1).first() {
            println!("deepseek newest: {}\n  {:?}\n", f.path.display(), DeepSeekSource::parse_zstd_file(f, None));
        }
    }

    let mut agg = Aggregator::new(default_sources(), WebhookStore::default());
    for s in agg.sources.iter_mut() {
        s.configure(&settings);
    }
    let _ = agg.tick(false);
    std::thread::sleep(std::time::Duration::from_millis(500));
    let snap = agg.tick(false);
    for s in &snap.sources {
        println!("[{:>11}] ok={} {}", s.kind.as_str(), s.ok, s.detail);
    }
    println!("--- {} agent(s)", snap.agents.len());
    for a in &snap.agents {
        let secs = (snap.generated_at - a.started_at) / 1000;
        println!(
            "{:<12} {:<8?} {:>5}s  {}  |  {}  ({})",
            a.kind.as_str(),
            a.status,
            secs,
            a.title,
            a.action,
            a.source
        );
    }
}
