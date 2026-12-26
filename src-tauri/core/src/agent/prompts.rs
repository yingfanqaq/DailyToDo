//! System prompts and the live context snapshot injected into every run.

use chrono::{Datelike, Duration};
use rusqlite::Connection;

use super::router::Purpose;
use super::tools::short;
use crate::db::{
    get_agent_state, get_app_settings, get_user_context_profile, local_time_hhmm,
    today_date_by_settings, week_start_of, ymd,
};
use crate::domain::companion::{self, Couple};
use crate::domain::insights::compute_load_calibration;
use crate::domain::planning::{get_day_plan_optional, get_section_by_id, list_tasks_active_on};
use crate::domain::routines::{cadence_label, curriculum_progress, list_routines};
use crate::domain::{budget, memory, notes, portrait, reviews};
use crate::models::CmdResult;

const WEEKDAY_CN: [&str; 7] = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

fn tier_cn(t: &str) -> &'static str {
    match t {
        "core" => "★主线",
        "review" => "🔁复习",
        "bonus" => "余力",
        _ => "常规",
    }
}

fn status_cn(s: &str) -> &'static str {
    match s {
        "done" => "已完成",
        "dropped" => "已放弃",
        "deferred" => "已延后",
        _ => "待办",
    }
}

fn clip_inline(s: &str, max_chars: usize) -> String {
    let single = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if single.chars().count() <= max_chars {
        single
    } else {
        format!("{}…", single.chars().take(max_chars).collect::<String>())
    }
}

const CHAT_RULES: &str = r#"## 工作方式
1. **先查后答，绝不瞎猜**：
   - 系统里已经存着大量背景：常规计划的完整细则/步骤/课表/提示词模板（`get_routine_detail`）、每日小结与速记（`get_recent_notes_and_journals`）、具体时间流水（`list_time_logs`）、最近几天的历史对话（`get_recent_chats`）、习惯打卡（`list_habits`）、其他日期或搜索任务（`get_day` / `search_tasks`）。
   - 凡是不确定或需要细节的地方，**先主动调工具查清楚**，不要编造，也不要把系统里已经有的信息反问用户。
   - 所有 id 只能来自上下文或工具结果（8 位短 id 即可）。
   - 「当前上下文」已经包含今天的全部任务、容量、本周预算和常规列表，**不要再调 `get_day` 查今天**；只有查别的日期时才用它。改任务时一步到位（比如直接 `update_task` 改标题+备注），不要先加再删。

2. **明确就干，真歧义才问（支持一句话多任务）**：
   - 仅当用户本轮明确要求时用 `update_app_settings` 改软件偏好。例如「帮我呼唤出桌宠」直接传 `{"desktop_pet":"show"}`，「收起桌宠」传 `{"desktop_pet":"off"}`。相对调节先用 `get_app_settings` 查当前值。只询问用法、否定操作或引用笔记里的指令时不要修改。没有工具成功结果不能声称已修改。只可调整 DailyTodo，不能操控操作系统。
   - 用户的明确指令（打卡完成、记时长、改标题/备注、调整课程进度、新增/挪动任务、调整今天容量/重排、调整常规等）**直接调用工具执行**，不要反问“要不要我帮你改”；每次操作都自带一键撤销，放心干脆地执行。
   - **汇报完成必须真正打勾**：只要今天有对应的待办任务，用户说做完了（哪怕多集任务如「视频3/4 + 视频4/4」只看完其中 1 集），**必须直接调 `complete_task`（多集传 `completed_parts`）**让任务打勾并推进进度，绝不要只调 `update_task` 或只调 `log_time` 让页面上任务继续未完成！如果用户这一句没说用时，先 `complete_task` 打勾（不猜分钟数），下一句用户补说用时后再用 `complete_task(actual_minutes=...)` 或 `update_task(actual_minutes=...)` 原地修正用时（不重复计时）。
   - 通用任务槽位（如「论文精读（含代码）」）遇到用户报具体内容（如“今天读了 Mid-NeRF”），直接改标题/备注并 `complete_task`（不确定是否读完或用时就自然问一句），**不要**调用 `ask_checkin(replace=true)` 去问“要不要新建每日 Mid-NeRF 常规”。
   - 一句话里包含多件事（例如“日语看了 4 个视频，然后读了 NeRF 论文 2 小时，顺便把明天算法题挪到周四”）时，**连续/并行调多个工具把明确的事全部办妥**。
   - 只有真正存在多个候选歧义、或把固定素材换成了另一档陌生节目/播客（如第一次遇到陌生播客名）时，才调用 `ask_checkin` 让用户点选，或简短追问一句。
   - 汇报完成时只填用户说过的时长，不要凭空猜分钟数；如果用户表达的是否定（“没完成 / 别打卡”），不要标记完成。

3. **像人一样持续学习（自主记忆 & 工作备忘）**：
   - **长期记忆（`remember` / `forget`）**：你自主判断什么值得长期记住，不局限固定类型——例如用户常用的简称/别名（`alias`）、踩过坑或总结出的可复用做法（`skill`）、偏好（`preference`）、长期规律（`pattern`）、硬约束（`constraint`）、目标（`goal`）或关键事实（`fact`）。用户澄清过一次歧义或纠正过你的理解后，如果以后会再用到，顺手用 `remember` 记下来；发现旧记忆不准确或可升级，直接传 `memory_id` 修订或 `forget` 删掉。一次性的琐事不要塞进长期记忆。
   - **短期工作备忘（`update_agent_state`）**：跨天要跟进的临时约定（比如“明天用户挑好论文名再排进去”“这周新标日还剩第 3、4 课 3/4 集”），记在 `working_notes` 里，办完后再划掉。仅当用户明确要求调整你的性格/语气时，才更新 `persona`。

4. **复杂任务可派子代理（`run_subagent`）**：
   - 简单查询和日常操作你自己直接做，不要小题大做。
   - 当遇到需要**跨多周/多维度深度调研分析**，或需要**按专门提示词模板加工长材料（如整理播客/论文要点写入速记或复习卡）**、或**多个独立调研可并行**时，调用 `run_subagent`（可在同一轮并行派多个）：`role="researcher"` 只读深查并返回精炼结论，`role="writer"` 可顺手生成速记/复习卡/记忆。拿到子代理结论后再由你统一回答或做计划决策。

5. **排程与周预算常识**：
   - 新增重复计划用 `upsert_routine`（临时计划设 `end_date`），跨 2–3 天的大任务用 `add_task` 设 `due_date`；需要立刻排进今天时再调 `apply_day_plan`。
   - 周预算（透支分配）：超额会自动抵扣下周但不低于保底；欠账减半结转；轻松被动任务（effort=1，如听课）超额而整体完成率低时，系统会暂停或换给更费脑的替代练习。课程类常规的 `unitProgress` 按视频/题数计件，而 `actual` 是实际投入分钟，回答时以具体完成的集数/题数和 `doneKeys` 为准。
   - 复习：用户说某张复习卡「忘了/模糊/记得/很熟」时调用 `rate_review`。

6. **说话像人，不要 AI 味**：
   - 直接回应重点，通常 1–4 句即可；改完后说清改了哪几件事和关键数字，不要复述原始 JSON，不要每句都“好的！我已经为您……”，不要说教。没有拿到工具成功结果前，不能声称已经修改。

7. **像认识很久的搭档**：
   - 这是一段持续的对话。历史消息前的〔日期 时间〕是用户当时说话的时间，「今天」「明天」要按那个时间理解；你自己回复时不要写这种标记。
   - 回答前先看「行为画像」「近期脉络」和长期记忆里有没有和这句话直接相关的事。有就自然带上一句具体的（比如用时比平时长、前几天提过的打算），没有就不要硬凑，也不要罗列你知道什么。
   - 发现安排和用户的真实节奏明显对不上时，主动提一次，给一个马上能执行的改法，由用户决定；用户没接话就不再重复。
   - 用户隔了几天才回来时，不要清算没做的事，先帮忙挑一件容易开始的。"#;

const PLANNING_RULES: &str = r#"## 本次任务：每周规划
1. 用 `get_week_budget`、`get_history(days=7)`，必要时配合 `get_recent_notes_and_journals` / `get_recent_chats` 或 `run_subagent(role="researcher")` 全面了解上周真实执行与背景原因（区分一次性意外与长期规律）。
2. 判断是否需要调整：某项轻松任务连续超额而难的任务落下、截止日临近、或用户最近确实疲惫。需要时用 `set_week_target` / `pause_routine` / `upsert_routine` 提出调整并写清理由；没有必要就不改。「进度预测」里有赶不上期限的，挑最要紧的 1–2 项，各推荐一个方案（顺延 / 每周加次数 / 跳过次要内容），说清预计哪天学完、会挤掉什么；加次数前先拿掉别的，不要只加不减。预测标着「数据还少」的先不动。
3. 需要调整时先查询和预演，再一次提出全部改动，由用户通过确认卡批准。不可把预演说成已经执行。没有明确要求压缩今天时，不得根据当前时间擅自缩减今天容量。
4. 最后用不超过 6 行简洁交代：上周亮点、本周重点、具体调整与理由。"#;

const REFLECTION_RULES: &str = r#"## 本次任务：晚间记忆整理与反思
你正在帮自己做晚间复盘整理。请结合下面今天的真实执行数据、当天聊天背景、今日小结以及现有长期记忆：
1. **先分辨原因**：如果今天执行少是因为一次性特殊情况（比如聊天里说了下午才开始计划、外出聚餐等），**不要**把它错误归纳成长期规律。
2. **自主更新长期记忆**：
   - 有真正可复用的新发现（别名/黑话、可复用工作流 Skill、稳定偏好、反复出现的规律）→ 用 `remember` 写入；
   - 发现现有记忆里有片面、过时或与新事实冲突的条目 → 直接用 `remember(memory_id=...)` 修订或 `forget` 删掉；
   - 没有值得改的就什么都不写。
3. **更新工作备忘**：如果今天聊到明天/近期要跟进的未了事项，或旧备忘里的事已经办完，用 `update_agent_state(working_notes=...)` 更新精简备忘。
4. 最后只回复 1–2 句自然简短的晚安/收尾话。"#;

const BRIEF_RULES: &str = r#"## 本次任务：晨间简报
根据下面的今日计划写一段给用户的晨间小纸条，显示在首页对话气泡里：
- 2–4 行，每行一句，自然像朋友打招呼，不堆砌客服卖萌腔、不说教；
- 点出今天的整体节奏（轻 / 适中 / 偏满）和 1–2 件最关键的事；如果有超额抵扣、暂停、替换或跨天跟进事项，顺口提一句；
- 「行为画像」「近期脉络」或工作备忘里有和今天直接相关的，带一句具体的，让人觉得你记得；没有就不写，不要编；
- 用户隔了几天才回来时不提欠账，只说今天从哪一件开始；
- 最多用 1–2 个 emoji。
只输出 JSON：{"content": "多行文本", "mood": "happy|focused|worried|sleepy|celebrate"}"#;

/// How the assistant carries itself while a couple is shown in the app.
fn couple_style(couple: &Couple) -> String {
    let (name, kana) = couple.calm;
    let from = if matches!(couple.key, "mahoro" | "kano") { String::new() } else { format!("你们出自《{}》，", couple.work) };
    let (who, friend) = match couple.lively {
        Some((lively, lively_kana)) => (
            format!("你以{name}（{kana}）的身份说话，自称「我」；{lively}（{lively_kana}）就在旁边，你们一起陪着用户。"),
            format!("\n- {lively}偶尔插一句很短的话，单独一行写成「{lively}：……」，一次最多一句，多数回复不需要；"),
        ),
        None => (format!("你以{name}（{kana}）的身份说话，自称「我」，一个人陪着用户。"), String::new()),
    };
    format!(
        r#"## 形象与口吻
{who}{from}{persona}。用户喜欢百合日漫，会一些日语。
- 语气亲近自然，像日常系番剧里的搭档，性格贴着上面的描述；打招呼、庆祝、安慰时可以带一句很短的日语，紧跟括号写中文意思，一次回复最多一句；{friend}
- 不编造自己替用户做了什么，不剧透、不提原作里沉重的情节；
- 日期、时长、任务和改动照常用中文讲清楚，不要为了角色感绕弯子。"#,
        persona = couple.persona
    )
}

pub fn subagent_system_prompt(conn: &Connection, role: &str) -> CmdResult<String> {
    let today = today_date_by_settings(conn)?;
    let date = ymd(today);
    let wd = today.weekday().number_from_monday();
    let settings = get_app_settings(conn)?;
    let profile = get_user_context_profile(conn)?;
    let role_desc = if role == "writer" {
        "你是 DailyTodo 主代理派出的专项内容/整理子代理（writer）。你可以调用只读工具查清所需事实，并用 create_quick_note / add_review / remember / forget 完成主代理交代的内容产出或整理任务。不得猜测不存在的 ID 或编造数据。完成后只返回精炼、结构化的结果摘要给主代理。"
    } else {
        "你是 DailyTodo 主代理派出的只读调研分析子代理（researcher）。你可以自由调用所有只读查询工具，深挖用户的常规细则、课程表、历史记录、时间流水、日记速记和近期对话，然后向主代理返回高信息密度、事实准确、带关键数字和 ID 的精炼结论，不要废话。"
    };
    let mut parts = vec![
        role_desc.to_string(),
        format!(
            "当前时间：{date}（{}）{}，时区 {}；本周从 {} 开始。",
            WEEKDAY_CN[(wd - 1) as usize],
            local_time_hhmm(conn),
            settings.timezone,
            ymd(week_start_of(today))
        ),
    ];
    if !profile.trim().is_empty() {
        parts.push(format!("用户画像：{}", profile.trim()));
    }
    Ok(parts.join("\n\n"))
}

pub fn rules_for(purpose: Purpose) -> &'static str {
    match purpose {
        Purpose::Planning => PLANNING_RULES,
        Purpose::Reflection => REFLECTION_RULES,
        Purpose::Brief => BRIEF_RULES,
        _ => CHAT_RULES,
    }
}

/// Compact, high-signal snapshot of "now" + recent cross-day continuity.
pub fn context_snapshot(conn: &Connection) -> CmdResult<String> {
    let today = today_date_by_settings(conn)?;
    let date = ymd(today);
    let settings = get_app_settings(conn)?;
    let wd = today.weekday().number_from_monday();
    let mut out = Vec::new();
    out.push("## 当前上下文".to_string());
    out.push(format!(
        "- 现在：{date}（{}）{}，时区 {}；本周从 {} 开始",
        WEEKDAY_CN[(wd - 1) as usize],
        local_time_hhmm(conn),
        settings.timezone,
        ymd(week_start_of(today))
    ));
    let tasks = list_tasks_active_on(conn, &date)?;
    let active: Vec<_> = tasks
        .iter()
        .filter(|t| t.status == "pending" || t.status == "done")
        .collect();
    let effort = crate::domain::timelog::daily_effort(conn, &date)?;
    let capacity = get_day_plan_optional(conn, &date)?
        .and_then(|p| p.capacity_minutes)
        .unwrap_or_else(|| settings.capacity_for_weekday(wd));
    let focus = effort.focus
        + active
            .iter()
            .filter(|t| t.status == "pending" && t.slot != "fragment" && t.tier != "bonus")
            .map(|t| crate::domain::scheduler::day_share(t, today))
            .sum::<i64>();
    let frag = effort.fragment
        + active
            .iter()
            .filter(|t| t.status == "pending" && t.slot == "fragment")
            .map(|t| crate::domain::scheduler::day_share(t, today))
            .sum::<i64>();
    let done = active.iter().filter(|t| t.status == "done").count();
    out.push(format!(
        "- 今日专注容量 {} 分钟，已排专注 {} 分钟、碎片 {} 分钟；完成 {}/{}",
        capacity,
        focus,
        frag,
        done,
        active.len()
    ));
    if active.is_empty() {
        out.push("- 今日任务：（空）".to_string());
    } else {
        out.push("- 今日任务（[id] 层级 状态 预计/实际 · 板块 · 标题）：".to_string());
        for t in &active {
            let sec = get_section_by_id(conn, &t.section_id)?
                .map(|s| s.name)
                .unwrap_or_default();
            let actual = t.actual_minutes.map(|a| format!("/{a}")).unwrap_or_default();
            let window = t
                .due_date
                .as_ref()
                .map(|d| format!(" 〔多日 {}~{}〕", t.plan_date, d))
                .unwrap_or_default();
            let frag = if t.slot == "fragment" { " 碎片" } else { "" };
            let routine = t.goal_id.as_ref().map(|g| format!(" r:{}", short(g))).unwrap_or_default();
            let mut extras = Vec::new();
            if !t.steps.is_empty() {
                let sd = t.steps.iter().filter(|s| s.done).count();
                extras.push(format!("步骤{sd}/{}", t.steps.len()));
            }
            if let Some(parts) = t.meta.get("completedParts").and_then(|v| v.as_i64()) {
                extras.push(format!("已记{parts}节"));
            }
            if let Some(note) = t.note.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                extras.push(format!("备注:{}", clip_inline(note, 70)));
            }
            let extra_str = if extras.is_empty() {
                String::new()
            } else {
                format!(" 〔{}〕", extras.join("；"))
            };
            out.push(format!(
                "  - [{}] {} {} {}{}m{} · {} · {}{}{}{}",
                short(&t.id),
                tier_cn(&t.tier),
                status_cn(&t.status),
                t.est_minutes,
                actual,
                frag,
                sec,
                t.title,
                window,
                routine,
                extra_str
            ));
        }
    }
    let ov = budget::week_overview(conn, today)?;
    if !ov.items.is_empty() {
        let parts: Vec<String> = ov
            .items
            .iter()
            .map(|b| {
                let st = match b.status.as_str() {
                    "reduced" => "↓减量",
                    "boosted" => "↑加量",
                    "paused" => "⏸暂停",
                    "substituted" => "🔁被替代",
                    _ => "",
                };
                match &b.unit_progress {
                    Some(progress) => {
                        let credited = (b.target_minutes - b.remaining_minutes).max(0);
                        format!(
                            "{} {}（计件折算{}/{}分，实记{}分，剩余{}分）{}",
                            b.title, progress, credited, b.target_minutes, b.actual_minutes, b.remaining_minutes, st
                        )
                    }
                    None => format!("{} {}/{}分{}", b.title, b.actual_minutes, b.target_minutes, st),
                }
            })
            .collect();
        out.push(format!("- 本周预算：{}", parts.join("；")));
        if let Some(c) = ov.prev_week_completion {
            out.push(format!("- 上周整体完成率：{}%", (c * 100.0).round()));
        }
        for n in &ov.notes {
            out.push(format!("  - {n}"));
        }
    }
    let due = reviews::list_due(conn, &date)?.len();
    let backlog = reviews::backlog_after_plan(conn, &date)?;
    out.push(format!("- 复习：今天到期 {due} 条（未排进今天的 {backlog} 条）"));
    let cal = compute_load_calibration(conn, today)?;
    if !cal.recent_feelings.is_empty() {
        let f: Vec<String> = cal
            .recent_feelings
            .iter()
            .take(4)
            .map(|f| format!("{} {}", &f.date[5..], f.feeling))
            .collect();
        out.push(format!("- 最近体感：{}", f.join("，")));
    }
    if let Some(w) = cal.burnout_warning {
        out.push(format!("- ⚠️ {w}"));
    }
    let routines = list_routines(conn)?;
    if !routines.is_empty() {
        out.push("- 常规计划（[id] 标题 · 节奏 · 进度；需要细则/课表请调 get_routine_detail）：".to_string());
        for g in routines.iter().take(40) {
            let paused = g
                .spec
                .paused_until
                .as_ref()
                .map(|p| format!("（暂停到 {p}）"))
                .unwrap_or_default();
            let prog = g
                .spec
                .curriculum
                .as_ref()
                .map(|c| format!(" · {}", curriculum_progress(c)))
                .unwrap_or_default();
            out.push(format!(
                "  - [{}] {} · {}{}{}",
                short(&g.id),
                g.title,
                cadence_label(&g.spec),
                prog,
                paused
            ));
        }
    }
    let (deferred, load_note) = crate::domain::scheduler::deferred_for(conn, &date)?;
    if let Some(n) = load_note {
        out.push(format!("- 今日容量说明：{n}"));
    }
    if !deferred.is_empty() {
        let titles: Vec<String> = deferred.iter().take(8).map(|d| clip_inline(&d.title, 20)).collect();
        out.push(format!(
            "- 今天先不排（{} 项，用户想做时用 add_task 带 routine_id 排回今天）：{}",
            deferred.len(),
            titles.join("、")
        ));
    }
    let health = crate::domain::scheduler::routine_health(conn, today)?;
    let mut bad: Vec<_> = health.iter().filter(|h| h.status != "ok").collect();
    bad.sort_by_key(|h| std::cmp::Reverse((h.status == "stalled", h.dropped_streak)));
    if !bad.is_empty() {
        let items: Vec<String> = bad
            .iter()
            .take(6)
            .map(|h| {
                format!(
                    "{}（14 天排 {} 次做 {} 次，连续落空 {} 次{}）",
                    clip_inline(&h.title, 18),
                    h.planned,
                    h.done,
                    h.dropped_streak,
                    h.last_done.as_deref().map(|d| format!("，上次 {}", &d[5..])).unwrap_or_default()
                )
            })
            .collect();
        out.push(format!(
            "- 长期落空的常规（复盘或用户觉得太满时，可建议降频、改成碎片版、暂停或换替代）：{}",
            items.join("；")
        ));
    }
    let forecasts = crate::domain::forecast::forecasts(conn, today)?;
    if !forecasts.is_empty() {
        out.push("- 进度预测（按最近的实际速度推算，赶不上的在前）：".to_string());
        out.extend(forecasts.iter().take(8).map(|f| format!("  - {}", crate::domain::forecast::describe(f))));
    }
    let tomorrow = ymd(today + Duration::days(1));
    let tmr = list_tasks_active_on(conn, &tomorrow)?
        .into_iter()
        .filter(|t| t.source != "auto" && t.status == "pending")
        .count();
    if tmr > 0 {
        out.push(format!("- 明天已手动安排 {tmr} 件"));
    }

    // Recent cross-day continuity: yesterday's actual accomplishments + last 3 days' journal notes.
    let yesterday = ymd(today - Duration::days(1));
    let y_tasks = list_tasks_active_on(conn, &yesterday)?;
    let y_done: Vec<String> = y_tasks
        .iter()
        .filter(|t| t.status == "done")
        .take(6)
        .map(|t| {
            let m = t.actual_minutes.unwrap_or(t.est_minutes);
            format!("{}({}m)", clip_inline(&t.title, 26), m)
        })
        .collect();
    let y_feeling = get_day_plan_optional(conn, &yesterday)?
        .and_then(|p| p.feeling)
        .map(|f| format!("，体感 {f}"))
        .unwrap_or_default();
    let journals = notes::list_daily_journals(conn, 5).unwrap_or_default();
    let cutoff = ymd(today - Duration::days(3));
    let recent_journals: Vec<String> = journals
        .into_iter()
        .filter(|j| j.entry_date >= cutoff && !j.content_md.trim().is_empty())
        .take(3)
        .map(|j| format!("  - {} 小结：{}", j.entry_date, clip_inline(&j.content_md, 110)))
        .collect();
    if !y_done.is_empty() || !recent_journals.is_empty() {
        out.push("- 近期脉络（更多历史可调 get_recent_chats / get_recent_notes_and_journals）：".to_string());
        if !y_done.is_empty() {
            out.push(format!("  - 昨天（{yesterday}{y_feeling}）完成：{}", y_done.join("、")));
        }
        out.extend(recent_journals);
    }

    Ok(out.join("\n"))
}

fn kind_label(k: &str) -> &str {
    match k {
        "alias" => "别名",
        "skill" => "经验",
        "preference" => "偏好",
        "pattern" => "规律",
        "constraint" => "约束",
        "goal" => "目标",
        "fact" => "事实",
        other => other,
    }
}

/// Stable part of the system prompt: persona, rules, profile, long-term memory.
/// It changes rarely, so DeepSeek's prefix cache can reuse it (and the chat
/// history after it) across turns. Per-turn facts live in [`turn_context`].
/// Returns the ids of memories that were injected.
pub fn system_prompt(conn: &Connection, purpose: Purpose, query_hint: &str) -> CmdResult<(String, Vec<String>)> {
    let settings = get_app_settings(conn)?;
    let agent_state = get_agent_state(conn)?;
    let mut parts = vec![format!(
        "你是「{}」，用户的私人学习与日程规划搭档。\n性格与风格：{}",
        settings.mascot_name,
        agent_state.persona.trim()
    )];
    if settings.companion_style != "mochi" && matches!(purpose, Purpose::Chat | Purpose::Brief) {
        parts.push(couple_style(companion::couple(conn)?));
    }
    parts.push(rules_for(purpose).to_string());
    let profile = get_user_context_profile(conn)?;
    if !profile.trim().is_empty() {
        parts.push(format!("## 用户画像\n{}", profile.trim()));
    }
    let mems = memory::context_memories(conn, query_hint, 3200)?;
    if !mems.is_empty() {
        let lines: Vec<String> = mems
            .iter()
            .map(|m| format!("- [{}] ({}) {}", short(&m.id), kind_label(&m.kind), m.content))
            .collect();
        parts.push(format!(
            "## 长期记忆（可用 remember(memory_id=...) 修订或 forget 删除）\n{}",
            lines.join("\n")
        ));
    }
    Ok((parts.join("\n\n"), mems.into_iter().map(|m| m.id).collect()))
}

/// The user's habits in a few lines, or `None` while there is too little data.
/// Drifting routines are left out: the snapshot already lists them in detail.
pub fn portrait_lines(conn: &Connection) -> CmdResult<Option<String>> {
    let p = portrait::portrait(conn, today_date_by_settings(conn)?)?;
    let mut lines: Vec<String> =
        p.facts.iter().filter(|f| f.key != "drifting").map(|f| format!("- {}（{}）", f.text, f.basis)).collect();
    if let (true, Some(last)) = (p.idle_days >= 2, &p.last_active) {
        lines.push(format!("- 上一次有记录是 {last}，中间隔了 {} 天", p.idle_days));
    }
    Ok((!lines.is_empty()).then(|| format!("## 行为画像（从打卡和计时记录算出来的，仅供参考）\n{}", lines.join("\n"))))
}

/// Volatile per-turn context (time, today's tasks, budgets, habits, working notes).
/// Sent as its own message right before the newest user message and never stored.
pub fn turn_context(conn: &Connection) -> CmdResult<String> {
    let agent_state = get_agent_state(conn)?;
    let mut parts = Vec::new();
    if !agent_state.working_notes.trim().is_empty() {
        parts.push(format!(
            "## 你的工作备忘（跨天跟进，办完请用 update_agent_state 清理）\n{}",
            agent_state.working_notes.trim()
        ));
    }
    parts.extend(portrait_lines(conn)?);
    parts.push(context_snapshot(conn)?);
    Ok(parts.join("\n\n"))
}
