//! One-click preset: the IELTS (7.5) / JLPT N1 / 3DGS research plan.
//! Import is idempotent — routines are matched by a `preset:<key>` tag and
//! curriculum progress is preserved on re-import.

use rusqlite::Connection;

use crate::db::{get_user_context_profile, set_kv, KV_USER_CONTEXT_PROFILE};
use crate::domain::memory::upsert_memory;
use crate::domain::planning::{find_or_create_section_by_name, list_goals, upsert_goal};
use crate::models::{
    Cadence, CmdResult, Curriculum, CurriculumItem, GoalInput, LiteVariant, MemoryInput, PlaybookStep,
    PresetImportResult, PromptSnippet, ReviewPolicy, RoutineSpec, Substitute, WeekdayVariant,
};

pub const BBC_PROMPT: &str = "下面是一期 BBC 6 Minute English 的英文视频。请帮我从中精选一些最值得积累的表达同时选取1-2 分钟的语速自然、表达最地道的片段（要连续）我可以跟读，要求如下：
1. 筛选标准：
   - 优先选地道的短语搭配（collocations）、口语高频习语、或结构漂亮的实用整句。
   - 过滤掉过于简单的基础词，也不要选生僻的专业术语。
   - 重点覆盖节目末尾总结的词汇，但如果正文里有更地道的表达也可以替换。
   - 英语片段直接和我说明具体的时间搓即可。
2. 输出格式（严格遵守，不要加开场白、编号或多余解释，方便我直接追加进生词本）：
   - 词组/单词行：`英文表达 - 简洁中文释义 | 原文例句（可选）`
   - 精选整句行：`英文整句 - 中文意思`
3. 补充要求：
   - 中文释义尽量精炼（适合晚间语音朗读回忆），不要写长篇大论的词典解释。";

pub const JP_PROMPT: &str = "你是一位擅长提升中高级学习者“纯听辨音”与“自然口语”的日语教练。

【我的当前水平】
- 看日语字幕能理解约 90%（阅读和基础词汇扎实，接近 N2–N1 水平），但纯听理解度约 50–70%。
- 我真正卡壳的通常不是生僻书面词，而是“原本认识、但在母语快速独白里缩略/连读/弱读导致没反应过来”的口语表达，以及长句子的实时解码。
- 目标：先通过盲听锻炼耳朵，再用最少时间把素材转化成能脱口而出的口语。

【输出要求】
请严格按照以下 4 个部分拆解我提供的日语播客字幕，语言简洁，输出为清晰的 Markdown 格式：

### 一、听前应急关键词（防剧透区）
- 仅提取 3–5 个最容易导致盲听断片的核心话题名词或专有名词。
- 格式：`词汇（假名）— 极简中文释义`
- **严格限制**：绝对不要透露主播的观点、故事走向或任何内容总结。

---
（⬇️ 以下为听后核对区，请盲听完成后再下滑查看 ⬇️）
---

### 二、听后 1 分钟补漏梗概
- 用自然、简洁的日语写 3 句话，按顺序概括本期聊了哪几个核心要点，帮我快速拼回盲听时漏掉的片段。

### 三、高价值口语表达 & 辨音雷区（严格控制在 5–7 条）
不要挑冷门书面词或过于简单的初级词，请分成两类精选：
1. **值得直接拿来用的地道口语 / 过渡词（3–4 条）**：日常聊天或复述时极高频的表达、自然缓冲词或接续方式。
2. **容易听糊的口语缩略 / 变形（2–3 条）**：直接从字幕中找出出现的口语缩略、省略或弱读高频点（如 〜ちゃう、〜てる、〜んじゃない、〜っていうか 等），标出「口语形式 → 书面原形」。
- 每条格式：
  - **表达（假名）**：简短中文意思 + 适用场景/语气（一句话）
  - *短例句*：一句 15 字以内的日常自然日语例句（附重点词假名）

### 四、1 分钟口语复述任务
- 基于本期话题，用日语向我提 2 个贴近日常生活的开放性问题（引导我借题聊自己的经历或看法）。
- 从第三部分中指定 2–3 个目标表达，要求我在回答时尽量用进去。";

pub const TIFFANI_PROMPT: &str = "下面是 Tiffani & Keith 一节英语课的字幕/转写。请用中文帮我提取这节课的知识点：
1. 本节核心话题（1 句话）
2. 值得直接拿来用的地道表达 5–8 条：`英文 - 中文 | 原句`
3. 发音 / 连读 / 语气上的提醒（如有）
不要开场白，方便我直接复制进笔记。";

fn step(title: &str, est: Option<i64>) -> PlaybookStep {
    PlaybookStep { id: String::new(), title: title.to_string(), est_minutes: est, done: false }
}

fn item(key: &str, title: &str, detail: &str, start: Option<&str>, end: Option<&str>) -> CurriculumItem {
    CurriculumItem {
        key: key.to_string(),
        title: title.to_string(),
        detail: detail.to_string(),
        start_date: start.map(str::to_string),
        end_date: end.map(str::to_string),
        est_minutes: None,
    }
}

fn prompt(label: &str, content: &str) -> PromptSnippet {
    PromptSnippet { label: label.to_string(), content: content.to_string() }
}

fn review(minutes: i64, hint: &str) -> ReviewPolicy {
    ReviewPolicy { enabled: false, minutes: Some(minutes), hint: hint.to_string() }
}

struct PresetRoutine {
    key: &'static str,
    section: &'static str,
    title: &'static str,
    est: i64,
    points: f64,
    steps: Vec<PlaybookStep>,
    notes: &'static str,
    spec: RoutineSpec,
}

fn leetcode_curriculum() -> Curriculum {
    // (week, start, end, topic, [problems])
    let weeks: [(u8, &str, &str, &str, [&str; 3]); 12] = [
        (1, "2026-12-14", "2026-12-20", "哈希双指针 + 一维 DP", ["LC 128 最长连续序列", "LC 15 三数之和", "LC 322 零钱兑换"]),
        (2, "2026-12-21", "2026-12-27", "二叉树递归 + 堆（KNN）", ["LC 105 构造二叉树", "LC 236 最近公共祖先", "LC 973 最接近原点的 K 个点"]),
        (3, "2026-12-28", "2027-01-03", "滑动窗口 + 网格多源 BFS", ["LC 3 无重复最长子串", "LC 994 腐烂的橘子", "LC 76 最小覆盖子串 (Hard)"]),
        (4, "2027-01-04", "2027-01-10", "答案二分 + 0/1 背包 DP", ["LC 33 旋转数组二分", "LC 875 爱吃香蕉的珂珂", "LC 416 分割等和子集"]),
        (5, "2027-01-11", "2027-01-17", "链表综合 + 回溯剪枝", ["LC 143 重排链表", "LC 46 全排列", "LC 39 组合总和"]),
        (6, "2027-01-18", "2027-01-24", "前缀和 + 拓扑 / 并查集", ["LC 560 和为 K 的子数组", "LC 207 课程表", "LC 684 冗余连接"]),
        (7, "2027-01-25", "2027-01-31", "BST + 单调栈 / 队列", ["LC 98 验证 BST", "LC 739 每日温度", "LC 239 滑动窗口最大值 (Hard)"]),
        (8, "2027-02-01", "2027-02-07", "区间贪心 + 二维 DP", ["LC 56 合并区间", "LC 1143 最长公共子序列", "LC 72 编辑距离"]),
        (9, "2027-02-08", "2027-02-14", "系统设计 + 双指针综合", ["LC 146 LRU 缓存（手写双向链表）", "LC 208 Trie 前缀树", "LC 42 接雨水 (Hard)"]),
        (10, "2027-02-15", "2027-02-21", "DP / 树 / 图融合", ["LC 300 最长递增子序列", "LC 337 打家劫舍 III", "LC 743 网络延迟时间"]),
        (11, "2027-02-22", "2027-02-28", "前缀积 + 网格 DP + 双堆", ["LC 238 除自身以外乘积", "LC 221 最大正方形", "LC 295 数据流中位数 (Hard)"]),
        (12, "2027-03-01", "2027-03-07", "仿真模拟 + 错题清零", ["45 分钟无补全模拟 #1（推荐 LC 215）", "45 分钟无补全模拟 #2（推荐 LC 124）", "整理 3 行错题红榜"]),
    ];
    let mut items = Vec::new();
    for (w, start, end, topic, problems) in weeks {
        for (i, p) in problems.iter().enumerate() {
            items.push(item(
                &format!("W{w}-{}", i + 1),
                &format!("W{w} {p}"),
                &format!("W{w}（{start} ~ {end}）知识点：{topic}。每题限时思考 15–20 分钟。"),
                Some(start),
                Some(end),
            ));
        }
    }
    Curriculum { mode: "dated".into(), items, ..Default::default() }
}

fn handwrite_curriculum() -> Curriculum {
    let rows: [(&str, &str, &str); 12] = [
        ("S13", "3DGS 压轴 · Alpha Blending 手推 & 手写反向传播", "实现 back-to-front O(N) 递推求 ∂L/∂c_i 与 ∂L/∂α_i，封装成 torch.autograd.Function 并通过 gradcheck"),
        ("S14", "生成架构 · DiT Block 核心手写", "手写 MHA + AdaLN-Zero（由时间步/相机条件回归 γ, β, α 门控并零初始化）"),
        ("S15", "底层计算 · 球谐函数 SH（degree 0–3）", "按视角方向 d 展开计算 RGB 及对 SH 系数的梯度（向量化、无循环）"),
        ("S16", "3DGS 反向 · 协方差求逆与投影梯度推导验证", "手推 d(A⁻¹) = −A⁻¹(dA)A⁻¹ 与 Σ' → (μ, s, q) 链式法则，用 PyTorch 数值差分验算"),
        ("S17", "生成采样 · CFG + DDIM / Heun", "在 S8/S11 玩具模型上加条件丢弃训练和 CFG 推理，对比 10 步与 50 步采样误差"),
        ("S18", "底层 CUDA① · 线程模型与 Shared Memory Tile", "Grid/Block/Warp 与 16×16 Tile 协同加载；有卡写极简 Triton/CUDA 归约核，仅 Mac 则精读 gsplat 对应 kernel 并画内存访问图"),
        ("S19", "3DGS 训练 · 自适应密度控制", "手写 Clone / Split / Prune 与 Opacity Reset"),
        ("S20", "3D 生成① · Plücker Ray Embedding + 多视角注意力", "每像素 (d, o×d) 拼接到图像 token，实现跨视角 Self-Attention"),
        ("S21", "底层结构 · 极简 BVH / KD-Tree", "递归中位数划分构建 BVH，对 1 万个 3D 点测 Ray 查询或 KNN 加速比"),
        ("S22", "3DGS 闭环 · 端到端可微拟合实验", "串联 S10 + S13 + S19，用自定义反向传播优化几百个高斯拟合 64×64 目标图，看 PSNR 上涨与分裂生效"),
        ("S23", "3D 生成② · SDS Loss 原理与 20 行实现", "手写带 stop-gradient 的 Score Distillation 梯度注入，整理笔记对比 SDS / 前馈 3DGS / 原生 3D Latent Diffusion"),
        ("S24", "源码验收 · 精读 gsplat / diff-gaussian-rasterization", "对照 S13 手写的反向传播，逐行读懂 rasterize_to_pixels_fwd 与 bwd"),
    ];
    Curriculum {
        mode: "sequence".into(),
        items: rows
            .iter()
            .map(|(k, t, d)| item(k, &format!("{k} {t}"), d, None, None))
            .collect(),
        ..Default::default()
    }
}

fn routines() -> Vec<PresetRoutine> {
    let mut v = Vec::new();
    // ───────────── 英语 ─────────────
    v.push(PresetRoutine {
        key: "bbc",
        section: "英语",
        title: "BBC 六分钟英语 · 精听 1 篇",
        est: 40,
        points: 20.0,
        steps: vec![
            step("纯盲听一遍：抓话题 + 开头 Quiz 问题（不暂停、不回放）", Some(7)),
            step("对照纯英文稿精听：区分「认识但没听出」(倒回重听 2–3 遍) 和「生词」(先猜再查)", Some(15)),
            step("让 AI 摘录表达 + 挑 1–2 分钟片段，0.8x–1.0x 影子跟读", Some(15)),
        ],
        notes: "越熟练越快（30–50 分钟）。只有看完英文结构仍完全不懂时才瞄一眼中文，看完立刻切回英文。",
        spec: RoutineSpec {
            cadence: Cadence::Daily,
            min_minutes: Some(30),
            max_minutes: Some(50),
            effort: 3,
            priority: 4,
            slot: "focus".into(),
            prompts: vec![prompt("BBC 摘表达 + 跟读片段", BBC_PROMPT)],
            review: review(5, "晚间朗读回忆这一期摘录的表达"),
            lite: Some(LiteVariant {
                title: "BBC 轻量版 · 盲听 1 遍 + 跟读 1 分钟".into(),
                est_minutes: 15,
                steps: vec!["纯盲听一遍".into(), "挑 1 分钟片段影子跟读".into()],
            }),
            detail: "精听三步：盲听 → 对照英文稿 → AI 摘表达 + 影子跟读".into(),
            ..Default::default()
        },
    });
    v.push(PresetRoutine {
        key: "tiffani",
        section: "英语",
        title: "Tiffani & Keith 泛听",
        est: 30,
        points: 8.0,
        steps: vec![step("有空就泛听，不强求", None), step("听完把这节视频交给 AI 提取知识点，过一遍", None)],
        notes: "随机 · 空闲时听",
        spec: RoutineSpec {
            cadence: Cadence::Flexible,
            effort: 1,
            priority: 1,
            slot: "fragment".into(),
            prompts: vec![prompt("提取这节课的知识点", TIFFANI_PROMPT)],
            ..Default::default()
        },
    });
    v.push(PresetRoutine {
        key: "wanglu",
        section: "英语",
        title: "王陆语料库 · 听写一轮",
        est: 60,
        points: 25.0,
        steps: vec![
            step("边听、边跟读、边写（几轮后改为打字，贴近机考）", None),
            step("核对并记下正确率", None),
            step("错词标出来，进复习", None),
        ],
        notes: "目标：写上一个答案时，还能听清下一个。第 3、4 章 1.6 倍速听写正确率 95%；第 5、11 章录音本身较快，无需加速，是提分重点。",
        spec: RoutineSpec {
            cadence: Cadence::WeeklyBudget,
            weekly_budget_minutes: Some(90),
            weekly_floor_minutes: Some(45),
            session_min_minutes: Some(45),
            session_max_minutes: Some(90),
            effort: 3,
            priority: 4,
            curriculum: Some(Curriculum {
                mode: "cycle".into(),
                cycle_unit: "week".into(),
                anchor_date: Some("2026-12-14".into()),
                items: vec![
                    item("ch3", "第 3 章", "目标：1.6 倍速听写正确率 95%（相对容易，可以先练）", None, None),
                    item("ch4", "第 4 章", "目标：1.6 倍速听写正确率 95%", None, None),
                    item("ch5", "第 5 章（提分重点）", "录音本身较快，原速即可；冲 7–7.5 分要留足时间", None, None),
                    item("ch11", "第 11 章（提分重点）", "录音本身较快，原速即可；不熟悉的词最容易漏", None, None),
                ],
                ..Default::default()
            }),
            review: review(10, "重听上次错词所在的句子，再听写一遍错词"),
            detail: "机考没有誊写时间：从第一天起就当场拼对完整答案。".into(),
            ..Default::default()
        },
    });
    v.push(PresetRoutine {
        key: "docs",
        section: "英语",
        title: "常考词汇 / 短语 / 语法 文档",
        est: 30,
        points: 12.0,
        steps: vec![],
        notes: "可以边看边写，也可以读出来",
        spec: RoutineSpec {
            cadence: Cadence::Daily,
            effort: 2,
            priority: 3,
            curriculum: Some(Curriculum {
                mode: "cycle".into(),
                cycle_unit: "day".into(),
                anchor_date: Some("2026-12-14".into()),
                items: vec![
                    item("vocab", "常考词汇.md", "", None, None),
                    item("phrase", "常考短语.md", "", None, None),
                    item("grammar", "英语语法.md", "", None, None),
                ],
                ..Default::default()
            }),
            ..Default::default()
        },
    });
    v.push(PresetRoutine {
        key: "bubei",
        section: "英语",
        title: "不背单词 · 10 个新词",
        est: 15,
        points: 8.0,
        steps: vec![],
        notes: "专门去背 —— 没那么多零碎时间了",
        spec: RoutineSpec { cadence: Cadence::Daily, effort: 2, priority: 3, ..Default::default() },
    });
    v.push(PresetRoutine {
        key: "anki_en",
        section: "英语",
        title: "科研生词 → Anki（英语）",
        est: 10,
        points: 5.0,
        steps: vec![step("用生词脚本把记录的科研生词导入 Anki", None), step("过一遍前一天导入的卡片", None)],
        notes: "零碎时间利用",
        spec: RoutineSpec { cadence: Cadence::Daily, effort: 1, priority: 2, slot: "fragment".into(), ..Default::default() },
    });
    v.push(PresetRoutine {
        key: "reading",
        section: "英语",
        title: "阅读练习",
        est: 30,
        points: 15.0,
        steps: vec![],
        notes: "第二阶段起只在屏幕上做题，不打印 PDF（机考左右分屏 + 滚动）",
        spec: RoutineSpec {
            cadence: Cadence::Weekdays { days: vec![1, 2, 3, 4, 5] },
            effort: 3,
            priority: 4,
            variants: vec![
                WeekdayVariant {
                    days: vec![1, 3, 5],
                    title: "长难句 8 句".into(),
                    est_minutes: Some(30),
                    steps: vec!["找主干".into(), "标出修饰成分".into(), "自己翻译后再对照".into()],
                    detail: String::new(),
                },
                WeekdayVariant {
                    days: vec![2, 4],
                    title: "剑 4–9 一篇文章（不限时）".into(),
                    est_minutes: Some(40),
                    steps: vec![
                        "屏幕上做题".into(),
                        "每题找两处依据：为什么定位到这一段 + 为什么选这个答案".into(),
                    ],
                    detail: String::new(),
                },
            ],
            review: review(8, "重做错题 / 复述长难句的结构"),
            ..Default::default()
        },
    });
    v.push(PresetRoutine {
        key: "ielts_practice",
        section: "英语",
        title: "雅思实战 · 机考打字写作",
        est: 60,
        points: 25.0,
        steps: vec![
            step("关闭拼写检查，限时打字写作，记录字数", Some(40)),
            step("复盘结构、论据和拼写，重写一段", Some(20)),
        ],
        notes: "每周一次机考写作，额外实战时间可做真题阅读。",
        spec: RoutineSpec {
            cadence: Cadence::WeeklyBudget,
            weekly_budget_minutes: Some(60),
            weekly_floor_minutes: Some(60),
            preferred_weekdays: vec![7],
            effort: 3,
            priority: 4,
            session_min_minutes: Some(60),
            session_max_minutes: Some(60),
            review: review(10, "复盘错题的定位依据 / 重写一段作文"),
            ..Default::default()
        },
    });
    v.push(PresetRoutine {
        key: "course",
        section: "英语",
        title: "顾家北写作课 / 刘洪波阅读课",
        est: 90,
        points: 20.0,
        steps: vec![],
        notes: "每周 150 分钟，另留 60 分钟机考写作。",
        spec: RoutineSpec {
            cadence: Cadence::WeeklyBudget,
            weekly_budget_minutes: Some(150),
            weekly_floor_minutes: Some(60),
            session_min_minutes: Some(60),
            session_max_minutes: Some(90),
            effort: 1,
            priority: 3,
            // substitute goal id is patched after import
            substitutes: vec![Substitute { goal_id: "preset:ielts_practice".into(), title: "雅思实战练习".into(), ratio: 0.7 }],
            review: review(10, "用自己的话复述这节课的 3 个要点"),
            ..Default::default()
        },
    });

    // ───────────── 日语 ─────────────
    v.push(PresetRoutine {
        key: "bsj_extensive",
        section: "日语",
        title: "byte size Japanese · 泛听 1–2 期",
        est: 20,
        points: 8.0,
        steps: vec![
            step("前 2 分钟判断：懂 65% 以上直接盲听完；低于 50% 只扫一眼 AI 的听前关键词再继续", None),
            step("听完花 1 分钟看 AI 的 3 句梗概补齐断片", None),
        ],
        notes: "跟住主线、抓出主播态度即可，漏掉 30% 细节直接翻篇。不先看字幕或梗概再盲听。",
        spec: RoutineSpec {
            cadence: Cadence::Daily,
            effort: 1,
            priority: 2,
            slot: "fragment".into(),
            prompts: vec![prompt("日语教练拆解（防剧透）", JP_PROMPT)],
            ..Default::default()
        },
    });
    v.push(PresetRoutine {
        key: "bsj_intensive",
        section: "日语",
        title: "byte size Japanese · 精听 + 口语 1 期",
        est: 20,
        points: 15.0,
        steps: vec![
            step("盲听：不暂停听完，心里记下听糊的段落", Some(4)),
            step("排雷：开日文字幕只查卡壳处，缩略/连读倒回重听 3–5 遍", Some(5)),
            step("跟读：挑最自然的 1–2 分钟，2 遍看稿 + 3–5 遍脱稿盲跟", Some(6)),
            step("复述：关屏用日语说满 1 分钟，塞进 2–3 个刚记的表达", Some(3)),
        ],
        notes: "只截 3–5 分钟片段。达标：闭眼能听清刚才卡壳的连读，且脱稿说满 1 分钟。",
        spec: RoutineSpec {
            cadence: Cadence::Daily,
            min_minutes: Some(15),
            max_minutes: Some(25),
            effort: 3,
            priority: 4,
            prompts: vec![prompt("日语教练拆解（防剧透）", JP_PROMPT)],
            lite: Some(LiteVariant {
                title: "日语保底 · 纯音频盲听 1 期 + 大声跟读 2 句".into(),
                est_minutes: 10,
                steps: vec!["纯音频盲听 1 期".into(), "顺嘴大声跟读 2 句".into()],
            }),
            // 隔天固化 = the first review of this card (next day, on the commute)
            review: review(6, "隔天固化：通勤时纯音频重听这一期，理解度拉到 90%"),
            detail: "没精力时降级：只保底盲听 1 期 + 跟读 2 句 —— 不断档比完美执行更重要。".into(),
            ..Default::default()
        },
    });
    v.push(PresetRoutine {
        key: "n1_vocab",
        section: "日语",
        title: "偏头鱼猫 N1 单词课",
        est: 30,
        points: 12.0,
        steps: vec![step("新课 1 课", None), step("重听昨天那一课当复习（没时间可跳过）", None)],
        notes: "在「蓝图」里把课号改成你当前的进度",
        spec: RoutineSpec {
            cadence: Cadence::Daily,
            effort: 2,
            priority: 3,
            curriculum: Some(Curriculum {
                mode: "counter".into(),
                counter_template: "第{n}课".into(),
                counter_next: 1,
                ..Default::default()
            }),
            ..Default::default()
        },
    });
    v.push(PresetRoutine {
        key: "n2_review",
        section: "日语",
        title: "N2 备考内容复习（手机）",
        est: 30,
        points: 8.0,
        steps: vec![],
        notes: "已整理到手机里",
        spec: RoutineSpec { cadence: Cadence::Daily, effort: 2, priority: 2, slot: "fragment".into(), ..Default::default() },
    });
    v.push(PresetRoutine {
        key: "shinhyo",
        section: "日语",
        title: "新标日中级",
        est: 60,
        points: 15.0,
        steps: vec![],
        notes: "每周 2 课，每课 4 个视频（约 30 分钟/个），学完根据课程做练习",
        spec: RoutineSpec {
            cadence: Cadence::WeeklyBudget,
            weekly_budget_minutes: Some(240),
            weekly_floor_minutes: Some(60),
            session_min_minutes: Some(30),
            session_max_minutes: Some(60),
            effort: 2,
            priority: 3,
            curriculum: Some(Curriculum {
                mode: "counter".into(),
                counter_template: "第{n}课 · 视频{p}/4".into(),
                counter_next: 1,
                counter_parts: 4,
                counter_part_next: 1,
                parts_per_session: 2,
                ..Default::default()
            }),
            review: review(10, "复述本课语法点，各造一个例句"),
            ..Default::default()
        },
    });
    v.push(PresetRoutine {
        key: "anki_jp",
        section: "日语",
        title: "科研生词 → Anki（日语）",
        est: 10,
        points: 5.0,
        steps: vec![step("用生词脚本把记录的生词导入 Anki", None), step("过一遍前一天导入的卡片", None)],
        notes: "零碎时间利用",
        spec: RoutineSpec { cadence: Cadence::Daily, effort: 1, priority: 2, slot: "fragment".into(), ..Default::default() },
    });

    // ───────────── 专业 & 科研 ─────────────
    v.push(PresetRoutine {
        key: "leetcode",
        section: "开发与刷题",
        title: "算法题",
        est: 50,
        points: 20.0,
        steps: vec![
            step("限时思考 15–20 分钟（先不看题解）", Some(20)),
            step("写代码 + 自测", Some(20)),
            step("复盘：一句话写下关键思路", Some(5)),
        ],
        notes: "每周 2–3 小时，12 周计划 W1–W12",
        spec: RoutineSpec {
            cadence: Cadence::WeeklyBudget,
            weekly_budget_minutes: Some(150),
            weekly_floor_minutes: Some(60),
            session_min_minutes: Some(45),
            session_max_minutes: Some(60),
            effort: 3,
            priority: 4,
            curriculum: Some(leetcode_curriculum()),
            review: ReviewPolicy { enabled: true, ..review(15, "不看代码重写一遍，复述关键思路") },
            ..Default::default()
        },
    });
    v.push(PresetRoutine {
        key: "handwrite",
        section: "科研",
        title: "手写实现",
        est: 60,
        points: 25.0,
        steps: vec![],
        notes: "每 2–3 天一次，每节 40–60 分钟",
        spec: RoutineSpec {
            cadence: Cadence::EveryNDays { min: 2, max: 3 },
            min_minutes: Some(40),
            max_minutes: Some(60),
            effort: 3,
            priority: 4,
            curriculum: Some(handwrite_curriculum()),
            review: ReviewPolicy { enabled: true, ..review(15, "合上代码，手推核心公式 / 重写关键函数") },
            ..Default::default()
        },
    });
    v.push(PresetRoutine {
        key: "papers",
        section: "科研",
        title: "论文精读（含代码）",
        est: 330,
        points: 40.0,
        steps: vec![],
        notes: "一天 1/2～2 篇，算上代码会比较多。读代码的论文可以拆成 2–3 天的多日任务 —— 跟团子说一声就行。",
        spec: RoutineSpec {
            cadence: Cadence::Daily,
            min_minutes: Some(180),
            max_minutes: Some(360),
            effort: 3,
            priority: 5,
            review: review(15, "复述核心贡献 + 关键公式 + 和已读工作的区别"),
            ..Default::default()
        },
    });
    v.push(PresetRoutine {
        key: "notes_3dgs",
        section: "科研",
        title: "3DGS 基础笔记阅读",
        est: 90,
        points: 15.0,
        steps: vec![],
        notes: "AI 整理的 3DGS 相关基础笔记，60–90 分钟/天",
        spec: RoutineSpec {
            cadence: Cadence::Daily,
            min_minutes: Some(60),
            max_minutes: Some(90),
            effort: 2,
            priority: 4,
            ..Default::default()
        },
    });
    v
}

const PRESET_MEMORIES: [(&str, &str, i64); 8] = [
    ("goal", "雅思长线备考，目标总分 7.5：听力 8 / 阅读 8 / 写作 6.5 / 口语 6.5。阅读跟刘洪波，听力跟王陆，口语听力跟播客。", 5),
    ("constraint", "雅思是机考。听力边听边打字作答，最后只有约 2 分钟检查 → 从第一天起就当场拼对完整答案，不写缩写。", 4),
    ("constraint", "阅读机考左右分屏、要滚动、可高亮 → 第二阶段起只在屏幕上做题，不打印 PDF。", 4),
    ("constraint", "写作机考键盘输入、无拼写检查 → 所有作文打字写，用关掉拼写检查的编辑器，先测 40 分钟能打多少词。", 4),
    ("goal", "日语目标 N1。看字幕约 90%，纯听约 50–70%；卡壳多在口语缩略 / 连读 / 弱读和长句实时解码。", 4),
    ("preference", "听课（被动输入）比自己做题轻松；如果听课超额而其他任务落下，宁可把时间换成做题。", 5),
    ("preference", "没精力时降级保底，不断档比完美执行更重要。", 4),
    ("goal", "科研方向：3DGS / 3D 生成（DiT、SDS、多视角注意力、CUDA）。标准日给论文与代码 3–4.5 小时，冲刺日 5–6 小时，基础笔记 60–90 分钟。", 4),
];

const PRESET_PROFILE: &str = "当前阶段：雅思长线备考（目标 7.5，机考）+ 日语 N1 + 3DGS / 3D 生成方向科研。\
每天大块时间给论文与代码，英语和日语以每日精听 + 每周课程推进，算法题按 12 周计划（W1 从 2026-12-14 开始）。";

fn preset_tag(key: &str) -> String {
    format!("preset:{key}")
}

pub fn import_study_plan(conn: &Connection) -> CmdResult<PresetImportResult> {
    let mut res = PresetImportResult { created_routines: 0, updated_routines: 0, created_sections: 0, memories_added: 0 };
    let existing = list_goals(conn, true)?;
    let mut ids: std::collections::HashMap<String, String> = std::collections::HashMap::new();

    for r in routines() {
        let (section, created) = find_or_create_section_by_name(conn, r.section)?;
        if created {
            res.created_sections += 1;
        }
        let tag = preset_tag(r.key);
        let mut spec = r.spec.clone();
        spec.tags.push(tag.clone());
        let prev = existing.iter().find(|g| g.spec.tags.contains(&tag));
        // keep curriculum progress & pauses across re-imports
        if let Some(p) = prev {
            if let (Some(new_c), Some(old_c)) = (spec.curriculum.as_mut(), p.spec.curriculum.as_ref()) {
                new_c.done_keys = old_c.done_keys.clone();
                if old_c.counter_next > 0 {
                    new_c.counter_next = old_c.counter_next;
                    new_c.counter_part_next = old_c.counter_part_next;
                }
            }
            spec.paused_until = p.spec.paused_until.clone();
        }
        let goal = upsert_goal(
            conn,
            GoalInput {
                id: prev.map(|p| p.id.clone()),
                title: r.title.to_string(),
                kind: "routine".to_string(),
                section_id: section.id.clone(),
                deadline_date: None,
                default_est_minutes: r.est,
                default_points: r.points,
                playbook_steps: r
                    .steps
                    .iter()
                    .map(|s| PlaybookStep { id: uuid::Uuid::new_v4().to_string(), ..s.clone() })
                    .collect(),
                notes: r.notes.to_string(),
                is_archived: Some(false),
                sort_order: None,
                spec: Some(spec),
            },
        )?;
        if prev.is_some() {
            res.updated_routines += 1;
        } else {
            res.created_routines += 1;
        }
        ids.insert(tag, goal.id.clone());
    }

    // Patch substitute references (preset:key → real goal id).
    for g in list_goals(conn, true)? {
        if g.spec.substitutes.iter().any(|s| s.goal_id.starts_with("preset:")) {
            let mut spec = g.spec.clone();
            for s in &mut spec.substitutes {
                if let Some(real) = ids.get(&s.goal_id) {
                    s.goal_id = real.clone();
                }
            }
            crate::domain::planning::save_goal_spec(conn, &g.id, &spec)?;
        }
    }

    for (kind, content, importance) in PRESET_MEMORIES {
        let before = crate::domain::memory::list_memories(conn)?.len();
        upsert_memory(
            conn,
            MemoryInput { id: None, kind: kind.to_string(), content: content.to_string(), importance: Some(importance), pinned: Some(true) },
            "preset",
        )?;
        if crate::domain::memory::list_memories(conn)?.len() > before {
            res.memories_added += 1;
        }
    }
    if get_user_context_profile(conn)?.trim().is_empty() {
        set_kv(conn, KV_USER_CONTEXT_PROFILE, &PRESET_PROFILE.to_string(), "synced")?;
    }
    Ok(res)
}
