//! Dev helper: print the agent's system prompt and per-turn context for a COPY of a database.
//! Usage: cargo run -p dailytodo-core --example dump_prompt -- /path/to/copy.sqlite [chat|planning]
use dailytodo_core::agent::prompts::{system_prompt, turn_context};
use dailytodo_core::agent::router::Purpose;
use rusqlite::Connection;

fn main() {
    let path = std::env::args().nth(1).expect("db path");
    let purpose = Purpose::parse(&std::env::args().nth(2).unwrap_or_else(|| "chat".into()));
    let conn = Connection::open(path).expect("open");
    dailytodo_core::db::init_schema(&conn).expect("schema");
    let (p, _) = system_prompt(&conn, purpose, "论文读完了").expect("prompt");
    let ctx = turn_context(&conn).expect("context");
    eprintln!("system chars={} | turn context chars={}", p.chars().count(), ctx.chars().count());
    println!("{p}\n\n======== turn context ========\n{ctx}");
}
