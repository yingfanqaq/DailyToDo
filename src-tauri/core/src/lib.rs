//! DailyTodo core library.
//!
//! Everything that does not need a window lives here so it can be unit-tested
//! headlessly: SQLite storage + migrations, the planning domain (routines,
//! weekly budgets, scheduler, reviews) and the AI agent engine.

pub mod agent;
pub mod ai;
pub mod db;
pub mod domain;
pub mod models;
