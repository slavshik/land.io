//! Many headless players against a running server, for capacity checks:
//!
//! ```sh
//! cargo run --release -p paper-io-server &          # the server
//! cargo run --release -p paper-io-server --example loadtest -- ws://127.0.0.1:8787/play 100 30
//! ```
//!
//! Arguments: server URL, players (default 100), seconds (default 30). Each
//! player says hello as a guest, steers somewhere new every second, respawns
//! when it dies and decodes every frame. At the end it prints what a client
//! received and what the server's `/metrics` says a room tick costs.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures_util::{SinkExt, StreamExt};
use paper_io_server::wire::{self, State};
use tokio_tungstenite::tungstenite::Message;

#[derive(Default)]
struct Totals {
    bytes: AtomicU64,
    frames: AtomicU64,
    failed: AtomicU64,
    bad_frames: AtomicU64,
}

#[tokio::main]
async fn main() {
    let mut args = std::env::args().skip(1);
    let url = args.next().unwrap_or_else(|| "ws://127.0.0.1:8787/play".into());
    let players: usize = args.next().and_then(|a| a.parse().ok()).unwrap_or(100);
    let secs: u64 = args.next().and_then(|a| a.parse().ok()).unwrap_or(30);
    let totals = Arc::new(Totals::default());
    let until = Instant::now() + Duration::from_secs(secs);

    let mut tasks = Vec::new();
    for i in 0..players {
        let (url, totals) = (url.clone(), totals.clone());
        tasks.push(tokio::spawn(async move { player(i, &url, until, &totals).await }));
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    for t in tasks {
        let _ = t.await;
    }

    let bytes = totals.bytes.load(Ordering::Relaxed);
    let frames = totals.frames.load(Ordering::Relaxed);
    let ok = players as u64 - totals.failed.load(Ordering::Relaxed);
    println!("players connected: {ok}/{players}");
    println!("bad frames: {}", totals.bad_frames.load(Ordering::Relaxed));
    if let (Some(b), Some(f)) = (bytes.checked_div(ok * secs), frames.checked_div(ok * secs)) {
        println!("per player: {b} B/s, {f} frames/s");
    }
    let metrics = url.replace("ws://", "http://").replace("wss://", "https://").replace("/play", "/metrics");
    match reqwest::get(&metrics).await {
        Ok(r) => println!("{}", r.text().await.unwrap_or_default()),
        Err(e) => println!("no metrics: {e}"),
    }
}

async fn player(i: usize, url: &str, until: Instant, totals: &Totals) {
    let Ok((mut ws, _)) = tokio_tungstenite::connect_async(url).await else {
        totals.failed.fetch_add(1, Ordering::Relaxed);
        return;
    };
    let hello = serde_json::json!({ "t": "hello", "v": 1, "name": format!("load{i}"), "color": 0x888888 });
    if ws.send(Message::Text(hello.to_string().into())).await.is_err() {
        totals.failed.fetch_add(1, Ordering::Relaxed);
        return;
    }
    let mut state = State::default();
    let mut turn = tokio::time::interval(Duration::from_secs(1));
    let mut angle = i as f32;
    loop {
        tokio::select! {
            _ = tokio::time::sleep_until(until.into()) => break,
            _ = turn.tick() => {
                angle += 1.3;
                let steer = serde_json::json!({ "t": "in", "a": angle });
                let _ = ws.send(Message::Text(steer.to_string().into())).await;
                let _ = ws.send(Message::Text(r#"{"t":"respawn"}"#.into())).await;
            }
            msg = ws.next() => match msg {
                Some(Ok(Message::Binary(b))) => {
                    totals.bytes.fetch_add(b.len() as u64, Ordering::Relaxed);
                    totals.frames.fetch_add(1, Ordering::Relaxed);
                    if wire::decode(&mut state, &b).is_err() {
                        totals.bad_frames.fetch_add(1, Ordering::Relaxed);
                    }
                }
                Some(Ok(_)) => {}
                _ => break,
            }
        }
    }
}
