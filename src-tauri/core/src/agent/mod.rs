//! The agent engine: a provider-agnostic LLM layer, model routing, a tool
//! registry over the planning domain, persistent threads, and per-run undo.

pub mod cancel;
pub mod confirmation;
pub mod engine;
pub mod llm;
pub mod openai;
pub mod prompts;
pub mod router;
pub mod store;
pub mod tools;
pub mod undo;

#[cfg(test)]
mod tests;
