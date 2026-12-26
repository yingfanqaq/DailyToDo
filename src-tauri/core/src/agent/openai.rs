//! OpenAI-compatible Chat Completions provider (DeepSeek, and most others).
//!
//! DeepSeek specifics handled here:
//! * thinking mode is toggled with `{"thinking": {"type": "enabled" | "disabled"}}`
//!   plus `reasoning_effort` ("low" | "high" | "max");
//! * with tools, every earlier assistant message must carry its
//!   `reasoning_content` back, so we always serialise it when present;
//! * while a streamed request is queued, it sends `: keep-alive` comment lines.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use async_trait::async_trait;
use once_cell::sync::Lazy;
use serde_json::{json, Value};

use super::llm::{ChatMessage, ChatRequest, ChatResponse, LlmProvider, OnDelta, Role, StreamDelta, ToolCall, Usage};

/// Longest silence tolerated inside a stream, and the cap for a whole streamed reply.
/// Deep-thinking replies can legitimately run past the 180 s used for plain calls.
const STREAM_IDLE: Duration = Duration::from_secs(90);
const STREAM_TOTAL: Duration = Duration::from_secs(900);

// Reuse connections across steps. A proxy cannot reach a model on this machine's loopback.
static HTTP: Lazy<Result<reqwest::Client, String>> = Lazy::new(|| client(false));
static LOCAL_HTTP: Lazy<Result<reqwest::Client, String>> = Lazy::new(|| client(true));

fn client(local: bool) -> Result<reqwest::Client, String> {
    let builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .connect_timeout(Duration::from_secs(15));
    let builder = if local {
        builder.no_proxy().redirect(reqwest::redirect::Policy::none())
    } else {
        builder
    };
    builder
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {e}"))
}

fn is_loopback(base: &str) -> bool {
    reqwest::Url::parse(base).ok().is_some_and(|url| {
        let host = url.host_str().unwrap_or_default();
        host == "localhost" || host.trim_matches(['[', ']']).parse::<std::net::IpAddr>().is_ok_and(|ip| ip.is_loopback())
    })
}

pub struct OpenAiCompatProvider {
    base_url: String,
    api_key: String,
    client: reqwest::Client,
}

impl OpenAiCompatProvider {
    pub fn new(base_url: &str, api_key: &str) -> Result<Self, String> {
        let client = if is_loopback(base_url.trim()) { LOCAL_HTTP.clone()? } else { HTTP.clone()? };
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
            usage: parse_usage(&v["usage"]),
        })
    }

    /// One streamed attempt. The error says whether trying again can help.
    async fn stream_once(&self, body: &Value, on_delta: OnDelta<'_>) -> Result<ChatResponse, StreamError> {
        let request = self.client.post(self.endpoint()).bearer_auth(&self.api_key).timeout(STREAM_TOTAL).json(body);
        let mut resp = request.send().await.map_err(|e| StreamError::Retry(format!("网络请求失败: {e}")))?;
        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().await.unwrap_or_default();
            let msg = format!("模型接口返回 {status}: {}", truncate(&text, 300));
            return Err(match status.as_u16() {
                429 | 500..=599 => StreamError::Retry(msg),
                400 | 422 => StreamError::Unsupported,
                _ => StreamError::Fatal(msg),
            });
        }
        let is_json = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.starts_with("application/json"));
        if is_json {
            // The backend ignored `stream` and answered in one piece.
            let text = resp.text().await.map_err(|e| StreamError::Retry(format!("读取模型响应失败: {e}")))?;
            return Self::parse_response(&text).map_err(StreamError::Fatal);
        }
        let mut reply = StreamedReply::default();
        // Split on raw newlines: a chunk may end in the middle of a multi-byte character.
        let mut buf: Vec<u8> = Vec::new();
        loop {
            let chunk = tokio::time::timeout(STREAM_IDLE, resp.chunk())
                .await
                .map_err(|_| StreamError::Retry("模型太久没有回应".to_string()))?
                .map_err(|e| StreamError::Retry(format!("读取模型响应失败: {e}")))?;
            let ended = chunk.is_none();
            buf.extend_from_slice(chunk.as_deref().unwrap_or(b"\n"));
            while let Some(end) = buf.iter().position(|b| *b == b'\n') {
                let line: Vec<u8> = buf.drain(..=end).collect();
                reply.push_line(String::from_utf8_lossy(&line).trim(), on_delta).map_err(StreamError::Retry)?;
            }
            if ended || reply.done {
                return reply.finish().map_err(StreamError::Retry);
            }
        }
    }
}

enum StreamError {
    Retry(String),
    /// The request was refused; it may be fine without the streaming options.
    Unsupported,
    Fatal(String),
}

fn parse_usage(u: &Value) -> Usage {
    Usage {
        prompt_tokens: u["prompt_tokens"].as_i64().unwrap_or(0),
        completion_tokens: u["completion_tokens"].as_i64().unwrap_or(0),
        // DeepSeek reports prompt_cache_hit_tokens; OpenAI-style APIs use prompt_tokens_details.
        cached_tokens: u["prompt_cache_hit_tokens"]
            .as_i64()
            .or_else(|| u["prompt_tokens_details"]["cached_tokens"].as_i64())
            .unwrap_or(0),
    }
}

/// Puts a reply back together from `data:` lines.
#[derive(Default)]
pub(crate) struct StreamedReply {
    content: String,
    reasoning: String,
    calls: Vec<ToolCall>,
    finish_reason: Option<String>,
    usage: Usage,
    pub(crate) done: bool,
}

impl StreamedReply {
    pub(crate) fn push_line(&mut self, line: &str, on_delta: OnDelta<'_>) -> Result<(), String> {
        let Some(data) = line.strip_prefix("data:").map(str::trim) else {
            return Ok(()); // blank separators and keep-alive comments
        };
        if data == "[DONE]" {
            self.done = true;
            return Ok(());
        }
        let v: Value = serde_json::from_str(data).map_err(|e| format!("解析模型响应失败: {e}"))?;
        if let Some(err) = v.get("error").filter(|e| !e.is_null()) {
            return Err(format!("模型接口返回错误: {}", truncate(err["message"].as_str().unwrap_or(&err.to_string()), 300)));
        }
        if v["usage"].is_object() {
            self.usage = parse_usage(&v["usage"]);
        }
        let choice = &v["choices"][0];
        let delta = &choice["delta"];
        if let Some(t) = delta["reasoning_content"].as_str().filter(|t| !t.is_empty()) {
            self.reasoning.push_str(t);
            on_delta(StreamDelta::Reasoning(t.to_string()));
        }
        if let Some(t) = delta["content"].as_str().filter(|t| !t.is_empty()) {
            self.content.push_str(t);
            on_delta(StreamDelta::Text(t.to_string()));
        }
        for part in delta["tool_calls"].as_array().into_iter().flatten() {
            // The id and name come first; the arguments follow in fragments under the same index.
            let i = part["index"].as_u64().map_or(self.calls.len().saturating_sub(1), |i| i as usize).min(64);
            while self.calls.len() <= i {
                self.calls.push(ToolCall { id: String::new(), name: String::new(), arguments: String::new() });
            }
            let call = &mut self.calls[i];
            if let Some(id) = part["id"].as_str().filter(|s| !s.is_empty()) {
                call.id = id.to_string();
            }
            if let Some(name) = part["function"]["name"].as_str().filter(|s| !s.is_empty()) {
                call.name = name.to_string();
            }
            call.arguments.push_str(part["function"]["arguments"].as_str().unwrap_or_default());
        }
        if let Some(reason) = choice["finish_reason"].as_str() {
            self.finish_reason = Some(reason.to_string());
        }
        Ok(())
    }

    pub(crate) fn finish(self) -> Result<ChatResponse, String> {
        if !self.done && self.finish_reason.is_none() {
            return Err("模型响应中断了".to_string());
        }
        let tool_calls = self
            .calls
            .into_iter()
            .filter(|c| !c.name.is_empty())
            .map(|c| ToolCall {
                id: if c.id.is_empty() { format!("call_{}", uuid::Uuid::new_v4().simple()) } else { c.id },
                name: c.name,
                arguments: if c.arguments.is_empty() { "{}".to_string() } else { c.arguments },
            })
            .collect();
        Ok(ChatResponse {
            message: ChatMessage {
                role: Role::Assistant,
                content: self.content,
                reasoning: Some(self.reasoning).filter(|s| !s.is_empty()),
                tool_calls,
                tool_call_id: None,
            },
            finish_reason: self.finish_reason,
            usage: self.usage,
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

    async fn chat_stream(&self, req: ChatRequest, on_delta: OnDelta<'_>) -> Result<ChatResponse, String> {
        if self.api_key.is_empty() {
            return self.chat(req).await; // reports the missing key
        }
        let mut body = self.build_body(&req);
        body["stream"] = json!(true);
        body["stream_options"] = json!({ "include_usage": true });
        let started = AtomicBool::new(false);
        let relay = |d: StreamDelta| {
            started.store(true, Ordering::Relaxed);
            on_delta(d);
        };
        let mut last_err = String::new();
        for attempt in 0..3u32 {
            if attempt > 0 {
                tokio::time::sleep(Duration::from_millis(1200 * 2u64.pow(attempt - 1))).await;
                if started.swap(false, Ordering::Relaxed) {
                    on_delta(StreamDelta::Restart);
                }
            }
            match self.stream_once(&body, &relay).await {
                Ok(resp) => return Ok(resp),
                Err(StreamError::Retry(e)) => last_err = e,
                Err(StreamError::Unsupported) => return self.chat(req).await,
                Err(StreamError::Fatal(e)) => return Err(e),
            }
        }
        Err(last_err)
    }
}
