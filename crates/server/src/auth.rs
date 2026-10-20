//! Who is connecting: a Firebase ID token checked against Google's keys, or
//! a guest when the server is run without a Firebase project.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use jsonwebtoken::{decode, decode_header, jwk::JwkSet, Algorithm, DecodingKey, Validation};
use serde::Deserialize;
use tokio::sync::RwLock;

const JWKS_URL: &str = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
/// Google rotates these keys every few hours and publishes each well before
/// use; an hour's cache, refreshed early on an unknown key id, is plenty.
const KEYS_TTL: Duration = Duration::from_secs(3600);

/// Google's signing keys by id, and when they were fetched.
type KeyCache = RwLock<Option<(Instant, HashMap<String, DecodingKey>)>>;

#[derive(Clone, Debug, PartialEq)]
pub struct Player {
    pub uid: String,
    /// Guests (and Firebase's anonymous accounts) still play and rank; only
    /// guests have nowhere to keep grades.
    pub guest: bool,
}

#[derive(Debug, PartialEq)]
pub enum AuthError {
    Missing,
    Invalid,
    Unavailable,
}

#[derive(Deserialize)]
struct Claims {
    sub: String,
}

pub enum Auth {
    /// No project configured: everyone is a guest.
    Guests,
    /// The Firebase Auth emulator signs nothing; accept its tokens unchecked.
    /// Only ever on when `FIREBASE_AUTH_EMULATOR_HOST` is set.
    Emulator { project: String },
    Firebase {
        project: String,
        client: reqwest::Client,
        keys: Arc<KeyCache>,
    },
}

impl Auth {
    pub fn from_env() -> Self {
        match std::env::var("FIREBASE_PROJECT_ID").ok().filter(|p| !p.is_empty()) {
            None => Auth::Guests,
            Some(project) if std::env::var_os("FIREBASE_AUTH_EMULATOR_HOST").is_some() => Auth::Emulator { project },
            Some(project) => Auth::Firebase {
                project,
                client: reqwest::Client::new(),
                keys: Arc::new(RwLock::new(None)),
            },
        }
    }

    pub async fn verify(&self, token: Option<&str>) -> Result<Player, AuthError> {
        match self {
            Auth::Guests => Ok(Player { uid: format!("guest-{:016x}", rand_u64()), guest: true }),
            Auth::Emulator { project } => emulator_player(token.ok_or(AuthError::Missing)?, project),
            Auth::Firebase { project, client, keys } => {
                let token = token.ok_or(AuthError::Missing)?;
                let kid = decode_header(token).map_err(|_| AuthError::Invalid)?.kid.ok_or(AuthError::Invalid)?;
                let key = self.key(client, keys, &kid).await?;
                let data = decode::<Claims>(token, &key, &validation(project)).map_err(|_| AuthError::Invalid)?;
                player(data.claims)
            }
        }
    }

    async fn key(
        &self,
        client: &reqwest::Client,
        keys: &KeyCache,
        kid: &str,
    ) -> Result<DecodingKey, AuthError> {
        if let Some((at, map)) = keys.read().await.as_ref() {
            if at.elapsed() < KEYS_TTL {
                if let Some(k) = map.get(kid) {
                    return Ok(k.clone());
                }
            }
        }
        let set: JwkSet = client
            .get(JWKS_URL)
            .send()
            .await
            .map_err(|_| AuthError::Unavailable)?
            .json()
            .await
            .map_err(|_| AuthError::Unavailable)?;
        let map: HashMap<String, DecodingKey> = set
            .keys
            .iter()
            .filter_map(|jwk| Some((jwk.common.key_id.clone()?, DecodingKey::from_jwk(jwk).ok()?)))
            .collect();
        let found = map.get(kid).cloned();
        *keys.write().await = Some((Instant::now(), map));
        found.ok_or(AuthError::Invalid)
    }
}

/// What Firebase documents for verifying an ID token yourself: RS256, this
/// project as audience, its secure-token issuer, not expired.
fn validation(project: &str) -> Validation {
    let mut v = Validation::new(Algorithm::RS256);
    v.set_audience(&[project]);
    v.set_issuer(&[format!("https://securetoken.google.com/{project}")]);
    v.set_required_spec_claims(&["exp", "aud", "iss", "sub"]);
    v
}

/// The emulator's tokens are unsigned (`alg: none`), which no JWT library
/// will take, so read the payload and check the claims by hand.
fn emulator_player(token: &str, project: &str) -> Result<Player, AuthError> {
    use base64::Engine as _;
    #[derive(Deserialize)]
    struct Unsigned {
        sub: String,
        aud: String,
        iss: String,
        exp: u64,
    }
    let payload = token.split('.').nth(1).ok_or(AuthError::Invalid)?;
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload.trim_end_matches('='))
        .map_err(|_| AuthError::Invalid)?;
    let c: Unsigned = serde_json::from_slice(&bytes).map_err(|_| AuthError::Invalid)?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    if c.aud != project || c.iss != format!("https://securetoken.google.com/{project}") || c.exp <= now {
        return Err(AuthError::Invalid);
    }
    player(Claims { sub: c.sub })
}

fn player(claims: Claims) -> Result<Player, AuthError> {
    if claims.sub.is_empty() || claims.sub.len() > 128 {
        return Err(AuthError::Invalid);
    }
    Ok(Player { uid: claims.sub, guest: false })
}

/// A random-enough number for guest ids and seat secrets, without a
/// dependency: the std hasher is seeded randomly per process, and mixing in
/// the time and a counter makes each call different.
pub fn rand_u64() -> u64 {
    use std::hash::{BuildHasher, Hasher};
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u64(COUNTER.fetch_add(1, Ordering::Relaxed));
    h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos()));
    h.finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn guests_get_distinct_ids() {
        let a = Auth::Guests.verify(None).await.unwrap();
        let b = Auth::Guests.verify(None).await.unwrap();
        assert!(a.guest && a.uid != b.uid);
    }

    /// The emulator path checks everything but the signature: a token for
    /// another project is still refused.
    #[tokio::test]
    async fn emulator_tokens_must_name_this_project() {
        use base64::Engine as _;
        let exp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() + 600;
        let b64 = |s: String| base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(s);
        let token = |aud: &str| {
            let body = format!(
                r#"{{"sub":"u1","aud":"{aud}","iss":"https://securetoken.google.com/{aud}","exp":{exp}}}"#
            );
            format!("{}.{}.", b64(r#"{"alg":"none","typ":"JWT"}"#.into()), b64(body))
        };
        let auth = Auth::Emulator { project: "demo-paper-io".into() };
        let ok = auth.verify(Some(&token("demo-paper-io"))).await.unwrap();
        assert_eq!(ok, Player { uid: "u1".into(), guest: false });
        assert_eq!(auth.verify(Some(&token("someone-else"))).await, Err(AuthError::Invalid));
        assert_eq!(auth.verify(None).await, Err(AuthError::Missing));
    }
}
