//! HTTP and WebSocket: `/play` for the game, `/healthz` for load balancers
//! and the client's region ping, `/metrics` for Prometheus-style scraping.

use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::http::header;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use tokio::sync::mpsc;

use crate::auth::{Auth, AuthError};
use crate::lobby::Lobby;
use crate::protocol::{ClientMsg, ServerMsg, PROTOCOL};
use crate::room::{Cmd, JoinError, Joiner, Out, OUT_QUEUE};
use crate::store::Record;

/// A connection that has not said hello in this long is closed.
const HELLO_TIMEOUT: Duration = Duration::from_secs(10);
/// Client messages are small; anything bigger is not ours.
const MAX_MESSAGE: usize = 4096;

pub struct App {
    pub lobby: Lobby,
    pub auth: Auth,
    pub region: String,
}

pub fn router(app: Arc<App>) -> Router {
    Router::new()
        .route("/play", get(play))
        .route("/healthz", get(healthz))
        .route("/metrics", get(metrics))
        .with_state(app)
}

async fn healthz(State(app): State<Arc<App>>) -> impl IntoResponse {
    let (rooms, players) = app.lobby.stats();
    (
        // The client pings every region's `/healthz` from the page.
        [(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"), (header::CACHE_CONTROL, "no-store")],
        Json(serde_json::json!({ "ok": true, "region": app.region, "rooms": rooms, "players": players, "v": PROTOCOL })),
    )
}

async fn metrics(State(app): State<Arc<App>>) -> String {
    let (rooms, players) = app.lobby.stats();
    let tick = app.lobby.max_tick_us();
    format!("landio_rooms {rooms}\nlandio_players {players}\nlandio_tick_us_max {tick}\n")
}

async fn play(ws: WebSocketUpgrade, State(app): State<Arc<App>>) -> impl IntoResponse {
    ws.max_message_size(MAX_MESSAGE).on_upgrade(move |socket| connection(socket, app))
}

fn text(msg: &ServerMsg) -> Message {
    Message::Text(serde_json::to_string(msg).unwrap_or_default().into())
}

fn error(code: &str) -> Message {
    text(&ServerMsg::Error { code: code.to_string() })
}

async fn connection(socket: WebSocket, app: Arc<App>) {
    let (mut sink, mut stream) = socket.split();

    let hello = tokio::time::timeout(HELLO_TIMEOUT, stream.next()).await;
    let Ok(Some(Ok(Message::Text(first)))) = hello else { return };
    let Ok(ClientMsg::Hello { v, token, name, color, resume }) = serde_json::from_str::<ClientMsg>(&first) else {
        let _ = sink.send(error("hello")).await;
        return;
    };
    if v != PROTOCOL {
        let _ = sink.send(error("version")).await;
        return;
    }
    let player = match app.auth.verify(token.as_deref()).await {
        Ok(p) => p,
        Err(AuthError::Unavailable) => {
            let _ = sink.send(error("auth-unavailable")).await;
            return;
        }
        Err(_) => {
            let _ = sink.send(error("auth")).await;
            return;
        }
    };

    let (out, mut outbox) = mpsc::channel::<Out>(OUT_QUEUE);
    let joined = match resume {
        Some(r) => app.lobby.resume(r, player.uid.clone(), out.clone()).await,
        None => {
            let season = crate::meta::season_at(unix_now());
            let record: Record = app.lobby.store().load(&player.uid).await.in_season(season);
            app.lobby.join(Joiner { player, name, color, record }, out.clone()).await
        }
    };
    let (room, seat) = match joined {
        Ok(j) => j,
        Err(JoinError::NoSeat) => {
            let _ = sink.send(error("no-seat")).await;
            return;
        }
        Err(JoinError::Full) => {
            let _ = sink.send(error("full")).await;
            return;
        }
    };

    // The room writes through `out`; this task owns the socket's sink.
    let writer = tokio::spawn(async move {
        while let Some(m) = outbox.recv().await {
            let msg = match m {
                Out::Binary(b) => Message::Binary(b),
                Out::Text(t) => Message::Text(t.into()),
            };
            if sink.send(msg).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });

    while let Some(Ok(msg)) = stream.next().await {
        let Message::Text(t) = msg else {
            if matches!(msg, Message::Close(_)) {
                break;
            }
            continue;
        };
        match serde_json::from_str::<ClientMsg>(&t) {
            // Steering is fire-and-forget: under load, drop it, never wait.
            Ok(ClientMsg::In { a }) => {
                let _ = room.tx.try_send(Cmd::Input { seat, angle: a });
            }
            Ok(ClientMsg::Respawn) => {
                let _ = room.tx.try_send(Cmd::Respawn { seat });
            }
            Ok(ClientMsg::Ping { c }) => {
                if let Ok(s) = serde_json::to_string(&ServerMsg::Pong { c }) {
                    let _ = out.try_send(Out::Text(s));
                }
            }
            Ok(ClientMsg::Hello { .. }) | Err(_) => break,
        }
    }
    let _ = room.tx.send(Cmd::Dropped { seat }).await;
    drop(out);
    writer.abort();
}

fn unix_now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs())
}
