# DailyTodo 全 19 位 2D Live 角色全面重塑与修复执行指南（Agent Prompt）

> **致执行 Agent 的总指令**
> 你正在接手 `DailyTodo` 桌面宠物 / 伴学软件中 **全部 19 位 2D Live 角色（10 组配对/单人）** 的美术风格统一、表情精修、骨骼关节防穿模、动作流畅化与原作人设纠偏任务。
>
> **核心目标**：
> 1. 建立一套**稳定、统一、偏可爱风**的 2D Live 角色审美与技术规范（有标志性官方 Q 版的作品锚定其官方 Q 版；无官方 Q 版或风格割裂的作品统一升级为高完成度软萌 2.5 头身精绘 `LiveFace` 管线）。
> 2. 彻底清除当前 2D 管线的系统级缺陷（SVG 虹膜消失、腿部坐姿穿模、前发撕裂、肘关节 180° 发夹弯、动作瞬移尖峰、圆球手套手、共享换装穿模、边哭边笑、临时着色器染色补丁）。
> 3. **逐个角色**按原作漫画 / 动画 / 官方 Q 版 / 歌手 VTuber 设定，精准修改立绘、表情、骨骼关节、动作、互动菜单、双人剧场与人设台词。
> 4. **三大最高优先级重点关照对象**：**爱吏 & 日奈子（`kitakawa`）**、**春香 & 优（`sakura`）**、**鹿乃 & まほろ（`kano` + 单人 `mahoro2d`）**。
>
> **红线约束**：
> - 严禁改动任何 3D 模型管线文件（`src/components/duo/model/*`、`src/assets/duo/built/*`、`mahoro.glb`）以及与本任务无关的现有未提交改动。
> - 严禁继续往 `gl.ts` 里堆叠颜色魔改着色器或往 `skin.ts` 里塞硬编码人脸/下巴/头发网格扭曲补丁；美术问题必须在资产本身解决。
> - 严禁在同一角色上混拼“精绘 WebP 头发/身体 + 扁平矢量 SVG 眼睛/躯干”。
> - 每完成一个阶段，必须跑通自动化数学/单元测试与无头浏览器实拍视觉验收（见第五部分）。

---

## 第一部分：统一「偏可爱风」视觉与技术总纲（Style Bible）

### 1.1 当前架构病灶诊断（必须终结的四套割裂管线）

目前 19 位 2D 角色分散在 4 套质量悬殊的渲染管线中，导致同屏与切换时风格严重割裂：

1. **高完成度精绘分层 WebP 管线（`head.live` + `LiveFace`，WebGL 全渲染）**：`mahoro2d`、`sheena`、`mimi`、`mei`、`yuzu`、`koito`、`touko`、`yori`、`himari`（9 人）。这是全项目视觉上限，**应作为核心基准**。
2. **缝合怪混拼管线（精绘 WebP 头发底图 + `baseOnly=true` + 扁平矢量 SVG `EyeRig` + WebGL 染色补丁 + `skin.ts` 几何扭曲）**：`airi`、`hinako`（2 人，⭐重点）。面部质感与发丝完全脱节。
3. **旧版空白 WebP + 扁平矢量 `EyeRig` + WebGL 着色器强行漂白/染红**：`haruka`、`yu`（2 人，⭐重点）。五官僵硬、发梢/发带颜色失真。
4. **手写粗糙 SVG 头部 + 混拼身体 + 矢量 `EyeRig`**：
   - `kano`、`mahoro`（2 人，⭐重点）：手写粗描边扁平矢量 SVG（`kano-scarf.svg`、`kano-stage.svg`、`mahoro-ribbons.svg`、`mahoro-stage.svg`），与精绘风的 `mahoro2d` 判若两款软件。
   - `shimamura`、`adachi`（2 人）：SVG 迷你剧场头（`*-theatre.svg`）+ 被纵向压扁（`height: 0.60`）的旧精绘 WebP 身体，手臂细如牙签。
   - `mai`、`renako`（2 人）：SVG 头 + SVG 躯干（`watanare-uniforms.svg`）+ 旧模糊 WebP 四肢（`*-uniform.webp`）+ `gl.ts` `panel 6` 膝盖色块遮瑕补丁。

### 1.2 全局统一审美规范（偏可爱风）

- **线稿规范**：一律采用**柔和彩色暖调线稿**（随材质深浅取暖棕/深酒红/冷靛蓝，禁止纯黑 `#000000` 粗黑线，禁止无粗细变化的廉价 SVG 等宽描边）。
- **上色与光影**：采用“日系赛璐璐明暗块 + 柔和厚涂过渡 + 暖色边缘光（Rim Light）”质感；肌肤通透带粉嫩颊晕与耳尖/指尖微红；头发具备柔和发丝分组、弧形天使环高光（发色偏深的角色用克制柔光）与发梢半透明透光感。
- **眼睛规范**：统一多层次通透渐变虹膜（顶部睫毛阴影 → 饱和主色 → 底部透亮反光月牙 → 清晰主高光 + 辅助小高光点），按角色性格调整眼型（下垂无辜眼 / 圆润元气眼 / 微眯清冷眼 / 慵懒半睁眼），**禁止所有角色共用一套模板眼神**。
- **手部规范**：废弃全员共用的单调“圆球连指手套”，按手势与角色体型统一绘制圆润可爱的迷你五指/剪刀手/嘘手势/握持手/猫爪手（详见 2.6）。
- **分级头身比体系（保留有官方 Q 版作品的辨识度，同时消除突兀割裂）**：

| 风格层级 | 目标头身比 | 目标渲染管线 | 覆盖角色 | 视觉参考锚点 |
| :--- | :--- | :--- | :--- | :--- |
| **Tier A：官方超萌二头身 Q 版** | `1.85–2.15` 头身 | 统一高清矢量或精绘 Q 版（头、躯干、四肢、手部画风 100% 同源） | `shimamura`、`adachi`（1.85头身）；`mai`、`renako`（2.15头身） | 项目内 `models/pet-references-20261226/a-mini0.webp`（安达岛村迷你剧场）、`w-chibi.png`（《我怎么可能成为你的恋人，不行不行！》官方 Q 版） |
| **Tier B：核心软萌 2.5 头身精绘 Q 版（全软件主力统一标准）** | `2.40–2.65` 头身 | **全部统一为 `head.live` 分层精绘 WebP（`LiveFace`）+ 精绘分件身体 WebP** | `mahoro2d`、`kano`⭐、`mahoro`⭐、`haruka`⭐、`yu`⭐、`sheena`、`mimi`、`koito`、`touko`、`yori`、`himari`、`mei`、`yuzu` | 以 `mahoro2d`（水玉子×へちま软萌梦幻精绘）、`sheena`/`mimi`/`koito`/`himari` 的 `*-head.webp` 为画质底线；`sakura` 参考 `s-mini2.jpg` + `s-haruka.jpg`/`s-yu.jpg`（芳文社软萌粉彩水彩感） |
| **Tier C：精致微暗萌反差 2.6 头身漫改 Q 版** | `2.60` 头身 | **统一为 `head.live` 分层精绘 WebP（`LiveFace`）+ 精绘分件身体 WebP** | `airi`⭐、`hinako`⭐ | 参考 `models/pet-references-20261226/k-1.jpg` & `k-special.jpg`（まにお细腻柔美线条），保持与 Tier B 同等精绘质感与 2.6 头身可爱比例，但以高对比纯黑发 vs 冰银白发、微遮眼睑、清冷柔弱神态体现“外表精致可爱、内里微暗病娇/共依存”的反差 |

### 1.3 `LiveFace` 分层 WebP 资产标准（适用于升级后的 `airi`/`hinako`/`haruka`/`yu`/`kano`/`mahoro` 及既有精绘角色）

升级到 `LiveFace` 的角色，均遵循 `src/components/duo/rig/skin.ts` 中 `HeadRig.live` 与 `rig.json` 的标准图块契约：
- **画布坐标系**：统一在 `1024 × 1536` 逻辑空间排版（`MIDDLE = 512`，`NECK = 604`，`GROUND = 1476`）。
- **头部图集 `src/assets/duo/rig/<art>-head.webp`**：必须独立拆分并对齐以下图块，写入 `src/assets/duo/rig/rig.json`：
  - `back`（后发）、`front`（前发/鬓角/发饰，**围巾等颈部以下衣物严禁画进头部图层**）、`base`（完整无五官脸型与颈影，透明发际线边缘干净无锯齿）、`blush`（柔和颊晕）、`flush`（害羞/哭泣全脸红晕）
  - 左右眼分离：`ballL/R`（含上缘阴影的眼白）、`irisL/R`（角色专属通透多层虹膜，**严禁依赖 `gl.ts` `irisTone` 变色**）、`browL/R`（贴合发色的细绘眉毛）
  - 6 种眼睑图块（左右分离）：`openL/R`、`halfL/R`、`wowL/R`、`arcL/R`、`napL/R`、`sungL/R`
  - 14 种嘴型图块：`smile`、`beam`、`chirp`、`laugh`、`roar`、`tiny`、`flat`、`oh`、`dot`、`pout`、`wavy`（**必须画成向下委屈波浪嘴，严禁画成上扬笑嘴！**）、`timid`、`la`、`ah`
  - 可选：`ahoge`（呆毛）、`tailL/R`（双马尾）、`bowL/R`（发结）
- **身体图集 `src/assets/duo/rig/<art>-uniform.webp`**：包含 `torso`、`armL`、`armR`、`legL`、`legR`，手臂与腿部均以关节枢轴 `(0, 0)` 垂直自然下垂绘制，肩部预留圆润包络供无缝旋转，手肘处保持纹理清晰（条纹/格纹/卷袖在 `arm.ts` 对应接缝参数精确校准）。

---

## 第二部分：全局系统级代码与绑定改造（P0 最高优先级）

> **执行说明**：以下 9 项系统级缺陷影响全员或大面积角色，必须在单角色精修前或同步完成。所有数据依据均来自对全部 19 角色在全套动作下的 WebGL 网格三角形面积、肘关节角度、投影臂长与逐帧速度的实测审计。

### 2.1 修复 `EyeRig.tsx` 灾难级「虹膜消失」Bug 与「钥匙孔破嘴」Bug

- **涉及文件**：`src/components/duo/EyeRig.tsx`、`src/components/duo/EyeRig.test.ts`
- **问题 1（严重渲染 Bug）**：在 `EyeRig.tsx:435-437`，`<clipPath id={clip + "-clip"}><use href={`#${clip}`} /></clipPath>` 引用了 `<defs>` 里的 `<path id={clip} data-part="white" />`。当 `Puppet.tsx` 首次在 `visibility: hidden` 状态下通过 `drive` 动态修改 `white[i].setAttribute("d", ...)` 时，Chromium/WebKit 不会刷新 `<clipPath>` 内部的 `<use>` 几何缓存，导致 `haruka`、`yu`、`shimamura`（以及任何保留 `EyeRig` 的 `adashima`/`watanare` 角色）**实机渲染中虹膜被裁剪为空，变成诡异的全白眼珠**。
  - **如何修改**：
    1. 删除 `<defs>` 中依赖 `<use>` 的写法，直接在 `<clipPath id={clip + "-clip"}>` 内放置真实的 `<path data-part="clip" d={white} />`，眼白本体直接渲染为独立的 `<path {...regular} data-part="white" d={white} fill={...} />`。
    2. 在 `useLayoutEffect` 中同步查询 `const clips = paths("clip")`，每次更新 `white[i].setAttribute("d", shape.white)` 时，同步执行 `clips[i].setAttribute("d", shape.white)`。
- **问题 2（惊愕/哭泣嘴型破相）**：在 `EyeRig.tsx:182-189`，通用分支 `if (gap > 0.06 && (mood === "cry" || mood === "surprise"))` 使用了带中间下凹 `tremble` 贝塞尔公式，导致 `haruka`、`yu`、`kano`、`mahoro` 等角色的 `surprise` 嘴变成难看的“钥匙孔/兔唇豁口”。
  - **如何修改**：
    1. 将 `mood === "surprise"` 拆出独立分支：绘制圆润柔和的竖椭圆或微倒三角可爱“o”形小嘴（如 `M${-rx} 0 C${-rx} ${-ry} ${rx} ${-ry} ${rx} 0 C${rx} ${ry*1.15} ${-rx} ${ry*1.15} ${-rx} 0 Z`，其中 `rx = 6 + 6 * gap`，`ry = 8 + 14 * gap`）。
    2. 将 `mood === "cry"` 的通用嘴型改为柔和的向下弧形哭泣/委屈微张嘴（上唇略呈柔和倒拱，无尖锐下凹豁口）。

### 2.2 修复全员 19 角色 `sit` / `sleep` / `read` 腿部膝盖穿模折叠

- **涉及文件**：`src/components/duo/rig/skin.ts`（L486–515, L609–647）、`src/components/duo/rig/motions.ts`（L93–104 `sitting`）、`src/components/duo/rig/rig.test.ts`
- **实测证据**：全部 19 位角色在 `sit` / `sleep` / `read` 动作中 `legL`/`legR` 均出现负面积自交三角形（最严重：`yuzu` 26 个负面积三角形 / `-284 px²`，`yu` 24 个 / `-263 px²`，`mimi` 16 个 / `-197 px²`，`renako` 14 个，`mahoro2d` 9 个，`kano`/`mahoro` 各 8 个）。
- **根因**：`sitting()` 将 `hipY` 压低至 `405–415`（接近 `ankle` 长度），导致 `skin.ts:624-644` 中髋到脚踝的直线距离 `d` 急剧萎缩，连续单网格 `limb()` 在 `knee = 70` 的狭窄过渡区强行做近 160° 发夹弯，内外侧网格点互相穿过。
- **如何修改**：
  1. 参照 `arm.ts` 的肘部分段思路，将 `legL`/`legR` 网格在膝关节处拆分为**大腿段（thigh）与小腿/脚段（shin）两段独立枢轴带圆帽重叠**，或者在 `p.kneel > 0` 时改用“坐姿/跪坐透视压缩模型”：
     - 限制膝关节最大折角，使网格内侧顶点不越过膝盖中心线（保证单调性 `dot(tangent, prev_tangent) > 0`）。
     - 当 `kneel` 趋近 `1` 时，大腿平滑前伸/外展、小腿自然内收于裙摆下方（通过合理的 `s1`/`s2` 透视缩放替代 160° 暴力回折），并保证脚鞋自然平贴地面。
  2. 在 `src/components/duo/rig/rig.test.ts` 新增断言：对全部 19 角色在 `sit`、`sleep`、`read` 关键时间点采样，`legL` 与 `legR` 的所有网格三角形有向面积 `minArea > 0`（零折叠）。

### 2.3 修复 18/19 角色前发 `front` 网格交叉撕裂折叠

- **涉及文件**：`src/components/duo/rig/skin.ts`（L360–408）
- **实测证据**：18 位角色在 `hug`/`cheer`/`sleep`/`curious`/`walk`/`skip`/`wave`/`tease` 等大幅摆头/跳跃动作中，`front` 网格发生严重负面积翻转（`mai`: 23 三角 / `-4333.7 px²`；`mahoro`: 28 三角 / `-3769.68 px²`；`adachi`: 11 三角 / `-3354.2 px²`；`mimi`: 22 三角 / `-3120.23 px²`；`sheena`: 14 三角 / `-3025.33 px²`；`renako`: 22 三角 / `-2835.31 px²`；`shimamura`: 11 三角 / `-2757.14 px²`；`kano`: 16 三角 / `-944.92 px²`）。
- **根因**：`skin.ts:387-397` 用 `free = smooth((Math.abs(u) - 165) / 90)` 在 `|u| = 165..255` 区间线性混合两套起点完全不同（`frontTop = 380` vs `lockTop = 560`）的 `swing()` 位移；当 `loose.hair` 摆角达到 ±35°–48° 时，外侧列位移远大于内侧列，导致外侧头发列直接反穿进内侧脸颊列。
- **如何修改**：
  1. 取消两套分离 `swing()` 的硬叠加，改为先按 `|u|` 平滑插值单一物理起点高度 `anchorY = mix(lockTop, frontTop, free)` 与等效摆长 `len = Math.max(80, frontY + frontH - anchorY)`，再只调用一次平滑连续的 `swing((y - anchorY) / len, len, u)`。
  2. 对 `onFront` 引入摆幅阻尼（尤其在 `y < NECK` 的鬓角与脸颊过渡带限制横向压缩率），并在每行顶点生成后加一道轻量水平单调性护栏（相邻列 `x` 间隔不得小于原网格间距的 `0.25` 倍，禁止相邻列交叉翻面）。
  3. 同步调校 `physics.ts` 中 `loose.hair` 的最大角度钳位（例如 `±28°`），防止甩头或落地瞬间发梢甩飞撕裂。
  4. 在 `rig.test.ts` 新增断言：全员在 `hug`、`cheer`、`sleep`、`curious`、`walk`、`skip` 下 `front` 网格 `minArea > 0`。

### 2.4 重构臂部 IK、肘关节防发夹弯、极端透视保护与 `THEATRE`/`SCHOOL` 头部坐标适配

- **涉及文件**：`src/components/duo/rig/skin.ts`（L448–453, L525–562）、`src/components/duo/rig/arm.ts`（L24–30, L59–120）、`src/components/duo/rig/gl.ts`（L34–46, L91–110）
- **实测证据**：
  - **177°–180° 肘部发夹弯**：全部 19 位角色在使用 `at(x, y)`（旧 2D `k=1` IK）的动作（`shy`、`yawn`、`think`、`curious`、`collar`、`paws`、`dote`、`blossom`、`hush`、`hide`、`fidget`、`letter`、`curl`、`peace`、`selfie`、`mic`、`tuck`、`tease`、`act`、`fold`）中均反复触及 `177°–180°` 折叠，手肘处形成尖锐折角或肉球凸起。
  - **极端透视坍缩（小臂消失）**：`touko:cocoa` 最小投影段长仅 `22px`、`mei:cocoa` `32px`、`yori:cocoa` `41px`、`himari:cocoa/cupcake` `44–45px`、`mahoro2d:yawn` `45px`、`yuzu:cocoa` `46px`、`yu:doughnut/cocoa` `53–54px`——小臂缩成一团像素糊在胸口。
  - **`THEATRE`/`SCHOOL` 坐标错位灾难**：`skin.ts:311` 对 `adachi`/`shimamura` 施加 `{ head: 1.31, height: 0.60, width: 0.76, chin: 594 }`，对 `mai`/`renako` 施加 `{ head: 1.18, height: 0.80, width: 0.95, chin: 596 }`，但 `motions.ts`/`signature.ts` 中的手部坐标（如 `hide` 的 `y=452`、`shy` 的 `y=550`、`dote` 的 `y=566`）全按 `NORMAL` 空间写死，导致 `adachi:hide` 双手直接**插进眼球**，`adachi:shy` 手臂严重折断。
  - **裸臂与花纹袖肘部接缝破损**：`kano`（白泡泡袖 + 裸臂）、`mahoro`（斜格纹袖在肘部错位剪切）、`yori`（`arm.ts:25` `cut: 90` 卷袖在 `gl.ts` `panel 1/5` 处将白袖口与肤色糊成锯齿）、`mei`/`yuzu`（裸臂在 `fold`/`selfie` 处夹瘪）、`haruka`/`yu`（`wave`/`dote` 时肩头与躯干脱节露缝）。
- **如何修改**：
  1. **统一 IK 到 3D 极向量求解器**：将 `skin.ts:525-549` 简陋的 2D `v("k") > 0` 支路升级为复用 `arm.ts` 的 3D 极向量求解逻辑 `reachArm`（带柔和肘外展与深度透视），消除两套 IK 分裂。
  2. **加装肘部屈曲上限与最短投影段长下限**（在 `arm.ts` `reachArm` / `poseArm` 中）：
     - 硬性限制最终有效肘屈曲角 `Math.abs(flex) <= 145 * RAD`（当目标点过于贴近肩膀时，通过柔和抬肩 `raise` 与微外展肘极向量 `outside` 来化解，禁止手臂对折成一条直线）。
     - 硬性限制投影段长 `high >= 0.42 * a`、`low >= 0.42 * b`（当手举向正前方喝可可/吃甜点时，让肘部自然略微向外侧下方展开以保留优雅的轮廓弧度，彻底消灭 `22px–45px` 缩水断臂）。
  3. **头部相对坐标自适应缩放**（在 `skin.ts` `onBody` / 目标映射处）：
     - 凡手部目标点位于头部区域（`y < NECK`）时，依据 `proportions(this.art)` 的 `chin` 与 `head` 比例将逻辑脸部坐标（眼睛/脸颊/嘴唇相对 `NECK` 的偏移）映射到该角色的实际缩放后脸部空间（`y_mapped = chin + (y - NECK)` 并经 `onHead` 正确放置），同时对过窄身宽的 `THEATRE` 角色适当约束胸前交叉手部的 `x` 偏移，确保 `adachi`/`shimamura`/`mai`/`renako` 捂脸（`hide`）、捧脸（`shy`/`dote`）、比耶（`peace`）、嘘（`hush`）都精准落在对应五官位置，绝不戳眼。
  4. **修复裸臂/卷袖/格纹袖接缝与肩部衔接**（`arm.ts` & `gl.ts`）：
     - 裸臂角色（`kano`、`mei`、`yuzu`、`yori`、`mahoro2d`）在 `gl.ts` `panel 1/5` 肘部补圆时，禁用强深色折痕 `crease`（裸皮肤弯肘不需要衣服褶皱黑线，只需要极淡肤色微影），并校准 `arm.ts:24-28` 的 `radius` 与中心偏移 `elbow`/`wrist`。
     - `yori` 的卷袖（`cut: 90`）：在 `gl.ts` `panel 1/5` 中，当 `panel == 1`（上臂白袖）和 `panel == 5`（小臂裸肤）交界处，**不要用同一个 `seam.xy` 采样色跨材质涂抹**，而是分别为上臂段采样上臂靠近 `cut` 处颜色、小臂段采样小臂靠近 `cut` 处颜色，彻底消除白袖涂到皮肤上的糊边。
     - `gl.ts:34-46` 肩部衔接（`panel == 1`）：扩大肩部内侧平滑过渡兜底（或为所有角色制服肩部预留圆弧包覆），避免 `haruka`/`yu`/`sheena`/`kano` 高举手（`wave`/`hug`/`cheer`）时肩窝脱节。

### 2.5 修复动作底层 Bug、消除速度尖峰（抽搐/瞬移）与独处模式守卫

- **涉及文件**：`src/components/duo/rig/signature.ts`、`src/components/duo/rig/singer.ts`、`src/components/duo/rig/motions.ts`、`src/components/duo/rig/actor.ts`、`src/components/duo/rig/performer.ts`
- **实测证据与根因**：
  1. **`signature.ts:19-20` 严重笔误**：
     ```ts
     const near = (me: Self): "l" | "r" => (sideOf(me) > 0 ? "r" : "l");
     const far = (me: Self): "l" | "r" => (sideOf(me) > 0 ? "r" : "l"); // BUG! 与 near 完全一样！
     ```
     导致 `fold`、`peace`、`twirl`、`tug`、`selfie`、`offer`、`curtsy` 踩脚/抬脚的左右腿逻辑混乱！
     - **修复**：`far` 必须改为 `(me: Self): "l" | "r" => (sideOf(me) > 0 ? "l" : "r")`。
  2. **`singer.ts:264` `reach` 动作 `208 px/frame` 暴力瞬移**：
     `R: keep > 0.02 ? { ...at(22, 770, 0), k: keep } : { k: 0, a: 16 + 112 * up, ... }` 在 `t ≈ 2.5s` 时从 FK 瞬间跳变到 IK，`R` 手单帧甩动 `208px`！
     - **修复**：将 `reach` 的右手改为全程连续轨迹（用平滑曲线过渡上举与收回胸前，或用同一套 `cradle`/IK 轨迹随 `t` 连续插值 `x, y`，禁止三元表达式在中间帧切换 `k: 0` 与 `k: 1`）。
  3. **FK ↔ IK 切换与 `Lz`/`Rz` 阶跃跳变**：
     `Takeover` 直接对原始键值（`a, e, k, x, y`）线性插值，当动作在 FK（`k=0`）与 IK（`k=1`）之间切入切出时，肘部会绕诡异大弧甚至瞬移；同时 `isStep` 使 `Lz`/`Rz` 瞬间从 `-1`/`0` 跳到 `1`，手臂突然瞬移到脸前面。
     - **修复**：
       - 在 `skin.ts` 或 `actor.ts` 中，当 `k` 或 `cradle` 处于过渡区间 `(0, 1)` 时，先分别算出 FK 与 IK 的目标关节角 `(r1, r2, r3)` 并按最短角差 `wrap()` 插值，避免绕远路抽搐。
       - 调整关键动作（`curious`、`paws`、`yawn`、`think`、`shy`、`tuck`、`scratch`、`tease`、`look`、`hug`）的 `z` 切换时机，使其在手臂经过躯干侧方低位时切换层级，避免在脸正前方凭空闪烁穿层。
  4. **过度生硬的速度尖峰（实测 `>100 px/frame`）**：
     - `startle`（`yu` `274 px/f`、`yuzu` `212 px/f`、`adachi` `159 px/f`）：`motions.ts:666-672` `0 → 0.13s` 仅 130ms 急拉 `y=-58` 且手臂 `a: 16→74, e: 0→52`。改为 `0 → 0.18s` 带缓出（ease-out）曲线并收敛过猛的手臂角度，将单帧尖峰压至 `< 55 px/frame`，保留受惊灵动感但不闪现。
     - `slap`（`mahoro2d` `216 px/f`）：`singer.ts:185` `hit` 在 `t=0` 竟直接从 `0.4` 起跳并在 `0.1s` 冲到 `1`！改为 `t=0` 从 `0` 起步经蓄力再拍掌。
     - `panic`（`adachi` `175 px/f`、`renako` `151 px/f`）：`signature.ts:175` `wave(t, 4.2)` 频率过高（每秒 4.2 次剧烈来回甩臂）且 `hold` 仅 `0.16s` 起步。将频率降至 `2.6–3.0 Hz`，起步缓入增至 `0.24s`，幅度收小 25%。
     - `cheer`（`yu` `143 px/f`、`mahoro2d` `113 px/f`）& `land`（头部 `70–111 px/f`）& `groove`（`t=4.2s` `99 px/f`）& `look`（`t=3.13s` `67 px/f`）：全部拉顺起止包络（`hold` 淡入淡出 `>= 0.28s`），避免落地/收尾急刹。
  5. **独处模式（`me.to === 0`）伙伴交互动作守卫**：
     当单人桌宠模式启用（如 `desktopPet === "sheena" | "mimi"` 或 `mahoro2d` 单人）时，`me.to === 0`，但 `hug`、`nestle`、`stroke`、`tug`、`hold`、`peek`、`tease` 会默认 `me.to || 1` 朝空气单方面拥抱/靠肩/摸空气。
     - **修复**：在 `motions.ts` / `signature.ts` 中，当 `me.to === 0` 时，为上述伙伴动作提供自然的面向用户（居中）或自抱/歪头单人变体，或由 `Director` / `manners` 自动过滤掉纯双人动作。

### 2.6 升级“圆球手套手”为动作感知多手型系统 + 全员肤色匹配

- **涉及文件**：`src/components/duo/rig/puppetMotion.mjs`（L115–128）、`src/components/duo/rig/Puppet.tsx`（L82–84, L156–170）
- **现状问题**：`puppetMotion.mjs` 只有 2 个肥圆连指手套 SVG（`handSVG`、`openSVG`），且 `skinTones` 只配置了 6 个角色！因此 `peace`（比耶✌️）、`fingerheart`（比心🫰）、`hush`（嘘🤫）、`paws`（猫爪🐾）、`antlers`（比鹿角🦌）、`fists`（握拳✊）、`guitar`/`mic`/`offer` 全部渲染成圆鼓鼓的肉球手套，极大拉低可爱度与表现力。
- **如何修改**：
  1. 在 `puppetMotion.mjs` 扩展 `handPicture(art, pose, lineColor)` 支持 **8 种精致可爱的日系 Q 版手型**（均保持柔和彩色描边 + 微红指尖渐变，匹配 2.5 头身 / 2 头身画风）：
     - `relaxed`：自然柔和微曲小手（站立/行走默认）
     - `open`：五指微张张开手掌（`wave`、`highfive`、`slap`、`antlers`、`nope`）
     - `peace`：清晰可爱的剪刀手 ✌️（`peace`、`selfie` 副手）
     - `point`：竖起食指的嘘/指点手势 🤫☝️（`hush`、`tell`、`compose`）
     - `heart`：手指比心 🫰（`fingerheart`）
     - `paw`：软萌弯曲猫爪手 🐾（`paws`）
     - `fist`：可爱小握拳 ✊（`fists`、`cheer`、`panic`）
     - `grip`：柔和抓握/捧持手（`mic`、`guitar`、`cocoa`、`phone`、`letter`、`blossom`、`offer`、`snack`）
  2. 为全部 19 位角色补齐精确的 `skinTones` 与对应温暖描边色 `handInk`（直接从各角色 `*-head.webp` 面颊基底色吸取，彻底消除手脸/手腕色差）。
  3. **移除 `Puppet.tsx:167-169` 对 `mei` 的硬编码特例**（`overHair = actor.art === "mei" || ...` / `aboveFace = ... actor.art === "mei" || ...`）：修复芽衣手臂网格位置后，不再强制把芽衣的手臂悬浮画在头发上面。

### 2.7 建立共享换装（`tea` / `kimono` / `winter` / `pajama` / `fawn`）头饰与围巾防穿模机制

- **涉及文件**：`src/components/duo/rig/rigs.ts`、`src/components/duo/rig/skin.ts`、`src/components/duo/rig/Puppet.tsx`
- **实测问题**：
  - `kano` 穿 `winter` 出现**双层围巾穿模**（自身红围巾被错误画在头部 `kano-scarf.svg` 上，换装后红围巾与冬装白围巾重叠）；穿 `tea`/`kimono`/`pajama`/`fawn` 时也突兀地戴着红围巾。
  - `kano`、`mahoro` 穿 `fawn`（小鹿斗篷）出现**两对共 4 只鹿角叠在一起**。
  - `mahoro`（白贝雷帽）、`haruka`（巨型白发带）、`yu`（大雏菊发饰）穿 `tea`/`kimono`/`fawn` 时与共享 `hat` 层严重打架穿模。
  - `airi` 穿 `fawn` 时黑色长鬓角与斗篷边缘穿插。
- **如何修改**：
  1. 将 `kano` 的红围巾彻底从头部资产移至其专属制服身体 `kano-uniform.webp` 的 `torso` 层（详见 3.3）。
  2. 在 `rigs.ts` / `skin.ts` 增加角色头部特征元信息 `headMeta`（例如：`hasAntlers?: boolean`、`hasHat?: boolean`、`hatOffset?: [dx, dy, scale]`）：
     - 当 `outfit === "fawn"` 且角色 `hasAntlers === true`（`kano`、`mahoro`）时，隐藏共享 `fawn` 斗篷的外部鹿角图层（或提供无角斗篷帽变体），保留角色原生鹿角与鹿耳。
     - 当角色自带帽子（`mahoro` 的贝雷帽）穿戴 `tea`/`kimono`/`fawn` 时，提供无帽头层或隐藏冲突共享 `hat`，避免帽上叠帽。
     - 为 `haruka`（右侧大蝴蝶结）、`yu`（双侧雏菊）、`kano`/`mahoro`（鹿角）配置精准的共享 `hat` 锚点偏移与缩放，并让 `fawn` 斗篷边缘与长发（`airi`/`mei`/`mai`/`touko`）有合理的图层前后序。

### 2.8 修复 `LiveFace` 公共「边哭边笑」缺陷

- **涉及文件**：`src/components/duo/rig/live.ts`（L28–39）、以及 4 位角色的头部图集 `mahoro2d-head.webp`、`mimi-head.webp`、`touko-head.webp`、`himari-head.webp`
- **实测问题**：在实拍全表情图集中，`mahoro2d:cry`、`mimi:cry`、`touko:cry`、`himari:cry` 在流着眼泪的同时，嘴角竟然呈现**明显上扬的“微笑”波浪嘴**（极其惊悚/出戏）！原因是这 4 张图集里的 `wavy` 图块被画成了可爱波浪猫嘴/微笑嘴，而 `LIVE_LOOKS.cry` 直接调用了 `lips: "wavy"`。
- **如何修改**：
  1. 检查全部 `LiveFace` 角色（含即将升级的 6 位角色）图集中的 `wavy` 图块，**将其统一重绘为嘴角明显下垂、委屈微颤的哭泣/发愁波浪嘴**；若角色需要猫嘴/得意波浪嘴，不应占用 `wavy` 槽位。
  2. 在 `live.ts` 中核查所有角色的 `cry` 与 `worried` 表情：确保 `cry` 的眉毛为内八字高挑委屈眉（`tilt >= 15`）、眼睛含泪微颤、嘴型为向下哭泣嘴或微张抽泣嘴（绝不上扬）。

### 2.9 全面清除临时着色器魔改与硬编码几何扭曲

- **涉及文件**：`src/components/duo/rig/gl.ts`（L62–84, L138, L183）、`src/components/duo/rig/skin.ts`（L369–384）
- **如何修改**：
  - 随着第三、四部分资产重绘完成，**彻底删除**：
    - `gl.ts:62-69`：`panel == 6`（玲奈子膝盖肤色遮瑕补丁）
    - `gl.ts:70-84` & `L138`：`panel == 7`（优发梢霓虹橘红染色）、`panel == 8`（春香强行漂白粉发带）、`panel == 10`（日奈子蓝洗滤镜）、`panel == 11`（爱吏头发强行变黑）
    - `gl.ts:183`：`irisTone` 针对 `airi`/`hinako` 的硬编码偏色乘法（还原为 `[1, 1, 1]`）
    - `skin.ts:369-384`：对 `airi`（强行拉伸刘海/垫圆下巴）、`hinako`（强行收发尖/拉低刘海）、`mei`（强行内压侧发 `nx -= u * .39`）的硬编码网格扭曲——全部通过重绘/修正原始资产本身的轮廓来自然达成。

---

## 第三部分：重点关照三组角色深度改造指南（P0/P1 核心）

> 这三组共 **7 个 2D 形态**（`airi`、`hinako`、`haruka`、`yu`、`kano`、`mahoro`、`mahoro2d`）是目前改进空间最大、用户重点关照的对象，必须投入最高美术与程序精度逐项打磨。

---

### 3.1 爱吏（`airi`）& 日奈子（`hinako`）——《きたない君がいちばんかわいい》（`kitakawa`）

#### 组级风格与原作锚定（Tier C：精致微暗萌反差 2.6 头身）
- **原作设定核对**（参考项目内 `models/pet-references-20261226/k-1.jpg`、`k-2.jpg`、`k-special.jpg` 及まにお原作漫画）：
  - 本作无动画与官方大头 Q 版，画风核心是**まにお纤细柔美、带脆弱透明感与强烈黑白发色对比的少女漫风格**。
  - **风格定位**：升级为与 Tier B 同等精绘水准的 **2.6 头身 `LiveFace` 分层 WebP**（彻底废弃当前“精绘头发 + 扁平 SVG `EyeRig`”缝合怪！），在保持整体软件“偏可爱风”的精致萌感前提下，通过**清冷微眯/无辜水润的眼型、略低饱和度的优雅配色、纤细颈肩与克制表情**保留原作独特的“优等生控制欲 × 柔弱共依存”气场。
  - **原作制服纠偏**（对照 `k-1.jpg`）：原作第 1 卷校服是**米灰卡其色（taupe-khaki）水手服上衣 + 白色水手领配深墨绿色双条纹 + 白色/墨绿领结 + 深橄榄炭灰百褶裙 + 黑色长袜/连裤袜与深色乐福鞋**；而当前 `airi-uniform.webp` / `hinako-uniform.webp` 画成了廉价的纯巧克力褐色连衣裙 + 白色玛丽珍短袜，与原作完全不符！必须按原作重绘。
  - **人设背景纠偏**：原作中两人是**同班同学**（表面上是班里人气优等生与被孤立的安静少女，私下有着谁也不能知道的秘密共依存关系），**并非** `companion.rs:58` 误写的“青梅竹马”！

---

#### 角色 1：爱吏（`airi` / `kitakawa` 左侧 `sheena` 位）

1. **外观与立绘重绘**
   - **目标文件**：重绘 `src/assets/duo/rig/airi-head.webp`、`src/assets/duo/rig/airi-uniform.webp`；更新 `src/assets/duo/rig/rig.json` 中 `airi` 项；**删除 `EyeRig.tsx:26` 的 `EYES.airi`（含 `anchors: [441, 518]`）**，使 `Puppet.tsx:58` 自动切入原生 `LiveFace` 管线！
   - **核心不像点与重绘要求**：
     - **发色与发型**：当前被 `gl.ts` `panel 11` 强行染暗但仍泛灰褐泥感，且右侧只隐约有一条怪异细条；必须直接画成**丝滑柔亮的乌黑长直发（姬发式切齐鬓角 + 齐刘海微微轻薄分缝）**，并在**左右胸前对称垂落两条精致细长三股辫，辫梢系着醒目的酒红色小丝带结**（严格对照 `k-1.jpg`、`k-special.jpg`）。
     - **瞳色与眼型**：原图与旧 `EyeRig` 偏圆偏萌且颜色发红褐；重绘 `irisL/R` 为**清透偏暗的暖琥珀深棕瞳（不是亮红瞳！）**，眼型修长优雅略带一丝“半垂优等生俯视感”的上眼睑阴影，睫毛纤长微翘。
     - **制服重绘**：改为原作米灰卡其水手服（白领 + 墨绿双条纹 + 精致墨绿/暗红领巾结）+ 深橄榄炭灰裙 + 黑色长袜 + 深棕皮鞋，肩袖轮廓修长精致。
2. **表情精修（`src/components/duo/rig/live.ts` `OWN_LOOKS.airi` + `airi-head.webp`）**
   - **`smile`（日常微笑）**：优雅得体的优等生微笑（微弯闭嘴 `tiny`/`smile`，眉眼放松但保留一点距离感，不要傻甜呆笑）。
   - **`beam` / `joy`（开心）**：当前 `joy` 嘴巴大张像小学生；改为**克制的轻笑/眉眼弯弯带一丝得意与宠溺的微笑**（`joy` 用 `arc` 眼配柔和半开 `chirp`/`smile`，绝不用夸张张大嘴 `laugh`）。
   - **`shy`（害羞）**：当前 `EyeRig` 下的 `shy`（`features.ts:144`）半闭眼斜视+嘴角微翘，**实拍看起来像喝醉了/轻蔑冷笑**！改为**罕见地移开视线、微皱细眉、轻咬或抿紧小嘴（`timid`），耳根与面颊透出克制粉红**。
   - **`soft`（温柔/私密）**：爱吏最具灵魂的表情——半垂眼睑带占有欲的温柔注视 + 嘴角轻微上扬，仅对日奈子/独处时流露。
   - **`cry`（哭泣）**：当前是粗糙霓虹蓝漫画泪条；改为眼眶蓄满清透水光与滑落细泪、紧抿微颤的下弯嘴（`wavy`），表现出强忍崩溃的脆弱感而非嚎啕大哭。
   - **`pout`（吃醋/不悦）**：冷淡斜睨眼神 + 平直紧闭嘴（`flat`）+ 压低细眉，体现“表面不动声色、心里占有欲爆棚”的冰冷不悦。
3. **关节与穿模修复**
   - **`stand` 站姿与 `fold` 抱臂**：`manners.ts:302` 的站姿 `L: { k: 1, x: -76, y: 806 }, R: { k: 1, x: -68, y: 838 }` 和 `signature.ts:69-70` `fold` 使两臂在胸前强行反交叉打成“肉球死结”，肘角逼近 `180°`。改为柔和自然的优雅抱臂/单手轻搭另一只小臂姿态（用 `cradle` + 肘角限制 `<= 140°`），手型改为纤细 `relaxed`。
   - **`hush` / `curl`**：`hush`（嘘）配合新 `point` 竖食指手势，精准点在嘴唇前（不遮半张脸）；`curl`（卷发丝）精准落在胸前细辫子梢位置，动作幅度优雅轻柔。
   - **`sit` / `sleep` 坐姿**：当前坐姿后发被水平切齐成生硬直线且腿部折出 8 个负面积三角形。重构后发下摆柔和垂落入腿侧，结合 2.2 修复坐姿腿部折叠。
   - **长发与 `fawn` 斗篷穿模**：调整 `airi` 前发长鬓角在穿 `fawn` 斗篷时的自然收束，避免插进斗篷领口。
4. **动作流畅度优化**
   - 优化 `flip`（甩发）与 `hush` / `tease` 切入速度，去掉生硬急停，体现优等生从容的 `tempo: 0.94` 优雅节奏。
5. **人设 OOC 纠偏**
   - `src/components/duo/rig/manners.ts:310`：`faces` 中 `clap: "joy", wave: "joy"` 过于活泼违和 → 改为 `clap: "smile", wave: "beam", hush: "soft", tease: "soft", fold: "pout", phone: "calm"`。
   - `src/components/duo/rig/manners.ts:304`：`habits` 保留 `[["curl"], ["hush"], ["fold"], ["flip"], ["tease"], ["memo"], ["sigh"]]`（用 `memo` 优等生笔记本替代泛泛玩手机 `phone` 更贴合原作优等生设定）。
   - `src/components/duo/rig/stage.ts:227-230`：`SCENES.airi` 第 3 幕 `both(s, "phone", "doughnut")` 极其 OOC → 改为“整理发带/秘密笔记”桥段：`near(s, async () => { await both(s, "memo", "peek"); await both(s, "hush", "shy"); await both(s, "stroke", "nestle"); })`。
   - `src-tauri/core/src/domain/companion.rs:58`：将 `"两人是青梅竹马的同学"` 修正为 `"两人是同班同学：爱吏在人前是完美从容的优等生，私下冷淡又有点毒舌与占有欲；日奈子安静柔弱、慢半拍，非常依赖爱吏"`。

---

#### 角色 2：日奈子（`hinako` / `kitakawa` 右侧 `mimi` 位）

1. **外观与立绘重绘**
   - **目标文件**：重绘 `src/assets/duo/rig/hinako-head.webp`、`src/assets/duo/rig/hinako-uniform.webp`；更新 `rig.json` 中 `hinako` 项；**删除 `EyeRig.tsx:27` 的 `EYES.hinako`（含 `anchors: [444, 523]`）**，切入原生 `LiveFace` 管线！
   - **核心不像点与重绘要求**：
     - **发色与发型**：彻底移除 `gl.ts` `panel 10` 蓝洗滤镜和 `skin.ts:375-378` 硬编码发尖扭曲。直接绘制**通透发光的冰银白色蓬松微卷短发（自然内扣 bob + 轻薄凌乱碎刘海，几缕极细的白色半透明发丝柔和垂过眉眼边缘）**，头顶佩戴**纤细黑色发带与左侧/顶部精致小黑丝带蝴蝶结**（对照 `k-1.jpg`、`k-special.jpg`）。
     - **瞳色与眼型**：重绘 `irisL/R` 为**清冷淡灰蓝 / 冰浅蓝瞳（pale ice-slate blue）**，下垂无辜狗狗眼（垂眼角 + 饱满水润高光 + 淡雅下睫毛），呈现易碎又惹人怜爱的神情。
     - **眉毛图层处理**：当前 `EyeRig` 把死板棕色粗眉盖在白头发外层，极其假；改用原生 `LiveFace` 后，将眉毛画成浅冷灰银色（`#8c8d99`），并在前发遮挡处做柔和半透明透显处理，避免贴纸感。
     - **制服重绘**：与爱吏同款的原作米灰卡其水手服（白领 + 墨绿双条纹），领结略微歪一点点增加笨拙惹人怜的细节 + 深橄榄炭灰裙 + 黑色长袜/短袜配深色乐福鞋，身形比爱吏略娇小纤弱 ~3%。
2. **表情精修（`src/components/duo/rig/live.ts` `OWN_LOOKS.hinako` + `hinako-head.webp`）**
   - **严重 OOC 必须立刻删除**：当前 `features.ts:154` 竟然给日奈子 `beam` 设了 `eyes: "wink"`（活泼眨眼放电）！！日奈子性格内向自卑、极其依赖爱吏，**绝不可能做出偶像式 wink**！
     - **修复**：`beam` 改为双眼微睁亮晶晶、带着小心翼翼喜悦的柔软微笑（`lids: "open", lips: "chirp"` 或柔和 `smile`，微八字温柔眉 `tilt: 8`）。
   - **`smile` / `soft`**：带着一点点惶恐又满心依赖的软软微笑（轻微八字眉 + 湿润眼神），不露出元气灿烂大笑。
   - **`joy`**：轻轻眯起弯弯眼（`arc`）+ 柔和含蓄的小开嘴（`chirp`）+ 粉嫩颊晕，像得到爱吏夸奖时的小心欢喜。
   - **`shy` / `worried` / `cry`**：强项表情，突出易碎水汪汪的大眼、微低视线、泛红鼻尖与面颊、委屈微颤小嘴（`wavy` / `timid`），去掉死板漫画蓝泪条。
3. **关节与穿模修复**
   - **`doughnut` / `nestle` / `fidget` 肘部 180° 塌陷**：实测 `hinako` 在 `fidget`/`letter`/`nestle` 中手肘折到 `179°`。通过 2.4 的统一 3D IK 与 `<=145°` 限制修复；`fidget` 双手食指对戳姿势配上新 `point`/`relaxed` 纤细小手，不再是两坨圆球相撞。
   - **`sit` / `sleep`**：修复腿部折叠三角形与短发下摆贴合颈部。
4. **动作流畅度优化**
   - 保持日奈子轻慢犹豫的 `tempo: 0.80`，但放缓 `startle` 的突变加速度，使她受惊时是“微微缩肩一颤”而非“火箭弹射”。
5. **人设 OOC 纠偏**
   - **清除元气吃货动作**：当前 `manners.ts:319-324` 与 `petPlay.ts:144-149` 塞满了 `doughnut`（大口吃甜甜圈）、`cupcake`（元气吃蛋糕）、`fists`（元气加油拳）、`clap`（欢快拍手），完全把日奈子做成了普通元气呆萌妹！
     - `manners.ts:319-324` 修改：
       - `habits`: `[["fidget"], ["letter"], ["nestle"], ["hide"], ["hum"], ["doze", "startle"], ["cocoa"]]`（删掉 `doughnut`、`cupcake`）。
       - `focus`: `[["fidget"], ["hum"], ["cocoa"]]`（安静陪伴，不在专注时大吃甜甜圈）。
       - `cues`: `allDone: "shy"` 或 `"clap"`（轻柔小幅拍手），`focus: "nod"`（删掉过度热血的 `fists`）。
     - `petPlay.ts:144-149` 修改：
       - `menu`: `["letter", "shy", "cocoa", "doze", "hum"]`（删掉 `doughnut`、`cupcake`）。
       - `partner`: `{ letter: "fold", shy: "stroke", doze: "hush", cocoa: "curl" }`。
   - **`scripts.ts:323-348` 台词微调**：将日奈子过于欢脱像普通元气少女的几句语气词收敛得更轻柔安静依赖（例如 `"直して直して〜"` → `"あの…直してくれる？"` / `"那个……可以帮我弄一下吗？"`；`"じゃあ、いっしょに勉強しよ！"` → `"あ、あの…隣で、いい？"` / `"那、那个……我可以坐旁边吗？"`；`"えらすぎるよ〜"` → `"すごいね…よかったね"` / `"好厉害……太好了呢"`；`"おくち、チャック！"` → `"うん…静かにしてるね"` / `"嗯……我会乖乖安静的"`），保持全部内容温和可爱、全年龄健康向且精准还原性格底色。

---

### 3.2 春香（`haruka`）& 优（`yu`）——《桜Trick》（`sakura`）

#### 组级风格与原作锚定（Tier B：核心软萌 2.5 头身 · 芳文社粉彩水彩感）
- **原作设定核对**（参考项目内 `models/pet-references-20261226/s-haruka.jpg`、`s-yu.jpg`、`s-mini2.jpg`、`s-01-05.jpg`、`s-06-02.jpg`、`s-10-03.jpg` 及タチ原作四格/动画）：
  - 本作是芳文社《Manga Time Kirara Miracle!》经典软萌校园恋爱作品，画风特点为**柔和粉彩配色、蓬松空气感发束、闪亮大眼、微红脸颊、极高甜度**；官方 SD/迷你图（`s-mini2.jpg`）走 2.5 头身软糯可爱路线。
  - **风格定位**：彻底淘汰当前的“旧粗糙 WebP + 扁平矢量 `EyeRig` + `gl.ts` 漂白/染红着色器补丁”，**双双升级为高完成度 2.5 头身 `LiveFace` 精绘 WebP**，与 `mahoro2d`/`kimishinu`/`sasakoi` 对齐画质，同时融入芳文社特有的柔和粉色光晕与水彩通透感。
  - **制服严重穿帮纠偏**（对照 `s-01-05.jpg`、`s-06-02.jpg`、`s-mini2.jpg`）：
    - 目前软件里 `haruka-uniform.webp` 是暗蓝灰绿色西装，而 `yu-uniform.webp` 是刺眼的**圣诞亮草绿色**西装——两人明明同校同班（美里西高校），校服颜色却完全不是一套！
    - **统一方案（推荐）**：采用 `s-06-02.jpg` & `s-mini2.jpg` 最具代表性也最可爱的**美里西高校标准制服**——**温暖浅奶油米色针织开衫/毛衣背心**（或统一采用 `s-01-05.jpg` 的**深炭橄榄灰 `#313933` 冬季西装外套**，两人色号 100% 一致！）+ **淡樱花粉细条纹白领衬衫** + **暗酒红色窄领带** + **蓝绿×灰橄榄学院格子百褶裙** + **藏青长袜与棕色乐福鞋**。其中春香可以穿温柔合身的奶油米色开衫/炭灰外套，优穿略显活泼的同校奶油毛衣背心/同色系外套（与动画 `s-06-02.jpg` 一致，同校感极强且超级可爱！）。

---

#### 角色 3：高山春香（`haruka` / `sakura` 左侧 `sheena` 位）

1. **外观与立绘重绘**
   - **目标文件**：重绘 `src/assets/duo/rig/haruka-head.webp`、`src/assets/duo/rig/haruka-uniform.webp`；删除过时的 `haruka-face.webp` 引用与 `EyeRig.tsx:28` `EYES.haruka`；**删除 `gl.ts:75-77` `panel == 8` 发带强行漂白补丁**；更新 `rig.json` 中 `haruka` 为完整 `HeadRig.live`。
   - **核心不像点与重绘要求**：
     - **标志性巨型白色头巾式大蝴蝶结发带**：这是春香第一辨识度！当前图片里原本是粉色发带被着色器硬漂白得边缘发灰、形状干瘪像创可贴；必须按 `s-haruka.jpg` & `s-mini2.jpg` 在**春香左侧头顶（观众视角右侧）直接绘制大而饱满、垂感自然飘逸的纯白宽丝带大蝴蝶结（带柔和淡蓝灰布料褶皱阴影）**，两段长丝带尾巴垂落于耳侧发丝间！
     - **发色与发型**：温柔的**浅玫瑰栗棕色（rose-chestnut brown）披肩及胸长发**，发梢自然过渡出极柔和的**樱花粉梅子色内层挑染/透光感**，蓬松饱满的弧形齐刘海 + 脸颊两侧温柔贴面的公主鬓发。
     - **瞳色与眼型**：柔和暖调的**梅子粉紫红瞳（warm magenta-plum）**，眼角略微软垂，眼神梦幻温柔、眼波含情（像一直看着小优那样），彻底修复白眼珠 bug 与呆滞表情。
2. **表情精修（`src/components/duo/rig/live.ts` `OWN_LOOKS.haruka` + `haruka-head.webp`）**
   - **`smile` / `soft`**：春香招牌的温柔治愈软笑，脸颊自带淡粉红晕，微微垂眉显得体贴又有点爱操心。
   - **`pout`（招牌“SBJK 嫉妒深い女”吃醋鼓腮！）**：当前 `features.ts:86` 的 `pout` 只是普通难过脸。必须画出春香标志性的**委屈鼓腮吃醋表情**（眉毛微微皱起、眼睛直勾勾斜瞪着优的方向、鼓起粉嫩脸颊配委屈嘟嘴 `pout`），极具原作梗与萌感！
   - **`surprise`（惊讶）**：彻底告别“钥匙孔破嘴”，用圆润呆萌的粉嫩“o”嘴 + 瞪大微抖的闪亮大眼。
   - **`shy`（害羞）**：被优夸奖或亲近时整张脸迅速泛红（`blush: 1.5`）、眼神慌乱下移、嘴角羞涩微抿，可爱度拉满。
   - **`cry`（哭泣）**：委屈含泪大眼 + 向下波浪嘴，像怕被优冷落时快哭出来的小可怜模样。
3. **关节与穿模修复**
   - **`blossom` 樱花枝戳脸穿模**：实拍 `09_joints_kitakawa_sakura.png` 显示春香做 `blossom` 时，树枝直接斜插过她的下巴和嘴，且手肘折成尖角。调整 `signature.ts:696-717` `blossom` 的手持坐标与树枝旋转角（让花枝位于外侧脸颊旁约 60px，春香微微偏头凑近闻花香，并用 `cradle` 柔和握持）。
   - **`wave` / `dote` 绿色肩头脱节与“脸颊贴肉球”**：通过 2.4 的肩部包络与 3D IK 解决 `wave` 肩窝撕裂；调整 `dote`（捧脸托腮 `signature.ts:320-338`）的手部坐标与新 `open`/`relaxed` 小手，双手轻柔捧在脸颊两侧而非顶在颧骨上变成两个肉球。
   - **`sit` / `sleep`**：修复腿部折叠三角形，同时保证背部长发在坐姿时顺滑落在身侧。
4. **动作流畅度优化**
   - 平滑 `dote` 与 `blossom` 进出过渡；春香站姿 `manners.ts:116` 的双手交叠身前改为使用 `cradle` 柔和相搭，避免 `k=1` 死折肘。
5. **人设 OOC 纠偏**
   - **嫉妒反应修正**：`manners.ts:119` 当前 `jealous: "fidget"`（扭捏）不够还原春香爱吃醋的著名设定（“SBJK”） → 改为 `jealous: "pout"`！
   - **去掉贵族大小姐屈膝礼**：`manners.ts:119` 当前 `outfit: "curtsy"`、`welcome: "bow"` 过于古板大小姐（春香是软萌粘人系女高中生，不是优雅名门大小姐） → 改为 `outfit: "pose"`（害羞展示新衣服/检查大蝴蝶结）或 `"twirl"`，`welcome: "wave"`。
   - **允许春香主动粘人**：在 `stage.ts:115-133` 的 `SCENES.sakura` 中，增加春香主动蹭向优、整理优的花饰或贴贴拥抱的桥段（原作里春香比谁都更粘优、更想和优做“特别的事”！），并把 `manners.ts` 里的 `haruka` 交互气质调整得更加“温柔体贴 + 超级粘优 + 易吃醋”。
   - `companion.rs:53`：补充春香可爱吃醋粘人属性、优爱吃抹茶甜点与嘴硬害羞的反差，例如 `"两人是从初中起形影不离的同班好友：春香温柔体贴、超级粘优又爱吃小醋；优元气爱撒娇、最爱抹茶甜点，被直球表白反而会脸红嘴硬"`。

---

#### 角色 4：园田优（`yu` / `sakura` 右侧 `mimi` 位）

1. **外观与立绘重绘**
   - **目标文件**：重绘 `src/assets/duo/rig/yu-head.webp`、`src/assets/duo/rig/yu-uniform.webp`；删除过时的 `yu-face.webp` 引用与 `EyeRig.tsx:29` `EYES.yu`；**删除 `gl.ts:71-74` `panel == 7` 霓虹橘红发梢染色补丁**；更新 `rig.json` 中 `yu` 为完整 `HeadRig.live`。
   - **核心不像点与重绘要求**：
     - **标志性双侧蓬松外翘“短双马尾/小束发”+ 两大朵白色六瓣雏菊发饰**：当前 `yu-head.webp` 头顶两个小揪揪又小又塌、贴在天灵盖上，发尾还被着色器涂成荧光橘红，完全不像园田优！严格对照 `s-yu.jpg`、`s-06-02.jpg`、`s-mini2.jpg`：
       - 发色为**清透温暖的蜂蜜金黄色（honey golden blonde）**，只在发梢极自然地揉入一丝暖杏桃光影（绝不是大块霓虹珊瑚红！）。
       - 发型为齐肩微外翘中短发，并在**头顶偏两侧（10 点与 2 点钟方向）扎出饱满、蓬松外扬的两束短双马尾**，每侧发束根部各佩戴一朵**醒目饱满的纯白六瓣雏菊（带暖黄花芯）**！
     - **瞳色与眼型**：清澈闪亮的**翠玉青绿瞳（clear emerald-teal）**，圆润饱满、眼角微微上扬带元气感与亮晶晶高光。
     - **制服重绘**：与春香同校的美里西高校制服（见上方组级制服统一方案），绝不再用刺眼圣诞绿！领带略松一点点显出元气感，身高略低于春香约 3–4%（贴合原作娇小感）。
2. **表情精修（`src/components/duo/rig/live.ts` `OWN_LOOKS.yu` + `yu-head.webp`）**
   - **严重 OOC 必须立刻删除**：当前 `features.ts:95` 将优的 `shy`（害羞）设为了 `eyes: "wink"`！优在原作里是“平时大大咧咧爱撒娇、可一旦被春香直球夸奖或撒娇就会瞬间脸红炸毛手足无措”的类型，害羞时绝不会俏皮 wink！
     - **修复**：`shy` 改为**瞪大微颤的闪亮眼 + 眼神慌张移向一侧 + 整脸通红 + 嘴硬窘迫微张/波浪小嘴**（`lids: "open", lips: "wavy" / "timid", blush: 1.5`）。
   - **`smile` / `beam` / `joy`**：阳光灿烂、虎牙/微张小嘴的活力笑颜（`beam` 用明朗开口笑，`joy` 用弯弯元气眼 + 开心大笑），与春香的柔美微笑形成鲜明互补。
   - **`surprise`（惊讶）**：删除钥匙孔破嘴，换成圆圆的元气惊讶“o”嘴 + 高挑活力眉。
   - **`pout`（嘴硬傲娇鼓嘴）**：拧起眉毛、嘴角鼓起，表现被春香逗弄或甜点被抢时的可爱炸毛。
3. **关节与穿模修复**
   - **`sit` / `sleep` / `read` 腿部重度穿模**：实测 `yu` 是全软件腿部折叠第二严重的（24 个负面积三角形，`-263 px²`），必须经 2.2 彻底消除。
   - **`peace` 僵硬铁管臂与圆球手套**：使用新 `peace` 剪刀手 ✌️，配合 2.4 柔和 3D IK 让举起的手臂带自然微曲弧度，绝不僵直如塑料管。
   - **`doughnut`（新改抹茶甜点）/ `cocoa` 臂段坍缩**：当前实测投影段长压缩到 `53–54px` 且肘角 `178°`，经 2.4 限制最小段长与肘角后自然捧吃。
4. **动作流畅度优化**
   - **修复魔性原地永动机蹦跳**：`manners.ts:127` 当前站姿让优几乎不停地大幅上下弹跳（`y: -26 * up`），显得非常躁动像抽筋；将幅度温柔收敛为轻快俏皮的踮脚晃动（`y: -9 * up`）+ 间歇性小晃头，既元气又耐看。
   - **修复全软件最高速度尖峰**：`yu:startle` 实测速度飙到 **`274 px/frame`**（全软件第一！），`yu:cheer` `143 px/frame`。随 2.5 统一柔和化 `startle`/`cheer` 曲线，并微调 `yu` 的 `tempo` 从 `1.14` 降至 `1.06`，保持灵动但不鬼畜。
5. **人设 OOC 纠偏（核心原作考据：甜甜圈 → 抹茶甜点！）**
   - 项目内官方设定图 `models/pet-references-20261226/s-yu.jpg` 明文写着优的设定：**「抹茶味のスイーツが好き（最喜欢抹茶味的甜点）」**！但目前软件在 `manners.ts:129-130`、`stage.ts:127`、`petPlay.ts:75-78` 全把她写成了“狂吃甜甜圈（`doughnut`）”！
   - **如何修改**：
     1. 在 `src/assets/duo/rig/props.webp`（及 `rig.json` 的 `props` 表）中新增一对精致可爱的**抹茶瑞士卷/抹茶芭菲道具**（如 `matcha` / `matcha_bitten`，或复用 `snack("matcha", "matcha_bitten")` 命名为 `matcha` 动作），并在 `petPlay.ts` 的 `activities` 中添加 `matcha: ["🍵", "吃抹茶甜点"]`。
     2. 修改 `manners.ts:129-130`：`yu.habits` 将 `["doughnut", "cheer"]` 改为 `["matcha", "cheer"]`，`focus` 将 `["doughnut"]` 改为 `["matcha"]`（或 `["stretch"]`）。
     3. 修改 `stage.ts:126-129`：`SCENES.haruka` 第 3 幕改为共享抹茶甜点 `both(s, "dote", "matcha")` → `both(s, "clap", "twirl")`。
     4. 修改 `petPlay.ts:75-78`：`yu.hold` 改为 `["matcha", "抹茶スイーツ、はんぶんこしよっ！", "抹茶甜点，我们一人一半吧！"]`；`menu` 将 `"doughnut"` 替换为 `"matcha"`；`partner` 对应更新 `matcha: "dote"`。

---

### 3.3 鹿乃（`kano`）& まほろ（`mahoro`）+ 单人鹿乃（`mahoro2d`）——歌手・VTuber 鹿乃 / 鹿乃まほろ

#### 组级风格与原作设定梳理（Tier B：核心软萌 2.45 头身 · 水玉子 × へちま 梦幻精绘风）
- **核心设定与形象辨析（极其关键，必须理清三个 2D 形态的关系）**：
  - **`mahoro2d`（单人 2D 鹿乃，对应 `mahoro` 组）**：原型是**粉色双马尾、黑粉金星夜偶像裙的鹿乃形象**（画师水玉子/官方 3D 模型同源），目前是全软件画质与可爱度的**标杆之作**。
  - **`kano`（双人组 `kano` 左侧 `sheena` 位，“鹿乃”）**：原型是歌手鹿乃最经典的**早期栗棕短发 + 标志性红围巾 + 小鹿耳与小鹿角 + 星空蓝白连衣裙**治愈歌姬形象（水玉子画风）。
  - **`mahoro`（双人组 `kano` 右侧 `mimi` 位，“まほろ”）**：原型是 2024 年起活跃的 VTuber **鹿乃まほろ（へちま人设）**——**奶茶浅棕蓬松短发带天蓝色内挑染 + 白色贝雷帽 + 小鹿耳与小鹿角 + 白色小花与银色鹿角发卡 + 草莓挂饰 + 浅蓝白金格纹蝴蝶结偶像服**。
- **当前最大灾难**：
  1. 双人组的 `kano` 与 `mahoro` 目前竟然是用**手写粗黑线扁平 SVG**（`kano-scarf.svg`、`kano-stage.svg`、`mahoro-ribbons.svg`、`mahoro-stage.svg`）硬凑出来的，和单人精绘神仙画质的 `mahoro2d` 放在一起简直像盗版小游戏！**必须彻底废弃这 4 个手写 SVG，为 `kano` 和 `mahoro` 绘制与 `mahoro2d` 同等水准的 2.45 头身精绘 `LiveFace` WebP + 精绘身体 WebP！**
  2. **重大人设矛盾**：双人组右侧的 `mahoro` 明明是短发贝雷帽形象，但在 `scripts.ts:442` 里居然说 `"也看看我的双马尾嘛！"`，且 `companion.rs:61` 写着 `"まほろ是闪闪发亮的双马尾"`——把双人组的短发まほろ和单人组的粉毛双马尾鹿乃写混了！

---

#### 角色 5：鹿乃（`kano` / `kano` 左侧 `sheena` 位）

1. **外观与立绘彻底重构（SVG → 精绘 `LiveFace` WebP）**
   - **目标文件**：
     - 全新绘制高精绘 `src/assets/duo/rig/kano-head.webp`（含完整 `LiveFace` 图块）与 `src/assets/duo/rig/kano-uniform.webp`（含红围巾的精致星空连衣裙与优雅四肢）。
     - **移除 `rigs.ts` 中 `kano-scarf.svg`、`kano-stage.svg` 的 `portraits.kano` / `costumes.kano` 硬覆盖**，移除 `EyeRig.tsx:30` `EYES.kano`；在 `rig.json` 中注册 `kano` 的 `head`（含 `live`）与 `bodies.uniform`。
   - **重绘核心要点（参考水玉子笔下的经典红围巾鹿乃）**：
     - **头型与发色**：彻底告别当前宽大扁平“土豆头”SVG！重绘为圆润小巧的 2.45 头身精致头型，**温柔浅栗可可色（soft chestnut-cocoa）蓬松内扣空气感短发**，柔亮暖棕线稿，额头轻薄微透齐刘海 + 侧边小星星金发夹。
     - **小鹿耳与小鹿角**：绘制质感毛茸茸的浅栗奶油色小鹿耳 + 精致温润的浅奶金色分叉小鹿角（自然藏于头顶发丝间，不突兀生硬）。
     - **瞳色与眼型**：如夜空般通透清澈的**深蓝宝石渐变星光眼**（顶部深靛蓝 → 中部清澈天蓝 → 底部晶莹水蓝反光 + 柔和星星小高光），温柔安静，带治愈歌姬气息。
     - **⭐ 红围巾必须移出头部、画进 `kano-uniform.webp` 的 `torso` 层！**：
       - **为什么**：原 `kano-scarf.svg` 把红围巾焊死在头部前发上，导致换装 `winter` 时脖子上套**两条围巾**、穿 `pajama`/`tea`/`kimono`/`fawn` 时也顶着红围巾，且遮住了大半个下巴！
       - **怎么画**：在 `kano-uniform.webp` 的 `torso` 颈部绘制柔软蓬松、带垂坠褶皱与流苏的温暖正红色/酒红色针织围巾（自然围于锁骨处，不遮挡圆润可爱的下巴），搭配优雅的**深藏青×纯白×金色星纹连衣裙、软萌白色泡泡短袖、修长裸臂、白袜与小皮鞋**。这样切换其他服装时红围巾自动卸下，完美解决双围巾穿模！
2. **表情精修（`src/components/duo/rig/live.ts` `OWN_LOOKS.kano` + `kano-head.webp`）**
   - **区分 `smile` 与 `beam`**：当前 `features.ts:200` `beam` 和 `smile` 几乎一模一样。重绘后：`smile` 为安静治愈的淡然微笑（闭嘴 `smile`），`beam` 为眼睛发亮、开心微微张嘴的明朗微笑（`chirp`/`beam`）。
   - **`sing`（核心歌姬表情）**：闭目陶醉（`sung` 柔和弧形闭眼，不画成僵硬 `nap` 一字横线）+ 柔和圆润的歌唱嘴型（`la`/`ah` 动态切换），展现清澈空灵的歌唱气质。
   - **`surprise`（惊讶）**：删除丑陋钥匙孔破嘴，改用小巧可爱的圆形 `oh` 嘴 + 微微瞪圆的星光眼。
   - **`cry`（哭泣）**：水润委屈含泪眼 + 向下委屈波浪嘴（`wavy`），温柔惹人怜。
3. **关节与穿模修复**
   - **泡泡袖 + 裸臂肘部鼓包与肩部裂口**：重绘 `kano-uniform.webp` 手臂时，确保白色泡泡袖位于肩部上方、以下为比例协调的细腻裸臂；校准 `arm.ts:28` `kano: [..., bare: true]` 半径与偏移，并关闭裸臂肘部黑褶皱线，彻底消除 `10_joints_kano_and_others.png` 中手肘圆球鼓包与肩头缝隙。
   - **`antlers`（比鹿角）动作重设计**：实拍显示当前 `signature.ts:356-365` 的 `antlers` 让双手向外大甩（`a: 120, e: 40`），肘部拧成奇怪锐角且双手飞在耳朵外十万八千里；而鹿乃头上本来就有鹿角！改为**双手优雅轻抬至头顶小鹿角/太阳穴旁，配合新 `open` 张开五指手势微微俏皮晃动**（用 `cradle` 或优雅受限 FK），既萌又绝不穿模！
   - **前发 16 个折叠三角形 & 坐姿腿部 8 个折叠三角形**：经 2.2 & 2.3 彻底清零。
   - **共享换装 `fawn` 双鹿角**：标记 `kano` 的 `headMeta.hasAntlers = true`，穿 `fawn` 时自动隐藏斗篷上的重复假鹿角。
4. **动作流畅度优化**
   - 优化 `curtsy`、`mic`、`antlers` 的起止平滑度，保持 `tempo: 0.92` 如林间小鹿般轻盈柔和的律动。
5. **人设 OOC 纠偏**
   - `kano` 的整体行为（`antlers`、`mic`、`hum`、`curtsy`、`blossom`、`cocoa`）非常贴合“安静治愈的林间小鹿歌姬”，只需微调 `manners.ts:335`：`look` 的表情从突兀的 `surprise` 改为 `ponder` 或 `smile`（东张西望时不会每次都像吓坏了）。

---

#### 角色 6：まほろ（`mahoro` / `kano` 右侧 `mimi` 位）

1. **外观与立绘彻底重构（SVG → 精绘 `LiveFace` WebP）**
   - **目标文件**：
     - 全新绘制高精绘 `src/assets/duo/rig/mahoro-head.webp`（含完整 `LiveFace` 图块）与 `src/assets/duo/rig/mahoro-uniform.webp`。
     - **移除 `rigs.ts` 中 `mahoro-ribbons.svg`、`mahoro-stage.svg` 的 `portraits.mahoro` / `costumes.mahoro` 硬覆盖**，移除 `EyeRig.tsx:31` `EYES.mahoro`；在 `rig.json` 中注册 `mahoro` 的 `head`（含 `live`）与 `bodies.uniform`。
   - **重绘核心要点（参考 2024+ へちま设定的 VTuber 鹿乃まほろ，与 `mahoro2d` 画质齐平）**：
     - **发色与发型**：温柔细腻的**奶茶浅茶棕蓬松外翘短发（奶咖色 Bob）**，发内与右侧/耳后透出招牌的**透明感天蓝色内挑染（sky-blue inner streak）**，彻底去掉旧 SVG 的生硬色块与锯齿描边。
     - **标志性配饰（一个不能少，但精致轻盈化）**：斜戴在头顶的**奶油白色柔软贝雷帽** + 探出的**小鹿耳与纤细小鹿角** + 帽檐旁的**白色小花、银色小鹿发夹与点睛的红色小草莓挂饰**！
     - **瞳色、眼型与眉毛**：清澈梦幻的**浅薰衣草紫过渡冰天蓝渐变虹膜**（含精致十字星光高光），略带小得意与舞台偶像闪亮感的大眼；**修复原 SVG 眉毛几乎被贝雷帽和厚重刘海完全吞没的问题**，确保眉形清晰可读且自然透出于薄刘海下方。
     - **偶像演出服重绘**：还原**天蓝×奶白×浅金细格纹蝴蝶结偶像连衣裙**（精致蕾丝边、胸前立体大蝴蝶结、轻盈荷叶裙摆、细格纹短/中袖、白袜带小装饰与圆头皮鞋），线条与纹理清晰柔美，彻底告别旧 SVG 扭曲糊掉的斜格纹。
2. **表情精修（`src/components/duo/rig/live.ts` `OWN_LOOKS.mahoro` + `mahoro-head.webp`）**
   - **`pout`（鼓嘴生气）**：实拍 `05_priority_kano_expressions.png` 中 `mahoro:pout` 半闭眼+怪嘴看起来像困倦发呆/翻白眼。改为**清亮略微拧眉、脸颊鼓起、委屈又带点小傲娇的嘟嘴**（`lids: "open"` 或微眯，`lips: "pout"`，`blush: 1.2`），可爱感瞬间回归！
   - **`beam`（招牌元气偶像微笑 / Wink）**：作为舞台偶像担当，保留她俏皮可爱的 `wink`（在 `LiveFace` 中通过 `wink` 或元气闪亮眼实现）配明朗甜笑，区别于 `kano` 的安静治愈。
   - **`surprise`（惊讶）**：修复钥匙孔破嘴，改用可爱圆润 `oh` 嘴 + 睁大亮晶晶眼睛。
   - **`sing`（开唱）**：充满舞台感染力的微笑歌唱表情（不是死板睡眼），随节拍张合 `la`/`ah`。
3. **关节与穿模修复**
   - **前发 28 个折叠三角形（`-3769.68 px²`，全软件前发撕裂第二差！）**：随 2.3 重构 `onFront` 与重绘柔和轮廓彻底清零。
   - **格纹袖肘部错位剪切**：重绘 `mahoro-uniform.webp` 手臂为干净柔和的浅天蓝袖身配袖口格纹滚边（避开在肘部拉伸区铺大面积高对比斜格纹），并在 `arm.ts` 精确匹配 `elbow`/`radius`，消除弯肘时的格纹撕裂感。
   - **`HIP` 叉腰站姿穿模**：`manners.ts:344` `[inner(me)]: HIP` 当前在 `mahoro` 身上直接把圆球手套插进裙腰大蝴蝶结里！调整 `HIP` 角度或 `mahoro` 站姿叉腰落点至腰侧蝴蝶结外缘，并换上精致 `relaxed` 手型。
   - **`sit` 腿部 8 个折叠三角形**：经 2.2 彻底清零。
   - **共享换装冲突**：标记 `mahoro` `headMeta: { hasAntlers: true, hasHat: true }`，穿 `fawn`/`tea`/`kimono` 时避免出现“贝雷帽上顶兔耳帽”和“四只鹿角”的滑稽穿模。
4. **动作流畅度优化**
   - 平滑 `twirl`、`dance`、`peace` 切入切出，保持舞台偶像利落又丝滑的律动感。
5. **人设 OOC 与重大台词矛盾纠偏**
   - **🔥 重大台词穿帮修复**：
     - `src/components/duo/scripts.ts:442`：`m("{鹿乃|かの}ちゃんだけ〜？ツインテールも{見|み}て！", "只看鹿乃呀～？也看看我的双马尾嘛！")` —— **短发贝雷帽まほろ根本没有双马尾！** 改为引用她的贝雷帽/蓝挑染/草莓发饰，例如：`m("{鹿乃|かの}ちゃんだけ〜？こっちの{ベレー帽|べれーぼう}も{見|み}てよ！", "只看鹿乃呀～？也看看我的贝雷帽嘛！")`（或 `"也看看我的小鹿发饰嘛！"`）。
     - `src-tauri/core/src/domain/companion.rs:61`：`"まほろ是闪闪发亮的双马尾"` → 改为 `"まほろ戴着白色贝雷帽、闪闪发亮元气满满，一说到唱歌就停不下来"`。
   - **专注模式（Focus）动作 OOC 修复**：
     - `src/components/duo/rig/manners.ts:346`：当前 `focus: [["dance"], ["cupcake"], ["stretch"]]`——用户开启专注工作时，まほろ居然在旁边疯狂蹦迪跳舞（`dance`）！改为 `focus: [["hum"], ["compose"], ["stretch"]]`（安静哼歌、记谱、偶尔伸懒腰，既符合音乐人设又不打扰专注）。
   - **互动菜单微调**：`petPlay.ts:159` `mahoro.menu` 把略无厘头的 `balance`（小飞机）替换为 `peace` 或 `antlers`（`["mic", "groove", "highfive", "selfie", "peace"]`），`idle` 改为 `["hum", "peace"]` 或 `["groove", "twirl"]`。

---

#### 角色 7：单人 2D 鹿乃（`mahoro2d` / `mahoro` 独处组）

> `mahoro2d` 已经拥有全软件最高水准的精绘立绘（粉毛双马尾 + 黑粉金星夜裙 + 独立 6 节物理双马尾），本次重点做**精准手术级修复**，绝不破坏她原有的惊艳画质！

1. **外观与立绘微调**
   - **目标文件**：`src/assets/duo/rig/mahoro2d-head.webp`（仅局部重绘 `wavy` 哭泣嘴图块，保留全部其他精美绘制！）。
2. **表情精修（`src/components/duo/rig/live.ts` + `mahoro2d-head.webp`）**
   - **🔥 严重修复“边哭边笑”**：实拍 `05_priority_kano_expressions.png` 第 3 行 `mahoro2d:cry` 满脸泪水却露着上扬微笑波浪嘴！将 `mahoro2d-head.webp` 中的 `wavy` 图块重绘为**嘴角明显下垂的委屈颤抖哭泣嘴**，同时在 `live.ts` 为 `mahoro2d` 增加专属 `OWN_LOOKS.mahoro2d`（目前完全复用默认 `LIVE_LOOKS`！）：
     - `cry`：委屈内八字眉 + 向下哭泣嘴 + 略低水润视线。
     - `shy`：实拍中 `mahoro2d:shy` 与 `smile` 区分度偏弱，增强颊晕至 `blush: 1.65`、略微移开视线 `look: [-0.82, 0.45]`、配合 `timid` 害羞小嘴。
     - `pout`：增加一点点小得意歌姬的可爱鼓嘴（`blush: 1.25`）。
3. **关节与穿模修复**
   - **`guitar`（弹吉他）前臂与吉他穿插**：优化 `signature.ts:437-458` 吉他握持点与 `arm.ts` `instrument` 极向量，使扫弦右手小臂自然落在吉他琴身前方、左手清晰按在琴颈下方。
   - **`yawn`（打哈欠）前臂缩水**：实测投影段长缩至 `45px` 且肘角 `178°`；通过 2.4 的最小段长保护与柔和抬手，让捂嘴打哈欠手势修长优雅（配合新 `open`/`relaxed` 手型）。
   - **`sit` / `sleep` / `read` 腿部 9 个折叠三角形**：经 2.2 清零。
   - **双马尾落地**：核查 `skin.ts:716-717` 坐姿双马尾落地贴合，避免发梢反折。
4. **动作流畅度优化（重点修复！）**
   - **🔥 修复 `reach` `208 px/frame` 瞬移甩手**：修改 `src/components/duo/rig/singer.ts:264`（详见 2.5），消除 `t = 2.6s` 的 FK→IK 瞬间切换。
   - **🔥 修复 `slap` `216 px/frame` 抽搐**：修改 `src/components/duo/rig/singer.ts:185`（`hit` 从 `0` 平滑起步，不从 `0.4` 阶跃）。
   - **平滑 `cheer`（`113 px/f`）、`groove`（`99 px/f`）、`land`（头部 `77 px/f`）** 的过渡包络。
5. **人设与交互细节**
   - 为 `mahoro2d` 独处模式配齐 `peace`✌️、`fingerheart`🫰、`paws`🐾、`antlers`🦌、`highfive`✋ 对应的专属多手型（2.6），让她的独处丰富动作库（30+ 专属动作）表现力翻倍！

---

## 第四部分：其余六组 12 位角色逐个改造清单（P1/P2）

> 以下 12 位角色中，`kimishinu`、`citrus`、`yagakimi`、`sasakoi` 已有良好的 `LiveFace` 精绘底子，重点在**局部表情纠错（尤其是边哭边笑）、关节/前发/坐姿穿模清零、以及细微人设打磨**；`adashima` 与 `watanare` 则需重点解决**四肢/身体画风统一、虹膜消失 Bug、以及 `THEATRE`/`SCHOOL` 比例下的 IK 严重错位**。

---

### 4.1 席那（`sheena`）& 美美（`mimi`）——《きみが死ぬまで恋をしたい》（`kimishinu`）

- **风格定位**：Tier B 核心软萌 2.6 头身精绘 Q 版（保留现有极佳的柔和童话风制服与水彩质感；两者均为 `LiveFace`）。

#### 角色 8：席那（`sheena`）
1. **外观微调**：现有立绘还原度高（暖棕微卷中短发 + 浅棕眼 + 奶油白蓝滚边学校制服），无需重绘头部；略微修整 `sheena-uniform.webp` 肩部外缘弧度以提升举手衔接。
2. **表情精修（`live.ts` `OWN_LOOKS.sheena`）**：
   - 实拍 `06_other1_kimishinu_citrus_expr.png` 显示 `sheena:shy`（`look: [0.85, 0.6]`）两眼内收过度，轻微显“斗鸡眼”感；改为柔和侧目 `look: [0.68, 0.35]`，并微调 `blush: 1.55` 使脸红更通透不糊眼。
3. **关节与穿模修复**：
   - `front` 前发折叠（实测 14 个负面积三角形，`-3025.33 px²`）→ 经 2.3 清零。
   - `hug` 拥抱动作中肩袖与躯干外侧脱节露缝 → 经 2.4 肩部包络与外臂限制修复。
   - `sit` / `sleep` / `read` 腿部折叠 → 经 2.2 清零。
4. **动作流畅度 & 人设**：性格与动作非常贴合温柔细心的姐姐/室友形象；独处桌宠模式下启用 2.5 的单人守卫避免抱空气。

#### 角色 9：美美（`mimi`）
1. **外观微调**：
   - 原作中《きみが死ぬまで恋をしたい》的美美体型比席那略娇小、性格像天真小动物，头发为**更蓬松略带凌乱翘毛（寝癖感）的淡粉米色短发**。建议在 `skin.ts` 或 `mimi-uniform.webp` 中让美美整体高度比席那略小 ~4–5%，并在 `mimi-head.webp` 头顶微添柔和翘毛细节，增强姐妹身高差萌感。
2. **表情精修（`mimi-head.webp` & `live.ts` `OWN_LOOKS.mimi`）**：
   - **🔥 严重修复“边哭边笑”**：实拍 `06_other1_kimishinu_citrus_expr.png` 显示 `mimi:cry` 流着眼泪却挂着上扬微笑猫嘴！重绘 `mimi-head.webp` 的 `wavy` 图块为委屈下垂波浪嘴，让 `cry` 真正楚楚可怜。
   - 保留她天真烂漫的大眼 `joy`/`beam` 与鼓嘴 `pout`。
3. **关节与穿模修复**：
   - `front` 前发折叠（实测 22 个负面积三角形，`-3120.23 px²`）→ 经 2.3 清零。
   - `sit` / `sleep` / `read` 腿部折叠（实测 16 个负面积三角形，`-197 px²`）→ 经 2.2 清零。
4. **人设 OOC 修复**：
   - `src/features/pet/petPlay.ts:52`：`mimi.hold` 当前是 `["paws", "おにぎり、もうひとついい？", "饭团，还能再来一个吗？"]`——动作做猫爪 `paws` 嘴里却在要饭团，图文不符！改为 `["eat", "おにぎり、もうひとついい？", "饭团，还能再来一个吗？"]`（真正捧起饭团咬一口），`paws` 保留在互动菜单中独立触发。

---

### 4.2 蓝原芽衣（`mei`）& 蓝原柚子（`yuzu`）——《citrus》（`citrus`）

- **风格定位**：Tier B 精绘 2.65 头身（略显修长高挑的女子高中生萌感，保留现有优秀 `LiveFace` 精绘底子）。

#### 角色 10：蓝原芽衣（`mei`）
1. **外观微调**：现有黑长直 + 紫灰瞳 + 深灰针织背心白衬衫制服还原度很高；可微调 `mei-head.webp` 侧长发与锁骨衔接轮廓，以便安全移除 `skin.ts:366-368` 硬编码侧发内压（`nx -= u * .39`）。
2. **表情精修（`live.ts` `OWN_LOOKS.mei`）**：
   - `joy`：当前 `lips: "chirp"` 实拍呈现成一个孤零零的小圆点，像受惊不像开心；改为克制清冷但真心的**浅浅闭嘴微笑**（`lips: "smile", lids: "open" 或柔和微弯, blush: 0.65`），更符合原作高冷学生会长难得一笑的杀伤力。
   - `cry`：核对 `wavy` 不上扬，保持克制隐忍的冷美人落泪感。
3. **关节与穿模修复（重点！）**：
   - **🔥 移除 `Puppet.tsx:167-169` 的 `actor.art === "mei"` 强制手臂浮于头发之上特例**！实拍 `14_extra_joints_hug_sit_cocoa.png` 显示这个硬编码导致芽衣的手臂在诸多动作中诡异地漂浮压在黑长发表面。
   - **`fold` 抱臂缠结与裸肘夹瘪**：调整 `signature.ts:56-75` `fold` 与 `manners.ts:95` `mei.stance` 的 `inner(me)` 位置（当前 `x: -84, y: 852` 过于贴胸揉成团），改用 3D `cradle` + 裸臂平滑接缝（`arm.ts:25` `mei` 增大有效 `radius` 并关闭黑色肘褶线）。
   - **`cocoa` 前臂严重坍缩**：实测 `mei:cocoa` 投影段长仅 **`32px`**（全软件第二惨），经 2.4 最小段长下限保护修复。
   - **`sit` / `sleep` 腿部折叠**与 **`front` 前发折叠**：经 2.2 / 2.3 清零。
4. **动作流畅度 & 人设 OOC 纠偏**：
   - `manners.ts:99`：当前 `allDone: "clap", song: "hum"` 对高冷克制的学生会长来说有点过于欢脱摇摆 → 改为 `allDone: "nod"`（赞许点头配难得的微笑 `faces: { nod: "smile" }`），`song: "tuck"`（安静撩发倾听，不大幅左右晃身体）。
   - 保留她暗藏小熊（`bear`）的反差萌！

#### 角色 11：蓝原柚子（`yuzu`）
1. **外观微调**：现有亮金微卷长发 + 翠绿大眼 + 辣妹系开衫制服还原度佳；可在 `yuzu-head.webp` 耳垂/发侧微增极小巧的**辣妹耳钉与时尚小发夹**细节，更贴合原作“爱打扮的伪辣妹”形象。
2. **表情精修（`live.ts` `OWN_LOOKS.yuzu`）**：
   - 实拍 `06_other1_kimishinu_citrus_expr.png` 中 `yuzu:shy` 使用 `lips: "timid"` 显得过于惊恐哭相；改为带着娇羞微微笑意或咬唇泛红的表情（`lips: "smile"` 或柔和 `wavy`, `blush: 1.55`, `look: [-0.65, 0.35]`），展现纯情辣妹被撩到瞬间破功的萌态。
3. **关节与穿模修复（重点！）**：
   - **🔥 全软件最严重腿部折叠**：实测 `yuzu` 在 `sit`/`sleep`/`read` 中出现 **26 个负面积三角形（`-284 px²`，全软件最差！）**，必须经 2.2 彻底清零。
   - **`selfie` 自拍与 `peace` 裸肘撕裂**：实拍 `11_joints_more_and_shared_outfits.png` 显示柚子举手机自拍时裸臂手肘被扭成畸形锯齿；经 2.4 裸臂接缝优化与 `<=145°` 肘角限制修复，并配上新 `peace` 剪刀手 ✌️ 与 `grip` 握手机手势。
   - **`cocoa` 前臂坍缩**（实测 `46px`）：经 2.4 修复。
4. **动作流畅度优化**：
   - `yuzu:startle` 速度尖峰实测高达 **`212 px/frame`**（全软件第二高），随 2.5 平滑化降至 `< 55 px/frame`。

---

### 4.3 小糸侑（`koito`）& 七海灯子（`touko`）——《やがて君になる》（`yagakimi`）

- **风格定位**：Tier B 精绘 2.6 头身（淡雅清透的校园水彩精绘感；保留现有高水准 `LiveFace`）。

#### 角色 12：小糸侑（`koito`）
1. **外观微调**：珊瑚橙双侧低马尾/小辫 + 琥珀红棕大眼 + 深蓝背带裙（pinafore）白衬衫还原度极高！微调 `koito-uniform.webp` 背带肩部边线，减轻对 `gl.ts:47-61` `panel 3/4` 强裁剪的依赖，消除举手时肩头被切瘪的痕迹。
2. **表情精修（`live.ts` `OWN_LOOKS.koito`）**：
   - 保留侑标志性的**死鱼眼无奈 `pout`** 与独有的看书扫视眼动（`live.ts:192` `reading`），这是极具爱意的好细节！
   - 核查 `cry` 嘴型确保不微笑。
3. **关节与穿模修复**：
   - `front` 前发折叠（实测 11 个负面积三角形）与 `sit` / `sleep` / `read` 腿部折叠 → 经 2.2 / 2.3 清零。
   - 背带裙肩窝在 `stretch`/`clap` 时捏扁 → 经 2.4 肩部平滑衔接修复。
4. **人设 OOC 微调**：
   - `manners.ts:147`：`faces` 中 `stretch: "sing"`（伸懒腰张大唱歌嘴）略显违和，对冷静淡定的侑改为 `stretch: "calm"` 或 `"soft"`。

#### 角色 13：七海灯子（`touko`）
1. **外观微调**：乌黑长直柔发 + 优雅酒红/深灰紫瞳 + 完美学生会制服还原度极佳，无需重绘主外观。
2. **表情精修（`touko-head.webp` & `live.ts` `OWN_LOOKS.touko`）**：
   - **🔥 严重修复“边哭边笑”**：实拍 `07_other2_yagakimi_adashima_expr.png` 显示 `touko:cry` 泪流满面却咧着上扬波浪微笑嘴！重绘 `touko-head.webp` 的 `wavy` 图块为向下委屈哭泣嘴。
   - **`pout` 眉向修正**：`live.ts:103` 当前 `touko.pout` 设了 `tilt: 13`（正值为内八字发愁眉），导致实拍中“吃醋/撒娇生气”看起来像快哭了的担忧脸；改为微蹙带撒娇赌气感的 `tilt: -6, y: -3, blush: 1.25`。
3. **关节与穿模修复（重点！）**：
   - **🔥 全软件最极端小臂坍缩**：实测 `touko:cocoa` 最小投影臂长仅 **`22px`**（全软件最惨！小臂完全消失），必须经 2.4 最小段长 `>= 0.42 * b` 保护彻底修复。
   - **`act` 话剧排练“水平面条怪臂”**：实拍 `11_joints_more_and_shared_outfits.png` 显示 `signature.ts:643-664` `act` 中外侧手臂 `at(330, 520)` 拉得极远又僵硬如一根笔直水平面条，肘角完全锁死！将手部轨迹收至优雅舒展的舞台戏剧弧线（`x: 235..265, y: 580..620` 改用 `cradle` + 新 `open` 优雅张开手型）。
   - **`tease` 凑近逗弄肩臂打结**：`signature.ts:399-416` `tease` 中 `[inner(me)]: at(10, 880)` 背手扭曲肩部，改为自然柔和的 `cradle` / FK 微背手。
   - **`sit` 腿部折叠 & `front` 前发折叠**：经 2.2 / 2.3 清零。
4. **人设 OOC 微调**：
   - 独处模式下（`me.to === 0`），`touko` 的 `sleepy: [["nestle"], ["yawn"]]` 与 `goodnight: "nestle"` 不得对着空气靠肩（由 2.5 单人守卫自动降级为 `yawn` / `shy`）。

---

### 4.4 岛村抱月（`shimamura`）& 安达樱（`adachi`）——《安達としまむら》（`adashima`）

#### 组级风格与比例锚定（Tier A：官方超萌 1.85 头身 · 动画迷你剧场 Q 版）
- **原作锚点**：项目内已有极其可爱的官方迷你剧场参考图 `models/pet-references-20261226/a-mini0.webp`（大圆头 + 豆豆圆润手脚 + 淡雅软萌色块 + 极简治愈线条）！
- **当前核心病灶**：
  1. **头部与身体严重割裂**：`shimamura-theatre.svg`、`adachi-theatre.svg` 是纯净柔美的官方迷你剧场 Q 版头，但身体却沿用了旧精绘 WebP（`*-uniform.webp`）并靠 `THEATRE = { head: 1.31, height: 0.60, width: 0.76, chin: 594 }` 硬压扁！导致两人**躯干模糊、手臂细如牙签、头身画风完全脱节**。
  2. **致命 Bug — 虹膜消失**：`12_adashima_faces_uncropped.png` 实拍显示 **岛村全部 6 种表情的虹膜完全消失（全白鬼眼）**，由 2.1 `<clipPath><use>` Bug 直接引发！
  3. **致命 Bug — `THEATRE` 手部坐标错位戳眼**：实拍 `10_joints_kano_and_others.png` 显示安达捂脸（`hide`）时双手直接插进两颗眼珠里，`14` 中 `shy` 双手在脸下折断！
- **组级统一改造**：
  - 为 `shimamura` 和 `adachi` **重绘与 `*-theatre.svg` 100% 同画风的 Q 版迷你剧场身体**（圆润软萌短手短腿、柔和彩色描边、协调的略胖软萌小臂与小脚，告别被压扁的模糊牙签四肢），并配置匹配的 `THEATRE` 尺寸手型。
  - 修复 2.1（虹膜恢复）、2.4（`THEATRE` 头部相对坐标自动映射，彻底解决 `hide`/`shy`/`look`/`cocoa` 错位）。

#### 角色 14：岛村抱月（`shimamura`）
1. **外观与立绘改造**：
   - 保留 `shimamura-theatre.svg` 还原度极高的浅栗茶色柔顺中长发与温柔懒散神态；**全新绘制同画风迷你剧场制服身体**（深青绿/藏青水手西装外套 + 白领 + 粉色/暗红领结 + 格纹裙 + 软萌小短腿），色彩与线条与头部无缝衔接。
2. **表情精修（`EyeRig.tsx` & `features.ts:100-115`）**：
   - 修复 2.1 `<clipPath><use>` 后，验证岛村全部 13 种表情的淡粉紫虹膜（`#806486` → `#ffcde4`）与半睁慵懒神态清晰稳定渲染。
   - 区分 `smile` 与 `beam`（当前两项几乎完全雷同）：让 `beam` 略微张开一点温柔小嘴或眉眼更舒展。
3. **关节与穿模修复**：
   - `front` 前发折叠（实测 11 个负面积三角形，`-2757.14 px²`）→ 经 2.3 清零。
   - `boomerang`（扔回旋镖）手臂当前僵直且肩部被压扁 → 配合新 Q 版圆润手臂与柔和弯肘弧度，扔出与接住更轻快可爱。
   - `sit` / `sleep` 腿部折叠 → 经 2.2 清零。
4. **动作流畅度 & 人设**：`tempo: 0.76` 的慵懒节奏与 `doze`、`yawn`、`boomerang` 非常还原原作，只需同步平滑 `startle` 尖峰。

#### 角色 15：安达樱（`adachi`）
1. **外观与立绘改造（重要细节纠偏！）**：
   - 保留 `adachi-theatre.svg` 还原度很高的蓝黑斜分中长发；**全新绘制同画风迷你剧场制服身体**，且**务必将安达当前错误的鲜红色领结改为与官方迷你剧场 `a-mini0.webp` 一致的柔和樱花粉/浅粉红蝴蝶结**！
2. **表情精修（`EyeRig.tsx` & `features.ts:117-130`）**：
   - 修复 2.1 `<clipPath><use>`，确保清澈海蓝瞳稳定渲染。
   - `features.ts:126` `adachi.shy` 当前 `look: [1, 0.6]` 瞳孔几乎贴死到眼眶边缘显诡异，柔和收至 `look: [0.76, 0.42]`，保留“根本不敢直视岛村、整脸爆红”的经典萌点但自然美观。
3. **关节与穿模修复（高危！）**：
   - **🔥 修复 `hide` 捂脸戳眼球 & `shy` 折断臂**：通过 2.4 的 `THEATRE` 头部相对坐标缩放，让 `hide` 双手精准轻捂在下半脸/眼下位置，偷看（`peep`）时刚好从指缝露出清澈蓝眼；`shy` 轻捧软萌圆脸颊。
   - `front` 前发折叠（实测 11 个负面积三角形，`-3354.2 px²`）→ 经 2.3 清零。
   - `sit` / `sleep` 腿部折叠 → 经 2.2 清零。
4. **动作流畅度优化**：
   - 实测 `adachi:panic` 速度高达 **`175 px/frame`**、`adachi:startle` **`159 px/frame`**，在 1.85 头身小身体上显得极度鬼畜！结合 2.5 与 `THEATRE` 专属缩放系数，将两者平稳降至 `< 50 px/frame`，展现紧张僵硬又可爱的“小狗式慌张”。
   - 保留她经典的“同手同脚走路”（`manners.ts:189` `swing: -30`）神细节！

---

### 4.5 王塚真唯（`mai`）& 甘织玲奈子（`renako`）——《わたしが恋人になれるわけないじゃん、ムリムリ!》（`watanare`）

#### 组级风格与比例锚定（Tier A：官方超萌 2.15 头身 · 动画官方 Q 版）
- **原作锚点**：项目内官方 Q 版参考图 `models/pet-references-20261226/w-chibi.png`（极高辨识度的金发侧辫真唯 & 粉发双发夹玲奈子，2.15 头身圆润可爱画风）。
- **当前核心病灶**：
  1. 头部（`mai-gold.svg`/`renako-bob.svg`）与躯干（`watanare-uniforms.svg`）已经是清晰的官方 Q 版风，但**四肢居然仍复用模糊旧 WebP（`mai-uniform.webp`/`renako-uniform.webp`）**，导致躯干清晰锐利、手臂和腿却模糊发灰，甚至还靠 `gl.ts:62-69` `panel 6` 强行把玲奈子旧腿图上的红条纹涂成肉色！
  2. **`mai` 与 `renako` 的 `front` 前发折叠是全软件最惨重灾区**（`mai` `-4333.7 px²` 23 三角、`renako` `-2835.31 px²` 22 三角）！
  3. `SCHOOL = { head: 1.18, height: 0.80, width: 0.95, chin: 596 }` 未参与 `at(x,y)` 头部手位映射，导致捂脸/比耶/摆手偏移。
- **组级统一改造**：
  - 将 `mai` 和 `renako` 的 `armL`/`armR`/`legL`/`legR` **全部重绘并合并到与 `watanare-uniforms.svg`（或高清同源 WebP）100% 一致的清晰画风中**，彻底删除 `gl.ts:62-69` `panel 6` 膝盖涂抹补丁！
  - 修复 2.1（`<clipPath><use>` 防止虹膜消失）、2.3（彻底消灭前发 `-4333 px²` 撕裂）、2.4（`SCHOOL` 比例手位自适应映射）。

#### 角色 16：王塚真唯（`mai`）
1. **外观与立绘改造**：
   - 保留 `mai-gold.svg` 高度还原官方 Q 版 `w-chibi.png` 的耀眼金长发、左侧麻花辫与深蓝宝渐变眼；补齐同画风清晰锐利的制服双臂与双腿，移除旧模糊 WebP 四肢。
2. **表情精修（`features.ts:164-175` & `EyeRig.tsx`）**：
   - **修复 `smile` 与 `beam` 完全一致**：实拍 `13_watanare_faces_uncropped.png` 显示 `mai:smile` 与 `mai:beam` 几乎无任何差别！将 `smile` 改为优雅从容的自信闭嘴微笑（`mouth: "smile", blush: 0.45`），`beam` 保留闪耀王子系开口笑（`mouth: "mouth", blush: 0.8`），层次立刻分明。
   - **柔化 `cry` 面部噪线**：实拍 `13` 中 `mai:cry` 鼻梁和脸颊斜线条过密显脏，适当减弱腮红斜杠透明度并在哭泣嘴型上做圆润收口。
3. **关节与穿模修复**：
   - **🔥 全软件最严重前发撕裂**：实测 `mai` `front` 网格出现 **23 个负面积三角形（`-4333.7 px²`，全软件最差！）**，经 2.3 彻底清零；同时核查 `skin.ts:346-352` 坐姿长发收束逻辑，确保坐下时金长发柔顺垂在腿侧而不穿地或褶皱撕裂。
   - `sit` / `sleep` 腿部折叠 → 经 2.2 清零。
   - `offer`（单膝献玫瑰）配合新 `grip` 握花手与 `signature.ts:19-20` `far` 脚位 Bug 修复，展现完美“王子殿下”身姿。
4. **人设与动作**：极其还原自信闪耀的完美学霸模特形象，保持 `clings: true` 主动贴向玲奈子的设定。

#### 角色 17：甘织玲奈子（`renako`）
1. **外观与立绘改造**：
   - 保留 `renako-bob.svg` 精准还原 `w-chibi.png` 的樱花粉内扣短发、精致双发夹与紫罗兰大眼；重绘清晰同画风制服双臂与双腿，**彻底删除 `gl.ts:62-69` `panel 6` 膝盖遮瑕补丁**！
2. **表情精修（`features.ts:177-192` & `EyeRig.tsx`）**：
   - **拉开 `smile` 与 `beam` 的层次**：当前 `smile` 和 `beam` 都用大张开口 `mouth`；将 `smile` 改为稍微拘谨努力营业的闭嘴微笑（`mouth: "smile", blush: 0.65`），而 `beam` 保留超努力装现充的元气开口大笑（`mouth: "mouth", blush: 0.98`），完美契合“强装现充的阴角”人设！
   - 保留她神韵十足的 `surprise` 惊恐漩涡眼（`EyeRig.tsx:443-446`）与 `cry` 崩溃大哭！
3. **关节与穿模修复**：
   - `front` 前发折叠（实测 22 个负面积三角形，`-2835.31 px²`）→ 经 2.3 清零。
   - `sit` / `sleep` 腿部折叠（实测 14 个负面积三角形）→ 经 2.2 清零。
   - **`nope`（ムリムリ连摆手）180° 肘折叠**：`signature.ts:197-215` `nope` 使用 `at(92 + 50 * w, 706)`，双手急剧左右挥摆导致肘部锁死 `180°` 穿模；改用 3D `cradle` + 新 `open` 拒绝摆手，动作自然又爆笑。
4. **动作流畅度优化**：
   - 实测 `renako:panic` 速度高达 **`151 px/frame`**，随 2.5 平滑化降至 `< 55 px/frame`。
5. **人设 OOC 纠偏**：
   - `src/features/pet/petPlay.ts:119-123`：当前给社恐阴角玲奈子的待机和菜单放了 `"balance"`（开朗张开双臂玩单脚平衡小飞机！）——这严重违背玲奈子只想缩在角落打游戏、一被注视就“ムリムリ”的社恐人设！
   - **修改**：
     - `idle`: `["game", "panic"]` 或 `["sigh", "panic"]`（替换 `"balance"`）。
     - `menu`: `["game", "nope", "peace", "shy", "highfive"]`（将 `"balance"` 替换为招牌的 `"nope"` —— 顺带在 `activities` 中补充 `nope: ["🙅", "不行不行！"]`）。

---

### 4.6 朝凪依（`yori`）& 木野阳鞠（`himari`）——《ささやくように恋を唄う》（`sasakoi`）

- **风格定位**：Tier B 精绘 2.6 头身（清透温暖的轻音社青春精绘风；保留现有高水准 `LiveFace`）。

#### 角色 18：朝凪依（`yori`）
1. **外观微调**：
   - 现有酷帅黑发 + 清澈深瞳 + 白衬衫卷袖配酒红领结还原度很高；可微润 `yori-head.webp` 后发发梢层次感（原作竹嶋えく笔下依学姐的长黑发带有一点优雅柔和的微卷层次，而非过直板结）。
2. **表情精修（`live.ts` `OWN_LOOKS.yori`）**：
   - 现有冷酷与遇阳鞠秒变纯情大脸红（`shy` `blush: 2`）的反差非常到位！核对 `cry` 确保嘴型下垂不微笑。
3. **关节与穿模修复（重点！）**：
   - **🔥 卷袖肘部接缝涂抹错位**：实拍 `11_joints_more_and_shared_outfits.png`（`yori:guitar`）与 `14`（`yori:wave`）清晰可见：**依学姐的卷袖在手肘处出现明显的白袖口与裸皮肤糊边折痕、以及举手时裸肘夹瘪**！
   - **根因**：`arm.ts:25` `yori: [1, 29, 1, true, 90]` 使用了全软件唯一的 `cut = 90` 参数，而 `gl.ts` `panel 1/5` 用同一固定采样点跨白袖与肤色混合，导致材质串色！
   - **修复**：按 2.4 改造 `gl.ts` 上下臂独立采样 + 裸小臂关闭深色衣服折痕，同时适度增大 `yori` 的肘部 `radius`（`29 → 36`）与平滑过渡，使弹吉他（`guitar`）和挥手（`wave`）时的卷袖与小臂干净利落。
   - **`cocoa` 前臂坍缩**（实测 `41px`）：经 2.4 最小段长下限修复。
   - **`sit` 腿部折叠 & `front` 前发折叠**：经 2.2 / 2.3 清零。
4. **人设与动作**：`guitar`、`POCKET` 插兜踩拍站姿、`scratch` 害羞挠颈都非常传神，保持即可。

#### 角色 19：木野阳鞠（`himari`）
1. **外观微调**：现有暖橘棕短发 + 浅红棕大眼 + 温暖元气制服非常可爱且还原，无需大改外观。
2. **表情精修（`himari-head.webp` & `live.ts` `OWN_LOOKS.himari`）**：
   - **🔥 严重修复“边哭边笑”**：实拍 `08_other3_watanare_sasakoi_expr.png` 显示 `himari:cry` 满脸眼泪却挂着上扬微笑波浪嘴！必须重绘 `himari-head.webp` 中的 `wavy` 图块为向下委屈哭泣嘴！
3. **关节与穿模修复**：
   - **`cocoa` / `cupcake` 极端透视坍缩与 179° 折叠**：实测 `himari:cocoa` 投影段长仅 `44px`、`cupcake` `45px`，双肘逼近 `179°`；经 2.4 最小段长与最大屈曲角限制修复，使捧纸杯蛋糕与喝热可可的手势圆润可爱。
   - **`sit` / `sleep` 腿部折叠 & `front` 前发折叠**：经 2.2 / 2.3 清零。
4. **人设 OOC 微调**：
   - `src/features/pet/petPlay.ts:135-138`：将泛用的 `"balance"`（小飞机）从阳鞠的 `idle` 和 `menu` 中替换为更贴合“依学姐头号迷妹 + 料理社小厨娘”的动作（`idle: ["dote", "clap"]`，`menu: ["cupcake", "highfive", "twirl", "clap", "hum"]`）。

---

## 第五部分：执行顺序、自动化回归门禁与视觉验收清单

### 5.1 推荐分阶段执行顺序

1. **Phase 0（系统底层地基，必须最先合并并通过单测）**：
   - 完成 2.1（`EyeRig` 虹膜消失 + 钥匙孔嘴）、2.2（坐姿腿部防折叠）、2.3（前发防折叠）、2.4（统一 3D 臂 IK + 肘角/段长保护 + `THEATRE`/`SCHOOL` 头部坐标映射 + 裸臂/卷袖接缝）、2.5（`signature.ts` `far` Bug + `reach`/`slap`/`startle`/`panic` 速度平滑 + 单人守卫）、2.6（8 种动作感知手型 + 全 19 角色肤色 + 移除 `mei` 特例）、2.7（共享换装防双围巾/双鹿角兼容机制）。
2. **Phase 1（三大重点关照组深度重塑）**：
   - 按 3.1 重塑 `airi` & `hinako`（升级 `LiveFace` + 原作卡其水手服 + 清除 `panel 10/11` & `skin.ts` 扭曲 + 修正 OOC）。
   - 按 3.2 重塑 `haruka` & `yu`（升级 `LiveFace` + 巨型白蝴蝶结 & 双雏菊双束发 + 统一校服 + 抹茶甜点 + 清除 `panel 7/8` + 修正 OOC）。
   - 按 3.3 重塑 `kano` & `mahoro`（废弃 4 个手写 SVG，升级精绘 `LiveFace` + 红围巾下移至制服躯干 + 修复双马尾台词矛盾 & Focus 蹦迪）+ 精修 `mahoro2d`（修复哭泣嘴、`reach`/`slap` 瞬移、`guitar`/`yawn` 关节）。
3. **Phase 2（其余六组 12 位角色精修）**：
   - 按 4.4 / 4.5 统一 `adashima`、`watanare` 同画风四肢并清除 `panel 6` 补丁与安达粉色领结纠偏。
   - 按 4.1 / 4.2 / 4.3 / 4.6 修复 `mimi`/`touko`/`himari` 哭泣嘴、`yori` 卷袖接缝、`mei`/`yuzu`/`koito`/`touko` 关节与表情细节、以及各角色 OOC 小项。
4. **Phase 3（全面自动化门禁 + 实机视觉逐格验收）**：
   - 执行下方全部门禁，确保零回归、零残余补丁。

### 5.2 自动化代码与数学门禁（必须全部通过）

在 `src/components/duo/rig/rig.test.ts`、`src/components/duo/EyeRig.test.ts`、`src/components/duo/rig/manners.test.ts` 中补充并运行 `npm test`（或项目对应 Vitest 命令）及 `npm run build` / `cargo check`（如有修改 `companion.rs`）：

1. **网格零自交折叠门禁（全 19 角色全动作扫描）**：
   - 对全部 19 个 `art`，在 `stand`、`walk`、`skip`、`sit`、`sleep`、`read`、`hug`、`cheer`、`curious`、`wave`、`shy`、`hide`、`fold`、`cocoa`、`tease`、`act`、`blossom`、`antlers`、`guitar`、`reach` 等动作的关键帧采样：
     - `legL`、`legR`、`front`、`armL`、`armR` 的所有渲染三角形面积必须严格满足 **`minArea > 0`**（允许误差 0 个负面积三角形）。
2. **关节几何合理性门禁**：
   - 全部 19 角色在全部动作中：
     - 肘关节最大有效折角 **`maxElbowFlex <= 150°`**（杜绝 `177°–180°` 发夹弯）。
     - 投影上臂与前臂长度 **`minSeg >= 0.42 * restLength`**（杜绝 `22px–45px` 小臂消失）。
     - `THEATRE`（`adachi`/`shimamura`）与 `SCHOOL`（`mai`/`renako`）在 `hide`/`shy`/`dote` 动作中，手掌中心不得落入双眼瞳孔矩形区域内。
3. **动作流畅度门禁**：
   - 以 `dt = 1/60s` 逐帧模拟全部动作（含站立→动作→站立切换），左右手腕与头部中心单帧位移速度上限 **`maxVelocity < 55 px/frame`**（彻底消除 `reach` 208、`startle` 274、`slap` 216、`panic` 175 等暴力跳帧）。
4. **渲染与状态回归门禁**：
   - `EyeRig.test.ts`：验证 `<clipPath>` 内不含 `<use>` 元素，动态切换表情与眨眼后 `<clipPath> > path[data-part="clip"]` 的 `d` 属性与 `path[data-part="white"]` 完全一致且非空。
   - `gl.ts` 代码审计断言：不再存在 `panel == 6/7/8/10/11` 临时染色/遮瑕分支与 `irisTone` 偏色硬编码；`skin.ts` 不再存在针对 `airi`/`hinako`/`mei` 的硬编码脸/发扭曲；`Puppet.tsx` 不再存在 `actor.art === "mei"` 强制层级特例。
   - 独处模式测试：当 `to = 0` 时调用全部习惯与 cue 动作，无越界/空气拥抱行为。

### 5.3 无头浏览器实拍视觉验收清单（逐项肉眼核查）

改动完成后，使用 Playwright 在本地 Vite 服务中离线渲染以下 6 类验收拼图并逐一打开图片核查：

1. **全员 19 人全身立绘同框对照图**：确认三组风格层级内部完全协调、全员偏可爱风统一，无“SVG 头配模糊 WebP 肢体”或“精绘头配扁平 SVG 眼”，重点核对 `airi`/`hinako`/`haruka`/`yu`/`kano`/`mahoro` 脱胎换骨且高度神似原作。
2. **全员 19 人全表情矩阵图**（`smile`、`beam`、`joy`、`shy`、`pout`、`cry`、`surprise`、`soft`、`sing`）：
   - 零白眼珠（尤其检查 `shimamura`、`adachi`、`haruka`、`yu`）。
   - 零“边哭边笑”（重点检查 `mahoro2d`、`mimi`、`touko`、`himari` 及新升级的 6 人）。
   - 零“钥匙孔破嘴”（检查所有 `surprise`）。
   - 零人设 OOC 表情（`hinako:beam` 与 `yu:shy` 不再 wink；`airi:shy` 不再像醉笑；`mahoro:pout` 不再像翻白眼；`mai:smile` 与 `beam`、`kano:smile` 与 `beam` 有明确区分）。
3. **高危关节动作带 `debugPivots` 骨骼核查图**：
   - 检查 `sit`/`sleep`/`read`（全员膝盖平滑无黑洞/折角）、`hug`/`fold`/`cocoa`/`yawn`/`blossom`/`antlers`/`guitar`/`act`/`hide`/`shy`/`peace`/`hush`/`selfie`/`wave`。
   - 确认新多手型（✌️剪刀手、🤫食指、🫰比心、🐾猫爪、✊握拳、✋张开手、握持手）正确显示且肤色与手腕一致。
4. **共享换装防穿模图**：
   - `kano` 穿 `winter`/`fawn`/`tea`/`kimono`/`pajama`：无双围巾、无双鹿角！
   - `mahoro` 穿 `fawn`/`tea`/`kimono`：无帽上叠帽、无四鹿角！
   - `haruka`、`yu`、`airi` 穿 `fawn`/`tea`/`kimono`：发饰与头饰/斗篷优雅兼容无穿插。
5. **重点三组双人互动剧场连拍**：
   - `kitakawa`（秘密笔记/整理丝带/温柔靠肩，无吃甜甜圈）、`sakura`（共享抹茶甜点/樱花贴贴/春香吃醋鼓腮）、`kano`（双人合唱/小鹿姿势/台词零“双马尾”穿帮）。
6. **帧间流畅度抽检**：重点录屏/连帧检查 `mahoro2d:reach`、`mahoro2d:slap`、`yu:startle`、`adachi:panic`、`renako:panic`、`haruka:dote`，确认丝滑连贯无瞬移。
