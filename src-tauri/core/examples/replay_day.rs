//! Dev helper: show what the scheduler would plan for a day, on a COPY of a database.
//! Usage: cargo run -p dailytodo-core --example replay_day -- /path/to/copy.sqlite 2026-12-17
use dailytodo_core::db::{init_schema, parse_date, set_today_override};
use dailytodo_core::domain::scheduler::{build_draft, recent_throughput, PlanOptions};
use rusqlite::Connection;

fn main() {
    let mut args = std::env::args().skip(1);
    let path = args.next().expect("db path");
    let date = args.next().expect("date");
    let conn = Connection::open(path).expect("open");
    init_schema(&conn).expect("schema");
    set_today_override(Some(parse_date(&date).unwrap()));
    if let Some(tp) = recent_throughput(&conn, parse_date(&date).unwrap(), 4).unwrap() {
        println!("throughput: {tp:?}");
    }
    let d = build_draft(&conn, &date, &PlanOptions::default()).expect("draft");
    println!("energy={} capacity={} focus={} fragment={}", d.energy, d.capacity_minutes, d.focus_minutes, d.fragment_minutes);
    for it in &d.items {
        println!("  [{:7}] p{} {:>4}m (share {:>3}) {}{}", it.tier, it.priority, it.est_minutes, it.day_share_minutes, it.title, if it.slot == "fragment" { "  (碎片)" } else { "" });
    }
    println!("deferred ({}):", d.deferred.len());
    for it in &d.deferred {
        println!("  - p{} {:>4}m (share {:>3}) {}", it.priority, it.est_minutes, it.day_share_minutes, it.title);
        if let Some(a) = it.meta.get("staleDays") { println!("        stale {a}d"); }
    }
    for n in &d.notes {
        println!("note: {n}");
    }
}
