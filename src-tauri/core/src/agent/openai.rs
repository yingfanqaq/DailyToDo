//! OpenAI-compatible Chat Completions provider (DeepSeek, and most others).
//!
//! DeepSeek specifics handled here:
//! * thinking mode is toggled with `{"thinking": {"type": "enabled" | "disabled"}}`
//!   plus `reasoning_effort` ("low" | "high" | "max");
//! * with tools, every earlier assistant message must carry its
//!   `reasoning_content` back, so we always serialise it when present.

use std::time::Duration;

use async_trait::async_trait;
use serde_json::{json, Value};

use super::llm::{ChatMessage, ChatRequest, ChatResponse, LlmProvider, Role, ToolCall, Usage};

pub struct OpenAiCompatProvider {
    base_url: String,
    api_key: String,
    client: reqwest::Client,
}

impl OpenAiCompatProvider {
    pub fn new(base_url: &str, api_key: &str) -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(180))
            .connect_timeout(Duration::from_secs(15))
            .build()
            .map_err(|e| format!("初始化 HTTP 客户端失败: {e}"))?;
        Ok(Self { base_url: base_url.trim().to_string(), api_key: api_key.trim().to_string(), client })
    }

    fn is_deepseek(&self) -> bool {
        self.base_url.contains("deepseek")
    }

    pub fn endpoint(&self) -> String {
        let trimmed = self.base_url.trim_end_matches('/');
        let base = if trimmed.is_empty() { "https://api.deepseek.com" } else { trimmed };
        if base.ends_with("/chat/completions") {
            base.to_string()
        } else if base.ends_with("/v1") || base.ends_with("/v1beta") || base.contains("deepseek.com") {
            // DeepSeek serves the OpenAI-compatible API at the root; "/compatible-mode/v1" ends in /v1 too.
            format!("{base}/chat/completions")
        } else {
            format!("{base}/v1/chat/completions")
        }
    }

    pub fn build_body(&self, req: &ChatRequest) -> Value {
        let messages: Vec<Value> = req.messages.iter().map(|m| self.encode_message(m, req.thinking)).collect();
        let mut body = json!({ "model": req.model, "messages": messages });
        if !req.tools.is_empty() {
            body["tools"] = Value::Array(
                req.tools
                    .iter()
                    .map(|t| json!({ "type": "function", "function": { "name": t.name, "description": t.description, "parameters": t.parameters } }))
                    .collect(),
            );
            body["tool_choice"] = json!("auto");
        }
        if self.is_deepseek() {
            body["thinking"] = json!({ "type": if req.thinking { "enabled" } else { "disabled" } });
        }
        if req.thinking {
            body["reasoning_effort"] = json!(req.effort);
        } else if let Some(t) = req.temperature {
            body["temperature"] = json!(t);
        }
        if req.json_mode {
            body["response_format"] = json!({ "type": "json_object" });
        }
        if let Some(mt) = req.max_tokens {
            body["max_tokens"] = json!(mt);
        }
        body
    }

    fn encode_message(&self, m: &ChatMessage, thinking: bool) -> Value {
        match m.role {
            Role::System => json!({ "role": "system", "content": m.content }),
            Role::User => json!({ "role": "user", "content": m.content }),
            Role::Tool => json!({ "role": "tool", "tool_call_id": m.tool_call_id, "content": m.content }),
            Role::Assistant => {
                let mut v = json!({ "role": "assistant", "content": m.content });
                if !m.tool_calls.is_empty() {
                    v["tool_calls"] = Value::Array(
                        m.tool_calls
                            .iter()
                            .map(|c| json!({ "id": c.id, "type": "function", "function": { "name": c.name, "arguments": c.arguments } }))
                            .collect(),
                    );
                }
                if self.is_deepseek() && thinking {
                    v["reasoning_content"] = json!(m.reasoning.clone().unwrap_or_default());
                }
                v
            }
        }
    }

    pub fn parse_response(text: &str) -> Result<ChatResponse, String> {
        let v: Value = serde_json::from_str(text).map_err(|e| format!("解析模型响应失败: {e}"))?;
        let choice = v["choices"].get(0).ok_or_else(|| format!("模型响应里没有 choices: {}", truncate(text, 200)))?;
        let msg = &choice["message"];
        let tool_calls = msg["tool_calls"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(|c| {
                        let name = c["function"]["name"].as_str()?.to_string();
                        let args = match &c["function"]["arguments"] {
                            Value::String(s) => s.clone(),
                            Value::Null => "{}".to_string(),
                            other => other.to_string(),
                        };
                        Some(ToolCall {
                            id: c["id"].as_str().map(str::to_string).unwrap_or_else(|| format!("call_{}", uuid::Uuid::new_v4().simple())),
                            name,
                            arguments: args,
                        })
                    })
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        Ok(ChatResponse {
            message: ChatMessage {
                role: Role::Assistant,
                content: msg["content"].as_str().unwrap_or_default().to_string(),
                reasoning: msg["reasoning_content"].as_str().map(str::to_string).filter(|s| !s.is_empty()),
                tool_calls,
                tool_call_id: None,
            },
            finish_reason: choice["finish_reason"].as_str().map(str::to_string),
            usage: Usage {
                prompt_tokens: v["usage"]["prompt_tokens"].as_i64().unwrap_or(0),
                completion_tokens: v["usage"]["completion_tokens"].as_i64().unwrap_or(0),
                // DeepSeek reports prompt_cache_hit_tokens; OpenAI-style APIs use prompt_tokens_details.
                cached_tokens: v["usage"]["prompt_cache_hit_tokens"]
                    .as_i64()
                    .or_else(|| v["usage"]["prompt_tokens_details"]["cached_tokens"].as_i64())
                    .unwrap_or(0),
            },
        })
    }
}

fn truncate(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

#[async_trait]
impl LlmProvider for OpenAiCompatProvider {
    fn describe(&self) -> String {
        format!("openai_compat@{}", self.base_url)
    }

    async fn chat(&self, req: ChatRequest) -> Result<ChatResponse, String> {
        if self.api_key.is_empty() {
            return Err("还没有配置 API Key —— 去「设置 → AI 模型」填一下就好。".to_string());
        }
        let body = self.build_body(&req);
        let url = self.endpoint();
        let mut last_err = String::new();
        for attempt in 0..3u32 {
            if attempt > 0 {
                tokio::time::sleep(Duration::from_millis(1200 * 2u64.pow(attempt - 1))).await;
            }
            let resp = match self.client.post(&url).bearer_auth(&self.api_key).json(&body).send().await {
                Ok(r) => r,
                Err(e) => {
                    last_err = format!("网络请求失败: {e}");
                    continue;
                }
            };
            let status = resp.status();
            let text = resp.text().await.map_err(|e| format!("读取模型响应失败: {e}"))?;
            if status.is_success() {
                return Self::parse_response(&text);
            }
            last_err = format!("模型接口返回 {status}: {}", truncate(&text, 300));
            let retryable = status.as_u16() == 429 || status.is_server_error();
            if !retryable {
                break;
            }
        }
        Err(last_err)
    }
}
