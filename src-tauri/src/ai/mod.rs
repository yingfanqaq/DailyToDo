use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use crate::models::{
    AiConfig, AiHabitBatchResponse, AiHabitMatch, AiPlanProposal, AiPlanProposalTask,
    AiPlanResponse, CmdResult, Goal, HabitGroup, LoadCalibration, PlaybookStep, Section, TaskItem,
};

#[derive(Debug, Deserialize)]
struct ChatCompletionResponse {
    choices: Vec<ChatChoice>,
}

#[derive(Debug, Deserialize)]
struct ChatChoice {
    message: ChatMessage,
}

#[derive(Debug, Deserialize)]
struct ChatMessage {
    content: Option<String>,
}

#[derive(Debug, Serialize)]
struct ChatRequest<'a> {
    model: &'a str,
    messages: Vec<serde_json::Value>,
    temperature: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    response_format: Option<serde_json::Value>,
}

fn build_endpoint(base_url: &str) -> String {
    let trimmed = base_url.trim().trim_end_matches('/');
    let base = if trimmed.is_empty() {
        "https://api.deepseek.com"
    } else {
        trimmed
    };
    if base.ends_with("/chat/completions") {
        base.to_string()
    } else if base.ends_with("/v1") {
        format!("{base}/chat/completions")
    } else {
        format!("{base}/v1/chat/completions")
    }
}

async fn call_deepseek(
    config: &AiConfig,
    system_prompt: &str,
    user_prompt: &str,
    json_mode: bool,
    temperature: f32,
) -> CmdResult<String> {
    let key = config.api_key.trim();
    if key.is_empty() {
        return Err("尚未配置 DeepSeek API Key，请前往「设置」页填写。".to_string());
    }
    let model = if config.model.trim().is_empty() {
        "deepseek-chat"
    } else {
        config.model.trim()
    };
    let url = build_endpoint(&config.base_url);

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {e}"))?;

    let is_reasoner = model.contains("reasoner");
    let body = ChatRequest {
        model,
        messages: vec![
            json!({ "role": "system", "content": system_prompt }),
            json!({ "role": "user", "content": user_prompt }),
        ],
        temperature: if is_reasoner { 1.0 } else { temperature },
        response_format: if json_mode && !is_reasoner {
            Some(json!({ "type": "json_object" }))
        } else {
            None
        },
    };

    let resp = client
        .post(&url)
        .bearer_auth(key)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("请求 DeepSeek 接口失败: {e}"))?;

    let status = resp.status();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("读取 DeepSeek 响应失败: {e}"))?;

    if !status.is_success() {
        return Err(format!("DeepSeek 返回错误 ({status}): {}", text.chars().take(240).collect::<String>()));
    }

    let parsed: ChatCompletionResponse =
        serde_json::from_str(&text).map_err(|e| format!("解析响应 JSON 失败: {e}"))?;
    let content = parsed
        .choices
        .into_iter()
        .next()
        .and_then(|c| c.message.content)
        .unwrap_or_default();
    if content.trim().is_empty() {
        return Err("DeepSeek 返回了空内容".to_string());
    }
    Ok(content)
}

fn extract_json_block(raw: &str) -> &str {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("```json") {
        if let Some(end) = rest.rfind("```") {
            return rest[..end].trim();
        }
    }
    if let Some(rest) = trimmed.strip_prefix("```") {
        if let Some(end) = rest.rfind("```") {
            return rest[..end].trim();
        }
    }
    if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if start <= end {
            return &trimmed[start..=end];
        }
    }
    trimmed
}

pub async fn test_connection(config: &AiConfig) -> CmdResult<String> {
    let reply = call_deepseek(
        config,
        "你是连接测试助手，请只回复 OK。",
        "ping",
        false,
        0.0,
    )
    .await?;
    Ok(format!("连接成功：{}", reply.trim().chars().take(40).collect::<String>()))
}

#[derive(Debug, Deserialize)]
struct RawPlanResponse {
    #[serde(default)]
    calibration_note: Option<String>,
    #[serde(default, alias = "calibrationNote")]
    calibration_note_camel: Option<String>,
    #[serde(default)]
    proposals: Vec<RawProposal>,
    #[serde(default)]
    memory_suggestion: Option<String>,
    #[serde(default, alias = "memorySuggestion")]
    memory_suggestion_camel: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawProposal {
    #[serde(default)]
    label: String,
    #[serde(default)]
    rationale: String,
    #[serde(default)]
    tasks: Vec<RawProposalTask>,
}

#[derive(Debug, Deserialize)]
struct RawProposalTask {
    #[serde(default, alias = "sectionName")]
    section_name: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    tier: String,
    #[serde(default, alias = "estMinutes")]
    est_minutes: Option<i64>,
    #[serde(default)]
    points: Option<f64>,
    #[serde(default)]
    steps: Vec<RawProposalStep>,
    #[serde(default, alias = "goalId")]
    goal_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawProposalStep {
    #[serde(default)]
    title: String,
    #[serde(default, alias = "estMinutes")]
    est_minutes: Option<i64>,
}

pub struct PlanPromptContext {
    pub plan_date: String,
    pub mode: String, // "plan" | "disruption"
    pub user_prompt: String,
    pub user_profile: String,
    pub sections: Vec<Section>,
    pub goals: Vec<Goal>,
    pub current_tasks: Vec<TaskItem>,
    pub calibration: LoadCalibration,
}

pub async fn propose_day_plan(
    config: &AiConfig,
    ctx: PlanPromptContext,
) -> CmdResult<AiPlanResponse> {
    let section_names: Vec<String> = ctx.sections.iter().map(|s| s.name.clone()).collect();
    let section_by_id: std::collections::HashMap<&str, &str> = ctx
        .sections
        .iter()
        .map(|s| (s.id.as_str(), s.name.as_str()))
        .collect();

    let goals_summary: Vec<serde_json::Value> = ctx
        .goals
        .iter()
        .map(|g| {
            json!({
                "id": g.id,
                "section": section_by_id.get(g.section_id.as_str()).copied().unwrap_or("默认"),
                "title": g.title,
                "kind": g.kind,
                "deadline": g.deadline_date,
                "estMinutes": g.default_est_minutes,
                "points": g.default_points,
                "notes": g.notes,
                "playbookSteps": g.playbook_steps.iter().map(|s| json!({
                    "title": s.title, "estMinutes": s.est_minutes
                })).collect::<Vec<_>>()
            })
        })
        .collect();

    let current_summary: Vec<serde_json::Value> = ctx
        .current_tasks
        .iter()
        .map(|t| {
            json!({
                "section": section_by_id.get(t.section_id.as_str()).copied().unwrap_or("默认"),
                "title": t.title,
                "tier": t.tier,
                "status": t.status,
                "estMinutes": t.est_minutes,
                "points": t.points
            })
        })
        .collect();

    let system_prompt = r#"你是一个温和、清醒、极具同理心的个人手账规划副驾驶。
你的核心原则：
1. 帮用户克服“计划谬误”：每套方案里，主线任务(tier="core")严格控制在 1~3 件以内，其余放入余力加分(tier="bonus")。
2. 具体可执行：把抽象目标具体化成明确动作；如果目标带有 playbookSteps（方法步骤），完整继承或按用户剩余时间智能裁剪步骤；简单任务（如背单词）保持 steps=[]。
3. 尊重疲惫信号：如果近几天体感为 strained/fatigued，主动提出更轻盈的方案并温和提醒。
4. 给出 2~3 套有明显风格区分的方案（例如：方案A 保主线 / 方案B 缩量兼顾 / 方案C 轻载恢复），让用户做选择题。
5. 当处于「突发有变(disruption)」模式时，保留已经 status="done" 的任务不要删，只调整或削减 pending 任务。
6. 只输出严格合法的 JSON，不要任何额外解释文字。

JSON Schema:
{
  "calibrationNote": "可选，1~2句温柔的现实负载或疲劳校准提醒，没有则为 null",
  "proposals": [
    {
      "label": "方案A · 保主线",
      "rationale": "一句简短理由",
      "tasks": [
        {
          "sectionName": "必须优先复用已有板块名，必要时可新建简短板块名",
          "title": "具体可执行的任务名",
          "tier": "core 或 bonus",
          "estMinutes": 30,
          "points": 20,
          "goalId": "若来自某个目标则填其 id，否则 null",
          "steps": [{"title": "步骤名", "estMinutes": 6}]
        }
      ]
    }
  ],
  "memorySuggestion": "可选，若用户在本次输入中提到了值得长期记住的新阶段变化/方法偏好，提炼成1句简短建议，否则 null"
}"#;

    let user_payload = json!({
        "planDate": ctx.plan_date,
        "mode": ctx.mode,
        "userInput": ctx.user_prompt,
        "userStageProfile": ctx.user_profile,
        "availableSections": section_names,
        "goalsAndRoutines": goals_summary,
        "currentDayTasks": current_summary,
        "last7DaysCalibration": {
            "avgCompletedCount": ctx.calibration.avg_completed_count_7d,
            "avgCompletedMinutes": ctx.calibration.avg_completed_minutes_7d,
            "recentFeelings": ctx.calibration.recent_feelings,
            "burnoutWarning": ctx.calibration.burnout_warning
        }
    });

    let raw = call_deepseek(
        config,
        system_prompt,
        &serde_json::to_string_pretty(&user_payload).unwrap_or_default(),
        true,
        0.5,
    )
    .await?;

    let cleaned = extract_json_block(&raw);
    let parsed: RawPlanResponse = serde_json::from_str(cleaned)
        .map_err(|e| format!("解析 AI 规划方案失败: {e}\n原始返回: {}", cleaned.chars().take(300).collect::<String>()))?;

    let proposals: Vec<AiPlanProposal> = parsed
        .proposals
        .into_iter()
        .enumerate()
        .filter(|(_, p)| !p.tasks.is_empty())
        .map(|(idx, p)| {
            let tasks: Vec<AiPlanProposalTask> = p
                .tasks
                .into_iter()
                .filter(|t| !t.title.trim().is_empty())
                .map(|t| {
                    let est = t.est_minutes.unwrap_or(30).clamp(5, 360);
                    let pts = t.points.unwrap_or(15.0).clamp(0.0, 200.0);
                    let tier = if t.tier == "core" { "core" } else { "bonus" }.to_string();
                    let steps = t
                        .steps
                        .into_iter()
                        .filter(|s| !s.title.trim().is_empty())
                        .map(|s| PlaybookStep {
                            id: Uuid::new_v4().to_string(),
                            title: s.title.trim().to_string(),
                            est_minutes: s.est_minutes.filter(|m| *m > 0),
                            done: false,
                        })
                        .collect();
                    AiPlanProposalTask {
                        section_name: if t.section_name.trim().is_empty() {
                            section_names.first().cloned().unwrap_or_else(|| "默认".into())
                        } else {
                            t.section_name.trim().to_string()
                        },
                        title: t.title.trim().to_string(),
                        tier,
                        est_minutes: est,
                        points: pts,
                        steps,
                        goal_id: t.goal_id.filter(|s| !s.trim().is_empty()),
                    }
                })
                .collect();
            let estimated_minutes: i64 = tasks.iter().map(|t| t.est_minutes).sum();
            AiPlanProposal {
                id: format!("proposal-{}", idx + 1),
                label: if p.label.trim().is_empty() {
                    format!("方案 {}", idx + 1)
                } else {
                    p.label.trim().to_string()
                },
                rationale: p.rationale.trim().to_string(),
                estimated_minutes,
                tasks,
            }
        })
        .collect();

    if proposals.is_empty() {
        return Err("AI 未生成有效方案，请换一种说法重试。".to_string());
    }

    Ok(AiPlanResponse {
        calibration_note: parsed.calibration_note.or(parsed.calibration_note_camel),
        proposals,
        memory_suggestion: parsed.memory_suggestion.or(parsed.memory_suggestion_camel),
    })
}

#[derive(Debug, Deserialize)]
struct RawHabitBatchResponse {
    #[serde(default)]
    matches: Vec<RawHabitMatch>,
    #[serde(default, alias = "unmatchedNote")]
    unmatched_note: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawHabitMatch {
    #[serde(default, alias = "groupId")]
    group_id: String,
    #[serde(default, alias = "optionId")]
    option_id: String,
    #[serde(default)]
    count: i64,
    #[serde(default)]
    reason: String,
}

pub async fn parse_habit_batch(
    config: &AiConfig,
    habits: &[HabitGroup],
    user_text: &str,
) -> CmdResult<AiHabitBatchResponse> {
    if habits.is_empty() {
        return Err("习惯库为空，请先添加至少一个习惯。".to_string());
    }

    let catalog: Vec<serde_json::Value> = habits
        .iter()
        .map(|g| {
            json!({
                "groupId": g.id,
                "name": g.name,
                "mode": g.mode,
                "options": g.options.iter().map(|o| json!({
                    "optionId": o.id,
                    "label": o.label,
                    "points": o.points,
                    "dailyLimit": o.daily_limit
                })).collect::<Vec<_>>()
            })
        })
        .collect();

    let system_prompt = r#"你是习惯批量打卡解析助手。根据用户的一句话描述，对照习惯库(catalog)精准匹配对应的 groupId、optionId 和次数 count。
规则：
1. 只匹配 catalog 中真实存在的 groupId 和 optionId，绝不编造 ID。
2. tiered 互斥习惯（如睡眠时间）count 固定为 1。
3. 未能匹配的内容简要写在 unmatchedNote 中。
4. 只返回严格合法的 JSON：
{
  "matches": [{"groupId": "...", "optionId": "...", "count": 2, "reason": "简短依据"}],
  "unmatchedNote": null
}"#;

    let user_payload = json!({
        "catalog": catalog,
        "userText": user_text
    });

    let raw = call_deepseek(
        config,
        system_prompt,
        &serde_json::to_string_pretty(&user_payload).unwrap_or_default(),
        true,
        0.1,
    )
    .await?;

    let parsed: RawHabitBatchResponse = serde_json::from_str(extract_json_block(&raw))
        .map_err(|e| format!("解析 AI 习惯匹配失败: {e}"))?;

    let mut verified: Vec<AiHabitMatch> = Vec::new();
    for m in parsed.matches {
        if m.count <= 0 {
            continue;
        }
        if let Some(group) = habits.iter().find(|g| g.id == m.group_id) {
            if let Some(opt) = group.options.iter().find(|o| o.id == m.option_id) {
                let cnt = if group.mode == "tiered" { 1 } else { m.count };
                verified.push(AiHabitMatch {
                    group_id: group.id.clone(),
                    group_name: group.name.clone(),
                    option_id: opt.id.clone(),
                    option_label: opt.label.clone(),
                    count: cnt,
                    points_delta: opt.points * cnt as f64,
                    reason: m.reason,
                });
            }
        }
    }

    Ok(AiHabitBatchResponse {
        matches: verified,
        unmatched_note: parsed.unmatched_note,
    })
}

pub async fn draft_daily_journal(
    config: &AiConfig,
    entry_date: &str,
    completed_tasks: &[String],
    habit_summary: &[String],
    quick_notes: &[String],
    feeling: Option<&str>,
) -> CmdResult<String> {
    let system_prompt = "你是一个温暖克制的手账整理助手。根据用户今日完成的具体任务、习惯打卡、随手速记和体感印章，整理成 3~5 句简洁真诚、第一人称的中文手账日记（纯 Markdown 文本，不要浮夸鸡汤，不要说教）。";
    let payload = json!({
        "date": entry_date,
        "feeling": feeling,
        "completedTasks": completed_tasks,
        "habits": habit_summary,
        "quickNotes": quick_notes
    });
    call_deepseek(
        config,
        system_prompt,
        &serde_json::to_string_pretty(&payload).unwrap_or_default(),
        false,
        0.6,
    )
    .await
}

pub async fn generate_period_review(
    config: &AiConfig,
    period_type: &str,
    period_key: &str,
    user_profile: &str,
    metrics_json: &str,
) -> CmdResult<String> {
    let system_prompt = r#"你是一个温暖、客观、数据驱动的个人成长复盘伙伴。
根据用户的周期行为数据（各板块完成量、耗时、舒适产出区、体感分布、延期原因等）写一份结构清爽的中文 Markdown 复盘报告：
1. 先肯定实打实的累计推进（具体到数字和板块）；
2. 指出 1~2 个真实的节奏观察（例如排几件事最舒适、哪类容易延期、是否有疲劳信号）；
3. 给出 2 条具体可落地的下周期微调建议。
语气像懂你的老朋友，克制、不居高临下、不写空洞鸡汤，总字数控制在 350~550 字。"#;
    let payload = json!({
        "periodType": period_type,
        "periodKey": period_key,
        "userStageProfile": user_profile,
        "metrics": serde_json::from_str::<serde_json::Value>(metrics_json).unwrap_or(json!({}))
    });
    call_deepseek(
        config,
        system_prompt,
        &serde_json::to_string_pretty(&payload).unwrap_or_default(),
        false,
        0.6,
    )
    .await
}
