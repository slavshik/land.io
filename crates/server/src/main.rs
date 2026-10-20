//! `paper-io-server`: reads its settings from the environment.
//!
//! | Variable | Default | Meaning |
//! | --- | --- | --- |
//! | `PORT` | 8787 | Port to listen on (all interfaces) |
//! | `REGION` | `local` | Shown by `/healthz`; Fly sets `FLY_REGION` |
//! | `FIREBASE_PROJECT_ID` | unset | Require Firebase ID tokens; unset lets guests in |
//! | `FIREBASE_AUTH_EMULATOR_HOST` | unset | Accept the Auth emulator's unsigned tokens |
//! | `FIREBASE_SERVICE_ACCOUNT` | unset | Service-account JSON: keep grades in Firestore |
//! | `RUST_LOG` | `info` | Log filter |

use std::sync::Arc;

use paper_io_server::auth::Auth;
use paper_io_server::lobby::Lobby;
use paper_io_server::room::RoomConfig;
use paper_io_server::server::{router, App};
use paper_io_server::store;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();

    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8787);
    let region = std::env::var("REGION")
        .or_else(|_| std::env::var("FLY_REGION"))
        .unwrap_or_else(|_| "local".to_string());
    let auth = Auth::from_env();
    let store = store::from_env();
    tracing::info!(port, region, guests = matches!(auth, Auth::Guests), "starting");

    let app = Arc::new(App { lobby: Lobby::new(RoomConfig::default(), store), auth, region });
    let listener = match tokio::net::TcpListener::bind(("0.0.0.0", port)).await {
        Ok(l) => l,
        Err(e) => {
            tracing::error!("cannot listen on {port}: {e}");
            std::process::exit(1);
        }
    };
    let shutdown = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    if let Err(e) = axum::serve(listener, router(app)).with_graceful_shutdown(shutdown).await {
        tracing::error!("server stopped: {e}");
    }
}
