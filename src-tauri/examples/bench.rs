//! Times one poll tick on this machine with the real read-only collectors.
//!
//!     cargo run --release --example bench            # 200 warm ticks
//!     cargo run --release --example bench -- 1000

use std::time::Instant;

use agent_island_lib::settings::Settings;
use agent_island_lib::{aggregator::Aggregator, default_sources, webhook::WebhookStore};

fn main() {
    let n: usize = std::env::args().nth(1).and_then(|a| a.parse().ok()).unwrap_or(200);
    let settings = Settings::default();
    let mut agg = Aggregator::new(default_sources(), WebhookStore::default());
    for s in agg.sources.iter_mut() {
        s.configure(&settings);
    }
    let t = Instant::now();
    let snap = agg.tick(false);
    println!("cold tick: {:.2} ms ({} agents)", t.elapsed().as_secs_f64() * 1e3, snap.agents.len());

    // Per-source split of a warm tick.
    for src in agg.sources.iter_mut() {
        let t = Instant::now();
        let r = src.collect(agent_island_lib::timeutil::now_ms());
        println!(
            "  {:>11}: {:>7.3} ms ({})",
            src.kind().as_str(),
            t.elapsed().as_secs_f64() * 1e3,
            r.map(|v| format!("{} sessions", v.len())).unwrap_or_else(|e| e)
        );
    }

    let mut samples = Vec::with_capacity(n);
    for _ in 0..n {
        let t = Instant::now();
        std::hint::black_box(agg.tick(false));
        samples.push(t.elapsed().as_secs_f64() * 1e3);
    }
    samples.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let pct = |p: f64| samples[((samples.len() - 1) as f64 * p) as usize];
    println!(
        "warm tick over {n}: p50 {:.3} ms  p90 {:.3} ms  p99 {:.3} ms  max {:.3} ms",
        pct(0.5),
        pct(0.9),
        pct(0.99),
        samples[samples.len() - 1]
    );
}
