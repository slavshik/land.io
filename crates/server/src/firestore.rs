//! Grades in Firestore, written by the server alone (ADR 131), over the REST
//! API as a service account:
//!
//! - `grades/{uid}`: `xp`, `mmr`, `season`, `name`, `updatedAt`. The player
//!   may read it; nobody but the server writes it (`firestore.rules`).
//! - `seasons/{season}/players/{uid}`: `name`, `mmr`, `league`, `xp`, for
//!   the season's public standings, read by anyone.
//!
//! `FIREBASE_SERVICE_ACCOUNT` holds the service account's JSON key.
//! `FIRESTORE_EMULATOR_HOST` points at the emulator instead, which needs no
//! credentials.

use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::Mutex;

use crate::meta;
use crate::store::{BoxFuture, Record, Store};

const SCOPE: &str = "https://www.googleapis.com/auth/datastore";

#[derive(Deserialize)]
pub struct ServiceAccount {
    pub project_id: String,
    pub client_email: String,
    pub private_key: String,
    #[serde(default = "default_token_uri")]
    pub token_uri: String,
}

fn default_token_uri() -> String {
    "https://oauth2.googleapis.com/token".to_string()
}

enum Credentials {
    Account { account: ServiceAccount, key: EncodingKey },
    /// The emulator takes any bearer; "owner" bypasses its rules.
    Emulator,
}

pub struct FirestoreStore {
    base: String,
    creds: Credentials,
    client: reqwest::Client,
    token: Mutex<Option<(Instant, String)>>,
}

#[derive(Serialize)]
struct Claims<'a> {
    iss: &'a str,
    scope: &'a str,
    aud: &'a str,
    iat: u64,
    exp: u64,
}

impl FirestoreStore {
    /// From the environment, or None when neither a key nor the emulator is
    /// configured (or the key does not parse, which is logged).
    pub fn from_env() -> Option<Self> {
        let client = reqwest::Client::builder().timeout(Duration::from_secs(10)).build().ok()?;
        if let Ok(host) = std::env::var("FIRESTORE_EMULATOR_HOST") {
            let project = std::env::var("FIREBASE_PROJECT_ID").unwrap_or_else(|_| "demo-paper-io".into());
            return Some(FirestoreStore {
                base: format!("http://{host}/v1/projects/{project}/databases/(default)/documents"),
                creds: Credentials::Emulator,
                client,
                token: Mutex::new(None),
            });
        }
        let raw = std::env::var("FIREBASE_SERVICE_ACCOUNT").ok()?;
        let account: ServiceAccount = match serde_json::from_str(&raw) {
            Ok(a) => a,
            Err(e) => {
                tracing::error!("FIREBASE_SERVICE_ACCOUNT is not a service account key: {e}");
                return None;
            }
        };
        let key = match EncodingKey::from_rsa_pem(account.private_key.as_bytes()) {
            Ok(k) => k,
            Err(e) => {
                tracing::error!("FIREBASE_SERVICE_ACCOUNT's private key does not parse: {e}");
                return None;
            }
        };
        Some(FirestoreStore {
            base: format!("https://firestore.googleapis.com/v1/projects/{}/databases/(default)/documents", account.project_id),
            creds: Credentials::Account { account, key },
            client,
            token: Mutex::new(None),
        })
    }

    /// An OAuth access token for the service account, cached until shortly
    /// before it runs out.
    async fn bearer(&self) -> Option<String> {
        let Credentials::Account { account, key } = &self.creds else {
            return Some("owner".to_string());
        };
        let mut cached = self.token.lock().await;
        if let Some((until, token)) = cached.as_ref() {
            if Instant::now() < *until {
                return Some(token.clone());
            }
        }
        let now = SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_secs();
        let claims = Claims { iss: &account.client_email, scope: SCOPE, aud: &account.token_uri, iat: now, exp: now + 3600 };
        let assertion = encode(&Header::new(Algorithm::RS256), &claims, key).ok()?;
        #[derive(Deserialize)]
        struct TokenResponse {
            access_token: String,
            expires_in: u64,
        }
        let res: TokenResponse = self
            .client
            .post(&account.token_uri)
            .form(&[("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"), ("assertion", &assertion)])
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?
            .json()
            .await
            .ok()?;
        let until = Instant::now() + Duration::from_secs(res.expires_in.saturating_sub(120));
        *cached = Some((until, res.access_token.clone()));
        Some(res.access_token)
    }

    async fn get(&self, path: &str) -> Result<Option<Value>, String> {
        let token = self.bearer().await.ok_or("no access token")?;
        let res = self.client.get(format!("{}/{path}", self.base)).bearer_auth(token).send().await.map_err(|e| e.to_string())?;
        if res.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(None);
        }
        let res = res.error_for_status().map_err(|e| e.to_string())?;
        res.json().await.map(Some).map_err(|e| e.to_string())
    }

    async fn patch(&self, path: &str, fields: Value) -> Result<(), String> {
        let token = self.bearer().await.ok_or("no access token")?;
        self.client
            .patch(format!("{}/{path}", self.base))
            .bearer_auth(token)
            .json(&json!({ "fields": fields }))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .error_for_status()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

/// A uid as a document id: Firebase uids are already safe; anything else
/// (a guest id has only letters, digits and `-`) is refused rather than
/// escaped.
fn doc_id(uid: &str) -> Option<&str> {
    (!uid.is_empty() && uid.len() <= 128 && uid.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
        .then_some(uid)
}

fn int(v: &Value, field: &str) -> Option<i64> {
    // Firestore's JSON carries 64-bit integers as strings.
    v.get("fields")?.get(field)?.get("integerValue")?.as_str()?.parse().ok()
}

/// A stored document as a record; missing fields take the defaults.
pub fn record_from(doc: &Value) -> Record {
    let d = Record::default();
    Record {
        xp: int(doc, "xp").map_or(d.xp, |v| v.max(0) as u64),
        mmr: int(doc, "mmr").map_or(d.mmr, |v| v.clamp(-100_000, 100_000) as i32),
        season: int(doc, "season").map_or(d.season, |v| v.clamp(0, u32::MAX as i64) as u32),
    }
}

pub fn grade_fields(r: Record, name: &str) -> Value {
    json!({
        "xp": { "integerValue": r.xp.to_string() },
        "mmr": { "integerValue": r.mmr.to_string() },
        "season": { "integerValue": r.season.to_string() },
        "name": { "stringValue": name },
        "updatedAt": { "timestampValue": rfc3339_now() },
    })
}

pub fn standing_fields(r: Record, name: &str) -> Value {
    json!({
        "name": { "stringValue": name },
        "mmr": { "integerValue": r.mmr.to_string() },
        "league": { "stringValue": meta::league_for(r.mmr) },
        "xp": { "integerValue": r.xp.to_string() },
    })
}

fn rfc3339_now() -> String {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let (days, rem) = (secs / 86_400, secs % 86_400);
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z", rem / 3600, rem % 3600 / 60, rem % 60)
}

impl Store for FirestoreStore {
    fn load<'a>(&'a self, uid: &'a str) -> BoxFuture<'a, Record> {
        Box::pin(async move {
            let Some(id) = doc_id(uid) else { return Record::default() };
            match self.get(&format!("grades/{id}")).await {
                Ok(Some(doc)) => record_from(&doc),
                Ok(None) => Record::default(),
                Err(e) => {
                    tracing::warn!("grades load failed for {id}: {e}");
                    Record::default()
                }
            }
        })
    }

    fn save<'a>(&'a self, uid: &'a str, name: &'a str, record: Record) -> BoxFuture<'a, ()> {
        Box::pin(async move {
            let Some(id) = doc_id(uid) else { return };
            if let Err(e) = self.patch(&format!("grades/{id}"), grade_fields(record, name)).await {
                tracing::warn!("grades save failed for {id}: {e}");
            }
            let standing = format!("seasons/{}/players/{id}", record.season);
            if let Err(e) = self.patch(&standing, standing_fields(record, name)).await {
                tracing::warn!("standing save failed for {id}: {e}");
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_document_reads_back_as_the_record_it_was_written_from() {
        let r = Record { xp: 1234, mmr: 1180, season: 3 };
        let doc = json!({ "fields": grade_fields(r, "ann") });
        assert_eq!(record_from(&doc), r);
        assert_eq!(record_from(&json!({})), Record::default());
        assert_eq!(standing_fields(r, "ann")["league"]["stringValue"], "gold");
    }

    #[test]
    fn only_plain_uids_become_document_ids() {
        assert_eq!(doc_id("aB3_x-9"), Some("aB3_x-9"));
        assert_eq!(doc_id("../users/x"), None);
        assert_eq!(doc_id(""), None);
    }

    #[test]
    fn timestamps_are_rfc3339() {
        let t = rfc3339_now();
        assert_eq!(t.len(), 20);
        assert!(t.starts_with("20") && t.ends_with('Z'), "{t}");
    }
}
