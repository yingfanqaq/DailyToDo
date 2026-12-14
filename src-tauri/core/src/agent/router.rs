//! Model routing: which profile serves which purpose.
//!
//! The routing table is fixed in code for now (chat & quick ops → fast model,
//! weekly planning & period reviews → deep model), but `AiConfig.routing` can
//! override any purpose, and new providers only need a [`ProviderFactory`].

use std::sync::Arc;

use serde::{Deserialize, Serialize};

use super::llm::LlmProvider;
use super::openai::OpenAiCompatProvider;
use crate::models::{default_profiles, AiConfig, ModelProfile};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Purpose {
    /// Conversational agent with tools.
    Chat,
    /// Weekly planning / rebalancing with tools.
    Planning,
    /// Morning speech bubble (no tools).
    Brief,
    /// Distil long-term memories at the end of a day.
    Reflection,
    /// Journal drafts, habit parsing and other one-shot helpers.
    Quick,
    /// Weekly / monthly written reviews.
    Review,
}

impl Purpose {
    pub fn as_str(&self) -> &'static str {
        match self {
            Purpose::Chat => "chat",
            Purpose::Planning => "planning",
            Purpose::Brief => "brief",
            Purpose::Reflection => "reflection",
            Purpose::Quick => "quick",
            Purpose::Review => "review",
        }
    }

    pub fn parse(s: &str) -> Purpose {
        match s {
            "planning" => Purpose::Planning,
            "brief" => Purpose::Brief,
            "reflection" => Purpose::Reflection,
            "quick" => Purpose::Quick,
            "review" => Purpose::Review,
            _ => Purpose::Chat,
        }
    }

    /// Built-in routing table ("hard-wired for now").
    pub fn default_profile_id(&self) -> &'static str {
        match self {
            Purpose::Planning | Purpose::Review => "pro",
            _ => "flash",
        }
    }
}

/// A profile with credentials and endpoint resolved against the global config.
#[derive(Debug, Clone)]
pub struct ResolvedProfile {
    pub profile: ModelProfile,
    pub base_url: String,
    pub api_key: String,
}

pub fn resolve_profile(config: &AiConfig, purpose: Purpose) -> ResolvedProfile {
    let wanted = config
        .routing
        .get(purpose.as_str())
        .cloned()
        .unwrap_or_else(|| purpose.default_profile_id().to_string());
    let profiles = if config.profiles.is_empty() { default_profiles() } else { config.profiles.clone() };
    let profile = profiles
        .iter()
        .find(|p| p.id == wanted)
        .or_else(|| profiles.first())
        .cloned()
        .unwrap_or_else(|| default_profiles()[0].clone());
    let base_url = if profile.base_url.trim().is_empty() { config.base_url.clone() } else { profile.base_url.clone() };
    let api_key = if profile.api_key.trim().is_empty() { config.api_key.clone() } else { profile.api_key.clone() };
    ResolvedProfile { profile, base_url, api_key }
}

/// Creates providers for resolved profiles. Tests swap in a scripted factory.
pub trait ProviderFactory: Send + Sync {
    fn make(&self, rp: &ResolvedProfile) -> Result<Arc<dyn LlmProvider>, String>;
}

pub struct DefaultProviderFactory;

impl ProviderFactory for DefaultProviderFactory {
    fn make(&self, rp: &ResolvedProfile) -> Result<Arc<dyn LlmProvider>, String> {
        match rp.profile.provider.as_str() {
            "openai_compat" | "" => Ok(Arc::new(OpenAiCompatProvider::new(&rp.base_url, &rp.api_key)?)),
            other => Err(format!("暂不支持的模型接口类型：{other}（目前支持 openai_compat）")),
        }
    }
}

/// Upgrades v2 configs (single `model` field, retired model names) in place.
pub fn normalize_config(mut cfg: AiConfig) -> AiConfig {
    if cfg.profiles.is_empty() {
        cfg.profiles = default_profiles();
    }
    if cfg.base_url.trim().is_empty() {
        cfg.base_url = "https://api.deepseek.com".to_string();
    }
    cfg
}
