pub mod rpc;

use std::collections::HashMap;
use std::convert::Infallible;
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::extract::{ConnectInfo, DefaultBodyLimit, Path, Request, State};
use axum::http::header::{AUTHORIZATION, CACHE_CONTROL, CONTENT_TYPE, COOKIE, SET_COOKIE};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use parking_lot::Mutex;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::sync::broadcast;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt;
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};

use dailytodo_core::domain::notes;
use dailytodo_core::models::AgentEvent;

use crate::rpc::RpcContext;

const SESSION_COOKIE: &str = "dailytodo_session";
/// Sessions last 90 days and are renewed when used in their second half.
const SESSION_TTL_SECS: i64 = 90 * 24 * 3600;
const KV_SESSION_EPOCH: &str = "server_session_epoch";
/// Set by our own middleware from the TCP peer (and a trusted local proxy's headers).
/// Any value a client sends under this name is overwritten.
const CLIENT_KEY_HEADER: &str = "x-dailytodo-client-key";
const MAX_AUTH_FAILURES: usize = 5;
const AUTH_FAILURE_WINDOW: Duration = Duration::from_secs(15 * 60);

#[derive(Default)]
struct AuthThrottle {
    failures: HashMap<String, Vec<Instant>>,
}

impl AuthThrottle {
    fn prune_key(&mut self, key: &str, now: Instant) -> usize {
        if let Some(list) = self.failures.get_mut(key) {
            list.retain(|t| now.duration_since(*t) < AUTH_FAILURE_WINDOW);
            let len = list.len();
            if len == 0 {
                self.failures.remove(key);
            }
            len
        } else {
            0
        }
    }

    fn is_throttled(&mut self, key: &str) -> bool {
        self.prune_key(key, Instant::now()) >= MAX_AUTH_FAILURES
    }

    fn record_failure(&mut self, key: &str) {
        let now = Instant::now();
        if self.failures.len() > 512 {
            self.failures.retain(|_, list| {
                list.retain(|t| now.duration_since(*t) < AUTH_FAILURE_WINDOW);
                !list.is_empty()
            });
            if self.failures.len() > 2048 {
                self.failures.clear();
            }
        }
        let entry = self.failures.entry(key.to_string()).or_default();
        entry.retain(|t| now.duration_since(*t) < AUTH_FAILURE_WINDOW);
        entry.push(now);
    }

    fn clear(&mut self, key: &str) {
        self.failures.remove(key);
    }
}

/// Who is knocking, for login throttling.
///
/// Forwarded headers are only believed when the TCP peer is a local reverse proxy
/// (loopback): nginx appends the real client as the last `X-Forwarded-For` entry.
/// When the server is exposed directly, the peer address is used and spoofed
/// headers are ignored.
fn client_ip_key(headers: &HeaderMap, peer: Option<IpAddr>) -> String {
    if let Some(ip) = peer.filter(|ip| !ip.is_loopback()) {
        return ip.to_string();
    }
    if let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
        if let Some(last) = xff.split(',').map(str::trim).rfind(|s| !s.is_empty()) {
            return last.to_string();
        }
    }
    if let Some(real_ip) = headers.get("x-real-ip").and_then(|v| v.to_str().ok()) {
        let trimmed = real_ip.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    peer.map(|ip| ip.to_string()).unwrap_or_else(|| "local".to_string())
}

fn client_key(headers: &HeaderMap) -> String {
    headers
        .get(CLIENT_KEY_HEADER)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("local")
        .to_string()
}

async fn tag_client(mut req: Request, next: Next) -> Response {
    let peer = req.extensions().get::<ConnectInfo<SocketAddr>>().map(|c| c.0.ip());
    let key = client_ip_key(req.headers(), peer);
    let value = HeaderValue::from_str(&key).unwrap_or_else(|_| HeaderValue::from_static("unknown"));
    req.headers_mut().insert(HeaderName::from_static(CLIENT_KEY_HEADER), value);
    next.run(req).await
}

fn unix_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "stream", rename_all = "camelCase")]
pub enum StreamEvent {
    Agent {
        payload: AgentEvent,
    },
    Sync {
        method: String,
        #[serde(rename = "clientId")]
        client_id: String,
    },
}

#[derive(Clone)]
pub struct ServerState {
    pub rpc: Arc<RpcContext>,
    pub auth_token: Option<String>,
    pub events: broadcast::Sender<StreamEvent>,
    throttle: Arc<Mutex<AuthThrottle>>,
    /// Bumped by "sign out everywhere"; sessions from older epochs stop working.
    session_epoch: Arc<AtomicU64>,
}

impl ServerState {
    pub fn new(conn: Connection, data_dir: PathBuf, auth_token: Option<String>) -> Self {
        let (tx, _) = broadcast::channel::<StreamEvent>(256);
        let emit_tx = tx.clone();
        let epoch = dailytodo_core::db::get_kv::<u64>(&conn, KV_SESSION_EPOCH).ok().flatten().unwrap_or(0);
        let rpc = Arc::new(RpcContext {
            conn: Arc::new(Mutex::new(conn)),
            data_dir,
            emit_agent: Arc::new(move |ev: AgentEvent| {
                let _ = emit_tx.send(StreamEvent::Agent { payload: ev });
            }),
        });
        Self {
            rpc,
            auth_token: auth_token.filter(|t| !t.trim().is_empty()),
            events: tx,
            throttle: Arc::new(Mutex::new(AuthThrottle::default())),
            session_epoch: Arc::new(AtomicU64::new(epoch)),
        }
    }

    fn is_throttled(&self, key: &str) -> bool {
        self.throttle.lock().is_throttled(key)
    }

    fn record_auth_failure(&self, key: &str) {
        self.throttle.lock().record_failure(key);
    }

    fn clear_auth_failures(&self, key: &str) {
        self.throttle.lock().clear(key);
    }

    fn guard_request(&self, headers: &HeaderMap, unauth_msg: &str) -> Option<Response> {
        if self.is_authorized(headers) {
            return None;
        }
        if headers.contains_key(AUTHORIZATION) {
            let ip = client_key(headers);
            if self.is_throttled(&ip) {
                return Some(
                    (
                        StatusCode::TOO_MANY_REQUESTS,
                        Json(json!({ "error": "口令错误次数过多，请 15 分钟后再试" })),
                    )
                        .into_response(),
                );
            }
            self.record_auth_failure(&ip);
        }
        Some((StatusCode::UNAUTHORIZED, Json(json!({ "error": unauth_msg }))).into_response())
    }

    fn session_mac(&self, exp: i64, epoch: u64) -> Option<String> {
        let token = self.auth_token.as_deref()?;
        Some(hmac_sha256_hex(token.as_bytes(), format!("dailytodo-session-v2|{exp}|{epoch}").as_bytes()))
    }

    /// `v2.<expires_unix>.<epoch>.<hmac>`: expires on its own, and every session can be
    /// revoked at once (logout-all bumps the epoch; changing the token also kills them).
    fn new_session_cookie(&self) -> Option<String> {
        let exp = unix_now() + SESSION_TTL_SECS;
        let epoch = self.session_epoch.load(Ordering::SeqCst);
        Some(format!("v2.{exp}.{epoch}.{}", self.session_mac(exp, epoch)?))
    }

    /// Returns the session's expiry if the cookie is valid now.
    fn verify_session(&self, value: &str) -> Option<i64> {
        let mut it = value.split('.');
        let (Some("v2"), Some(exp), Some(epoch), Some(mac), None) = (it.next(), it.next(), it.next(), it.next(), it.next()) else {
            return None;
        };
        let exp: i64 = exp.parse().ok()?;
        let epoch: u64 = epoch.parse().ok()?;
        if exp <= unix_now() || epoch != self.session_epoch.load(Ordering::SeqCst) {
            return None;
        }
        let expected = self.session_mac(exp, epoch)?;
        ct_eq(mac.as_bytes(), expected.as_bytes()).then_some(exp)
    }

    fn session_from_headers(&self, headers: &HeaderMap) -> Option<i64> {
        let cookie_hdr = headers.get(COOKIE).and_then(|v| v.to_str().ok())?;
        cookie_hdr
            .split(';')
            .filter_map(|part| part.trim().strip_prefix(&format!("{SESSION_COOKIE}=")))
            .find_map(|val| self.verify_session(val.trim()))
    }

    fn is_authorized(&self, headers: &HeaderMap) -> bool {
        let Some(expected_token) = self.auth_token.as_deref() else {
            return true;
        };
        if let Some(auth) = headers.get(AUTHORIZATION).and_then(|v| v.to_str().ok()) {
            if let Some(bearer) = auth.strip_prefix("Bearer ").or_else(|| auth.strip_prefix("bearer ")) {
                if ct_eq(bearer.trim().as_bytes(), expected_token.as_bytes()) {
                    return true;
                }
            }
        }
        self.session_from_headers(headers).is_some()
    }

    fn revoke_all_sessions(&self) {
        let next = self.session_epoch.fetch_add(1, Ordering::SeqCst) + 1;
        let conn = self.rpc.conn.lock();
        let _ = dailytodo_core::db::set_kv(&conn, KV_SESSION_EPOCH, &next, "local_only");
    }
}

fn session_cookie_header(value: &str, headers: &HeaderMap) -> Option<HeaderValue> {
    let secure = if is_https_request(headers) { "; Secure" } else { "" };
    HeaderValue::from_str(&format!(
        "{SESSION_COOKIE}={value}; HttpOnly; Path=/; SameSite=Lax; Max-Age={SESSION_TTL_SECS}{secure}"
    ))
    .ok()
}

fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn hmac_sha256_hex(key: &[u8], msg: &[u8]) -> String {
    let mut k = [0u8; 64];
    if key.len() > 64 {
        let h = Sha256::digest(key);
        k[..32].copy_from_slice(&h);
    } else {
        k[..key.len()].copy_from_slice(key);
    }
    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= k[i];
        opad[i] ^= k[i];
    }
    let mut inner = Sha256::new();
    inner.update(ipad);
    inner.update(msg);
    let inner_hash = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(opad);
    outer.update(inner_hash);
    hex::encode(outer.finalize())
}

fn is_https_request(headers: &HeaderMap) -> bool {
    headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|s| s.eq_ignore_ascii_case("https"))
}

pub fn build_router(state: ServerState, dist_dir: Option<PathBuf>) -> Router {
    let allowed_origins = [
        HeaderValue::from_static("tauri://localhost"),
        HeaderValue::from_static("https://tauri.localhost"),
        HeaderValue::from_static("http://tauri.localhost"),
        HeaderValue::from_static("http://localhost:1420"),
        HeaderValue::from_static("http://127.0.0.1:1420"),
    ];
    let cors = CorsLayer::new()
        .allow_origin(allowed_origins)
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([
            AUTHORIZATION,
            CONTENT_TYPE,
            HeaderName::from_static("x-client-id"),
        ]);

    let api = Router::new()
        .route("/robots.txt", get(robots_txt))
        .route("/api/health", get(health))
        .route("/api/auth/me", get(auth_me))
        .route("/api/auth/login", post(auth_login))
        .route("/api/auth/logout", post(auth_logout))
        .route("/api/auth/logout-all", post(auth_logout_all))
        .route("/api/rpc/{method}", post(rpc_handler))
        .route("/api/events", get(events_handler))
        .route("/api/attachments/{id}", get(attachment_handler))
        .layer(DefaultBodyLimit::max(24 * 1024 * 1024))
        .layer(cors)
        .with_state(state);

    let router = if let Some(dir) = dist_dir.filter(|d| d.exists()) {
        let index = dir.join("index.html");
        let static_service = ServeDir::new(dir).fallback(ServeFile::new(index));
        api.fallback_service(static_service)
    } else {
        api
    };
    router
        .layer(middleware::from_fn(tag_client))
        .layer(middleware::from_fn(security_headers))
}

/// Same-origin only: the PWA loads nothing from other hosts (the AI key stays on the server).
/// `connect-src` includes `data:` and `blob:` so Three.js GLTFLoader can unpack 3D models on iOS Safari.
const CSP: &str = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

async fn security_headers(req: Request, next: Next) -> Response {
    let https = is_https_request(req.headers());
    let mut resp = next.run(req).await;
    let h = resp.headers_mut();
    h.insert(HeaderName::from_static("content-security-policy"), HeaderValue::from_static(CSP));
    if https {
        h.insert(
            HeaderName::from_static("strict-transport-security"),
            HeaderValue::from_static("max-age=31536000"),
        );
    }
    h.insert(
        HeaderName::from_static("x-robots-tag"),
        HeaderValue::from_static("noindex, nofollow, noarchive"),
    );
    h.insert(
        HeaderName::from_static("x-content-type-options"),
        HeaderValue::from_static("nosniff"),
    );
    h.insert(
        HeaderName::from_static("referrer-policy"),
        HeaderValue::from_static("no-referrer"),
    );
    h.insert(
        HeaderName::from_static("x-frame-options"),
        HeaderValue::from_static("DENY"),
    );
    resp
}

async fn robots_txt() -> impl IntoResponse {
    (
        StatusCode::OK,
        [(CONTENT_TYPE, "text/plain; charset=utf-8")],
        "User-agent: *\nDisallow: /\n",
    )
}

async fn health() -> impl IntoResponse {
    Json(json!({ "ok": true, "version": env!("CARGO_PKG_VERSION") }))
}

async fn auth_me(State(state): State<ServerState>, headers: HeaderMap) -> Response {
    let required = state.auth_token.is_some();
    if state.is_authorized(&headers) {
        let mut resp = (StatusCode::OK, Json(json!({ "authenticated": true, "authRequired": required }))).into_response();
        // Sliding renewal: a session used in its second half gets a fresh 90 days.
        let renew = state.session_from_headers(&headers).is_some_and(|exp| exp - unix_now() < SESSION_TTL_SECS / 2);
        if renew {
            if let Some(val) = state.new_session_cookie().and_then(|c| session_cookie_header(&c, &headers)) {
                resp.headers_mut().insert(SET_COOKIE, val);
            }
        }
        resp
    } else {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "authenticated": false, "authRequired": required })),
        )
            .into_response()
    }
}

#[derive(Deserialize)]
struct LoginReq {
    token: String,
}

async fn auth_login(
    State(state): State<ServerState>,
    headers: HeaderMap,
    Json(body): Json<LoginReq>,
) -> Response {
    let Some(expected) = state.auth_token.as_deref() else {
        return (StatusCode::OK, Json(json!({ "authenticated": true }))).into_response();
    };
    let ip = client_key(&headers);
    if state.is_throttled(&ip) {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({ "error": "口令错误次数过多，请 15 分钟后再试" })),
        )
            .into_response();
    }
    if !ct_eq(body.token.trim().as_bytes(), expected.as_bytes()) {
        state.record_auth_failure(&ip);
        tokio::time::sleep(Duration::from_millis(250)).await;
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "访问口令不正确" })),
        )
            .into_response();
    }
    state.clear_auth_failures(&ip);
    let mut resp = (StatusCode::OK, Json(json!({ "authenticated": true }))).into_response();
    if let Some(val) = state.new_session_cookie().and_then(|c| session_cookie_header(&c, &headers)) {
        resp.headers_mut().insert(SET_COOKIE, val);
    }
    resp
}

async fn auth_logout(headers: HeaderMap) -> Response {
    let secure = if is_https_request(&headers) { "; Secure" } else { "" };
    let cookie = format!("{SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0{secure}");
    let mut resp = (StatusCode::OK, Json(json!({ "ok": true }))).into_response();
    if let Ok(val) = HeaderValue::from_str(&cookie) {
        resp.headers_mut().insert(SET_COOKIE, val);
    }
    resp
}

/// Signs out every device (e.g. after losing a phone). Needs a valid session or token.
async fn auth_logout_all(State(state): State<ServerState>, headers: HeaderMap) -> Response {
    if let Some(resp) = state.guard_request(&headers, "未登录") {
        return resp;
    }
    state.revoke_all_sessions();
    auth_logout(headers).await
}

async fn rpc_handler(
    State(state): State<ServerState>,
    Path(method): Path<String>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    if let Some(resp) = state.guard_request(&headers, "未登录或口令失效") {
        return resp;
    }
    let params: Value = if body.is_empty() {
        json!({})
    } else {
        match serde_json::from_slice(&body) {
            Ok(v) => v,
            Err(e) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": format!("请求 JSON 无效: {e}") })),
                )
                    .into_response();
            }
        }
    };
    let client_id = headers
        .get("x-client-id")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();

    match rpc::dispatch(&state.rpc, &method, params).await {
        Ok(data) => {
            if rpc::is_mutating_method(&method) {
                let _ = state.events.send(StreamEvent::Sync { method, client_id });
            }
            (StatusCode::OK, Json(json!({ "data": data }))).into_response()
        }
        Err(err) => (StatusCode::BAD_REQUEST, Json(json!({ "error": err }))).into_response(),
    }
}

async fn events_handler(State(state): State<ServerState>, headers: HeaderMap) -> Response {
    if let Some(resp) = state.guard_request(&headers, "未登录") {
        return resp;
    }
    let rx = state.events.subscribe();
    let stream = BroadcastStream::new(rx).filter_map(|msg| match msg {
        Ok(ev) => {
            let name = match &ev {
                StreamEvent::Agent { .. } => "agent",
                StreamEvent::Sync { .. } => "sync",
            };
            serde_json::to_string(&ev)
                .ok()
                .map(|json| Ok::<Event, Infallible>(Event::default().event(name).data(json)))
        }
        Err(_) => None,
    });
    let mut resp = Sse::new(stream)
        .keep_alive(KeepAlive::new().interval(Duration::from_secs(20)).text("ping"))
        .into_response();
    // Tell nginx not to buffer the event stream (no proxy config needed).
    resp.headers_mut().insert(HeaderName::from_static("x-accel-buffering"), HeaderValue::from_static("no"));
    resp
}

async fn attachment_handler(
    State(state): State<ServerState>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    if let Some(resp) = state.guard_request(&headers, "未登录") {
        return resp;
    }
    let info = {
        let conn = state.rpc.conn.lock();
        notes::list_attachments_by_ids(&conn, &state.rpc.data_dir, &[id])
    };
    let Ok(mut list) = info else {
        return (StatusCode::INTERNAL_SERVER_ERROR, "读取附件索引失败").into_response();
    };
    let Some(att) = list.pop() else {
        return (StatusCode::NOT_FOUND, "附件不存在").into_response();
    };
    let base = match std::fs::canonicalize(&state.rpc.data_dir) {
        Ok(p) => p,
        Err(_) => return (StatusCode::NOT_FOUND, "附件目录不存在").into_response(),
    };
    let target = match std::fs::canonicalize(&att.abs_path) {
        Ok(p) if p.starts_with(&base) => p,
        _ => return (StatusCode::NOT_FOUND, "附件文件不存在").into_response(),
    };
    let Ok(bytes) = tokio::fs::read(&target).await else {
        return (StatusCode::NOT_FOUND, "读取附件失败").into_response();
    };
    let mut resp = (StatusCode::OK, bytes).into_response();
    if let Ok(ct) = HeaderValue::from_str(&att.mime_type) {
        resp.headers_mut().insert(CONTENT_TYPE, ct);
    }
    resp.headers_mut().insert(
        CACHE_CONTROL,
        HeaderValue::from_static("private, max-age=86400"),
    );
    resp
}

/// Writes `dailytodo-YYYY-MM-DD.sqlite` into `dir` once per day (SQLite `VACUUM INTO`,
/// a consistent snapshot even while the app is in use) and keeps the newest `keep`.
pub fn backup_once(conn: &Connection, dir: &std::path::Path, day: &str, keep: usize) -> Result<Option<PathBuf>, String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("创建备份目录失败: {e}"))?;
    let target = dir.join(format!("dailytodo-{day}.sqlite"));
    let created = if target.exists() {
        None
    } else {
        let tmp = dir.join(format!(".dailytodo-{day}.sqlite.part"));
        let _ = std::fs::remove_file(&tmp);
        conn.execute("VACUUM INTO ?1", [tmp.to_string_lossy().as_ref()])
            .map_err(|e| format!("备份失败: {e}"))?;
        std::fs::rename(&tmp, &target).map_err(|e| format!("备份改名失败: {e}"))?;
        Some(target)
    };
    let mut snapshots: Vec<PathBuf> = std::fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with("dailytodo-") && n.ends_with(".sqlite"))
        })
        .collect();
    snapshots.sort();
    let excess = snapshots.len().saturating_sub(keep.max(1));
    for old in snapshots.into_iter().take(excess) {
        let _ = std::fs::remove_file(old);
    }
    Ok(created)
}

/// Checks hourly and takes the day's snapshot once.
pub fn spawn_daily_backups(state: &ServerState, dir: PathBuf, keep: usize) {
    let conn = state.rpc.conn.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(3600));
        loop {
            tick.tick().await;
            let result = {
                let c = conn.lock();
                dailytodo_core::db::today_date_by_settings(&c)
                    .map(dailytodo_core::db::ymd)
                    .and_then(|day| backup_once(&c, &dir, &day, keep))
            };
            match result {
                Ok(Some(path)) => println!("已备份数据库到 {}", path.display()),
                Ok(None) => {}
                Err(e) => eprintln!("{e}"),
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use dailytodo_core::db::init_schema;
    use tower::ServiceExt;

    fn test_app(token: Option<&str>) -> (Router, PathBuf) {
        let dir = std::env::temp_dir().join(format!("dailytodo_srv_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let state = ServerState::new(conn, dir.clone(), token.map(str::to_string));
        (build_router(state, None), dir)
    }

    async fn json_body(resp: Response) -> Value {
        let bytes = axum::body::to_bytes(resp.into_body(), 1024 * 1024).await.unwrap();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[tokio::test]
    async fn health_is_public_and_rpc_enforces_auth_and_cookie_login() {
        let (app, dir) = test_app(Some("secret-token-123"));

        // Health works without auth
        let res = app
            .clone()
            .oneshot(Request::get("/api/health").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);

        // RPC without auth is 401
        let res = app
            .clone()
            .oneshot(
                Request::post("/api/rpc/get_settings")
                    .header(CONTENT_TYPE, "application/json")
                    .body(Body::from("{}"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);

        // Wrong login is 401
        let res = app
            .clone()
            .oneshot(
                Request::post("/api/auth/login")
                    .header(CONTENT_TYPE, "application/json")
                    .body(Body::from(r#"{"token":"wrong"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);

        // Correct login sets session cookie
        let res = app
            .clone()
            .oneshot(
                Request::post("/api/auth/login")
                    .header(CONTENT_TYPE, "application/json")
                    .header("x-forwarded-proto", "https")
                    .body(Body::from(r#"{"token":"secret-token-123"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let cookie_hdr = res.headers().get(SET_COOKIE).unwrap().to_str().unwrap().to_string();
        assert!(cookie_hdr.contains("HttpOnly"));
        assert!(cookie_hdr.contains("Secure"));
        let cookie_pair = cookie_hdr.split(';').next().unwrap().to_string();

        // Cookie authorizes RPC
        let res = app
            .clone()
            .oneshot(
                Request::post("/api/rpc/get_settings")
                    .header(COOKIE, &cookie_pair)
                    .body(Body::from("{}"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body = json_body(res).await;
        assert_eq!(body["data"]["mascotName"], "鹿乃");

        // Bearer also authorizes RPC
        let res = app
            .oneshot(
                Request::post("/api/rpc/get_settings")
                    .header(AUTHORIZATION, "Bearer secret-token-123")
                    .body(Body::from("{}"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn ai_key_is_masked_in_http_responses_and_preserved_on_save() {
        let (app, dir) = test_app(None);

        // Save a real key
        let res = app
            .clone()
            .oneshot(
                Request::post("/api/rpc/save_ai_config_cmd")
                    .header(CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        r#"{"input":{"baseUrl":"https://api.deepseek.com","apiKey":"sk-real-secret","model":"deepseek-flash","profiles":[],"routing":{}}}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let v = json_body(res).await;
        assert_eq!(v["data"]["apiKey"], rpc::MASKED_KEY);

        // Re-save with masked sentinel (e.g. user changed baseUrl) -> real key preserved!
        let mut cfg = v["data"].clone();
        cfg["baseUrl"] = json!("https://api.deepseek.com");
        let res2 = app
            .clone()
            .oneshot(
                Request::post("/api/rpc/save_ai_config_cmd")
                    .header(CONTENT_TYPE, "application/json")
                    .body(Body::from(json!({ "input": cfg }).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res2.status(), StatusCode::OK);
        let v2 = json_body(res2).await;
        assert_eq!(v2["data"]["apiKey"], rpc::MASKED_KEY);

        // Verify clearing apiKey actually clears it
        let mut cleared = v2["data"].clone();
        cleared["apiKey"] = json!("");
        let res3 = app
            .oneshot(
                Request::post("/api/rpc/save_ai_config_cmd")
                    .header(CONTENT_TYPE, "application/json")
                    .body(Body::from(json!({ "input": cleared }).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res3.status(), StatusCode::OK);
        let v3 = json_body(res3).await;
        assert_eq!(v3["data"]["apiKey"], "");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn shared_timer_and_attachment_stream_work_over_http() {
        let (app, dir) = test_app(Some("tok"));

        // Store timer
        let timer_req = json!({
            "timer": {
                "taskId": "task-1",
                "title": "BBC 精听",
                "startedAt": 1700000000000i64,
                "accumulatedMs": 60000i64,
                "elapsedByDay": {"2026-12-15": 60000i64}
            }
        });
        let res = app
            .clone()
            .oneshot(
                Request::post("/api/rpc/set_active_timer_cmd")
                    .header(AUTHORIZATION, "Bearer tok")
                    .body(Body::from(timer_req.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);

        let res = app
            .clone()
            .oneshot(
                Request::post("/api/rpc/get_active_timer_cmd")
                    .header(AUTHORIZATION, "Bearer tok")
                    .body(Body::from("{}"))
                    .unwrap(),
            )
            .await
            .unwrap();
        let body = json_body(res).await;
        assert_eq!(body["data"]["taskId"], "task-1");

        // Store and fetch attachment
        let png_bytes = vec![137u8, 80, 78, 71, 13, 10, 26, 10];
        let res = app
            .clone()
            .oneshot(
                Request::post("/api/rpc/store_attachment_cmd")
                    .header(AUTHORIZATION, "Bearer tok")
                    .body(Body::from(
                        json!({"input":{"bytes": png_bytes, "mimeType": "image/png", "fileName": "a.png"}}).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let att = json_body(res).await;
        let id = att["data"]["id"].as_str().unwrap();

        let res = app
            .oneshot(
                Request::get(format!("/api/attachments/{id}"))
                    .header(AUTHORIZATION, "Bearer tok")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(res.headers().get(CONTENT_TYPE).unwrap(), "image/png");
        let bytes = axum::body::to_bytes(res.into_body(), 1024).await.unwrap();
        assert_eq!(bytes.as_ref(), &[137u8, 80, 78, 71, 13, 10, 26, 10]);

        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn login_rate_limit_and_security_headers_protect_public_funnel() {
        let (app, dir) = test_app(Some("real-token"));

        // robots.txt & noindex headers
        let res = app
            .clone()
            .oneshot(Request::get("/robots.txt").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(
            res.headers().get("x-robots-tag").unwrap(),
            "noindex, nofollow, noarchive"
        );
        assert_eq!(res.headers().get("x-frame-options").unwrap(), "DENY");
        let txt = axum::body::to_bytes(res.into_body(), 1024).await.unwrap();
        assert!(std::str::from_utf8(&txt).unwrap().contains("Disallow: /"));

        // 5 wrong login attempts from the same IP → 6th is 429 even with valid token
        for _ in 0..5 {
            let res = app
                .clone()
                .oneshot(
                    Request::post("/api/auth/login")
                        .header(CONTENT_TYPE, "application/json")
                        .header("x-forwarded-for", "203.0.113.9")
                        .body(Body::from(r#"{"token":"bad"}"#))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
        }

        let blocked = app
            .clone()
            .oneshot(
                Request::post("/api/auth/login")
                    .header(CONTENT_TYPE, "application/json")
                    .header("x-forwarded-for", "203.0.113.9")
                    .body(Body::from(r#"{"token":"real-token"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(blocked.status(), StatusCode::TOO_MANY_REQUESTS);

        // Different IP is unaffected
        let other = app
            .oneshot(
                Request::post("/api/auth/login")
                    .header(CONTENT_TYPE, "application/json")
                    .header("x-forwarded-for", "198.51.100.2")
                    .body(Body::from(r#"{"token":"real-token"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(other.status(), StatusCode::OK);

        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn forwarded_headers_only_count_behind_a_local_proxy() {
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", HeaderValue::from_static("1.1.1.1, 203.0.113.9"));
        let local: IpAddr = "127.0.0.1".parse().unwrap();
        let remote: IpAddr = "198.51.100.7".parse().unwrap();
        assert_eq!(client_ip_key(&h, Some(local)), "203.0.113.9");
        assert_eq!(client_ip_key(&h, Some(remote)), "198.51.100.7", "a direct client can't spoof its address");
        assert_eq!(client_ip_key(&HeaderMap::new(), Some(remote)), "198.51.100.7");
    }

    #[tokio::test]
    async fn sessions_expire_reject_old_format_and_can_all_be_revoked() {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        let dir = std::env::temp_dir().join(format!("dailytodo_srv_test_{}", uuid::Uuid::new_v4()));
        let state = ServerState::new(conn, dir.clone(), Some("tok".into()));
        let cookie = state.new_session_cookie().unwrap();
        let with = |v: &str| {
            let mut h = HeaderMap::new();
            h.insert(COOKIE, HeaderValue::from_str(&format!("{SESSION_COOKIE}={v}")).unwrap());
            h
        };
        assert!(state.is_authorized(&with(&cookie)));
        // The v1 cookie was a fixed value that never expired.
        let v1 = hmac_sha256_hex(b"tok", b"dailytodo-session-v1");
        assert!(!state.is_authorized(&with(&v1)));
        // Expired or tampered sessions fail.
        let past = unix_now() - 10;
        let expired = format!("v2.{past}.0.{}", state.session_mac(past, 0).unwrap());
        assert!(!state.is_authorized(&with(&expired)));
        let far = unix_now() + 10 * SESSION_TTL_SECS;
        let forged = format!("v2.{far}.0.{}", cookie.rsplit('.').next().unwrap());
        assert!(!state.is_authorized(&with(&forged)));
        // Sign out everywhere, persisted across restarts.
        state.revoke_all_sessions();
        assert!(!state.is_authorized(&with(&cookie)));
        assert!(state.is_authorized(&with(&state.new_session_cookie().unwrap())));
        let epoch: u64 = dailytodo_core::db::get_kv(&state.rpc.conn.lock(), KV_SESSION_EPOCH).unwrap().unwrap();
        assert_eq!(epoch, 1);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn daily_backup_is_taken_once_and_old_ones_are_pruned() {
        let dir = std::env::temp_dir().join(format!("dailytodo_backup_test_{}", uuid::Uuid::new_v4()));
        let db_path = dir.join("live.sqlite");
        std::fs::create_dir_all(&dir).unwrap();
        let conn = Connection::open(&db_path).unwrap();
        init_schema(&conn).unwrap();
        let bdir = dir.join("backups");
        for day in ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"] {
            assert!(backup_once(&conn, &bdir, day, 3).unwrap().is_some());
        }
        assert!(backup_once(&conn, &bdir, "2026-12-13", 3).unwrap().is_none(), "one snapshot per day");
        let mut names: Vec<String> = std::fs::read_dir(&bdir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        names.sort();
        assert_eq!(names, ["dailytodo-2026-12-11.sqlite", "dailytodo-2026-12-12.sqlite", "dailytodo-2026-12-13.sqlite"]);
        let snap = Connection::open(bdir.join("dailytodo-2026-12-13.sqlite")).unwrap();
        let n: i64 = snap.query_row("SELECT COUNT(*) FROM sections", [], |r| r.get(0)).unwrap();
        assert!(n > 0, "snapshot holds the data");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn agent_state_rpc_reads_updates_and_resets_default_persona() {
        let (app, dir) = test_app(Some("tok"));

        let res = app
            .clone()
            .oneshot(
                Request::post("/api/rpc/get_agent_state_cmd")
                    .header(AUTHORIZATION, "Bearer tok")
                    .body(Body::from("{}"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let init = json_body(res).await;
        let default_persona = init["data"]["persona"].as_str().unwrap().to_string();
        assert!(!default_persona.is_empty());

        let res = app
            .clone()
            .oneshot(
                Request::post("/api/rpc/save_agent_state_cmd")
                    .header(AUTHORIZATION, "Bearer tok")
                    .header(CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({"input":{"persona":"简洁冷静","workingNotes":"周三晚聚餐","updatedAt":""}}).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let saved = json_body(res).await;
        assert_eq!(saved["data"]["persona"], "简洁冷静");
        assert_eq!(saved["data"]["workingNotes"], "周三晚聚餐");

        // Saving empty persona restores default while keeping workingNotes
        let res = app
            .oneshot(
                Request::post("/api/rpc/save_agent_state_cmd")
                    .header(AUTHORIZATION, "Bearer tok")
                    .header(CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({"input":{"persona":"","workingNotes":"周三晚聚餐","updatedAt":""}}).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let reset = json_body(res).await;
        assert_eq!(reset["data"]["persona"], default_persona);
        assert_eq!(reset["data"]["workingNotes"], "周三晚聚餐");

        let _ = std::fs::remove_dir_all(dir);
    }
}
