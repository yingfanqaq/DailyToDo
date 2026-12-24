//! Provider-neutral chat types. Every model backend implements [`LlmProvider`];
//! the engine never sees vendor JSON.

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    System,
    User,
    Assistant,
    Tool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    /// Raw JSON string, exactly as the model produced it.
    pub arguments: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: Role,
    pub content: String,
    /// Thinking-mode reasoning. Must be echoed back on later requests when tools
    /// are in play (DeepSeek returns 400 otherwise).
    #[serde(default)]
    pub reasoning: Option<String>,
    #[serde(default)]
    pub tool_calls: Vec<ToolCall>,
    #[serde(default)]
    pub tool_call_id: Option<String>,
}

impl ChatMessage {
    pub fn system(content: impl Into<String>) -> Self {
        Self { role: Role::System, content: content.into(), reasoning: None, tool_calls: vec![], tool_call_id: None }
    }
    pub fn user(content: impl Into<String>) -> Self {
        Self { role: Role::User, content: content.into(), reasoning: None, tool_calls: vec![], tool_call_id: None }
    }
    pub fn assistant(content: impl Into<String>) -> Self {
        Self { role: Role::Assistant, content: content.into(), reasoning: None, tool_calls: vec![], tool_call_id: None }
    }
    pub fn tool(call_id: impl Into<String>, content: impl Into<String>) -> Self {
        Self { role: Role::Tool, content: content.into(), reasoning: None, tool_calls: vec![], tool_call_id: Some(call_id.into()) }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolSpec {
    pub name: String,
    pub description: String,
    /// JSON Schema of the arguments object.
    pub parameters: serde_json::Value,
}

#[derive(Debug, Clone)]
pub struct ChatRequest {
    pub model: String,
    pub messages: Vec<ChatMessage>,
    pub tools: Vec<ToolSpec>,
    pub thinking: bool,
    /// "low" | "high" | "max"
    pub effort: String,
    pub temperature: Option<f32>,
    pub json_mode: bool,
    pub max_tokens: Option<u32>,
}

#[derive(Debug, Clone, Default)]
pub struct Usage {
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    /// Part of `prompt_tokens` that hit the provider's prefix cache.
    pub cached_tokens: i64,
}

#[derive(Debug, Clone)]
pub struct ChatResponse {
    pub message: ChatMessage,
    pub finish_reason: Option<String>,
    pub usage: Usage,
}

/// A piece of a reply that is still being generated.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StreamDelta {
    Text(String),
    Reasoning(String),
    /// The connection dropped and the call starts over: forget everything sent so far.
    Restart,
}

pub type OnDelta<'a> = &'a (dyn Fn(StreamDelta) + Send + Sync);

#[async_trait]
pub trait LlmProvider: Send + Sync {
    /// Short identifier for logs / run records, e.g. "openai_compat:deepseek-flash".
    fn describe(&self) -> String;
    async fn chat(&self, req: ChatRequest) -> Result<ChatResponse, String>;
    /// Same result as [`LlmProvider::chat`], but reports the reply while it is being
    /// generated. Backends without streaming simply answer in one piece.
    async fn chat_stream(&self, req: ChatRequest, _on_delta: OnDelta<'_>) -> Result<ChatResponse, String> {
        self.chat(req).await
    }
}
