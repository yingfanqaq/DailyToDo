use std::env;
use std::fs;
use std::net::SocketAddr;
use std::path::PathBuf;

use dailytodo_core::db;
use dailytodo_server::{build_router, ServerState};
use rusqlite::Connection;

#[tokio::main]
async fn main() {
    let bind_raw = env::var("DAILYTODO_BIND").unwrap_or_else(|_| "127.0.0.1:8787".to_string());
    let addr: SocketAddr = bind_raw.parse().unwrap_or_else(|e| {
        eprintln!("无效的 DAILYTODO_BIND ({bind_raw}): {e}");
        std::process::exit(1);
    });

    let data_dir = PathBuf::from(
        env::var("DAILYTODO_DATA_DIR").unwrap_or_else(|_| "/var/lib/dailytodo".to_string()),
    );
    let dist_dir = env::var("DAILYTODO_DIST_DIR")
        .ok()
        .map(PathBuf::from)
        .or_else(|| {
            let default = PathBuf::from("/opt/dailytodo/dist");
            default.exists().then_some(default)
        });

    let allow_no_auth = env::var("DAILYTODO_ALLOW_INSECURE_NO_AUTH")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);
    let auth_token = env::var("DAILYTODO_AUTH_TOKEN")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    if auth_token.is_none() && !allow_no_auth {
        eprintln!("缺少环境变量 DAILYTODO_AUTH_TOKEN（若仅本机调试可设 DAILYTODO_ALLOW_INSECURE_NO_AUTH=1）");
        std::process::exit(1);
    }

    if let Err(e) = fs::create_dir_all(&data_dir) {
        eprintln!("创建数据目录失败 ({}): {e}", data_dir.display());
        std::process::exit(1);
    }
    let db_path = data_dir.join("dailytodo_v2.sqlite");
    let conn = Connection::open(&db_path).unwrap_or_else(|e| {
        eprintln!("打开数据库失败 ({}): {e}", db_path.display());
        std::process::exit(1);
    });
    if let Err(e) = conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;") {
        eprintln!("设置 SQLite PRAGMA 失败: {e}");
        std::process::exit(1);
    }
    if let Err(e) = db::init_schema(&conn) {
        eprintln!("初始化数据库失败: {e}");
        std::process::exit(1);
    }

    let state = ServerState::new(conn, data_dir.clone(), auth_token);
    let app = build_router(state, dist_dir.clone());

    let listener = tokio::net::TcpListener::bind(addr).await.unwrap_or_else(|e| {
        eprintln!("监听 {addr} 失败: {e}");
        std::process::exit(1);
    });
    println!(
        "DailyTodo Server v{} listening on http://{} (data={}, dist={})",
        env!("CARGO_PKG_VERSION"),
        addr,
        data_dir.display(),
        dist_dir
            .as_ref()
            .map(|d| d.display().to_string())
            .unwrap_or_else(|| "none".into())
    );

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("server error");
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            sig.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    println!("DailyTodo Server shutting down cleanly.");
}
