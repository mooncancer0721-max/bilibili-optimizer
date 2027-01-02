<div align="center">

<img src="icons/icon128.png" alt="B站优化助手" width="112" height="112" />

# B站优化助手（Bilibili Optimizer）

**本地优先 · 零上传 · 推荐流净化 · 本地兴趣聚类 · 失效视频补档 · 免 Key 双语字幕翻译**

[![Release v4.0.1](https://img.shields.io/badge/Release-v4.0.1-1A73E8.svg?logo=github)](https://github.com/mooncancer0721-max/bilibili-optimizer/releases/tag/v4.0.1)
[![License: MITNC-1.1](https://img.shields.io/badge/License-MITNC--1.1-EA4335.svg)](LICENSE)
![Chrome MV3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4.svg?logo=googlechrome&logoColor=white)
![Tech: Local ML + Google Translate](https://img.shields.io/badge/Stack-Local%20ML%20%7C%20M3%20UI-FBBC05.svg)
![Tests: 240 Passed](https://img.shields.io/badge/Tests-240%20Passed-34A853.svg)

[快速安装](#安装方法) · [语言切换](#language--语言--言語) · [架构流程](#架构与工作流程) · [图标与界面](#google-material-design-3-界面与图标) · [核心功能](#核心功能详解) · [仓库结构](#仓库结构) · [开发与测试](#运行测试与本地打包) · [常见问题](#常见问题faq) · [许可协议](#许可协议mitnc-11)

</div>

---

## 简介

**B站优化助手** 是一款面向桌面端 Chrome 的 **Manifest V3** 增强扩展（作者：**斧乃木余接**）。它把黑名单同步、标签与「不感兴趣」权重学习、失效视频还原与同名补档、本地机器学习兴趣聚类、评论区广告折叠、免 Key 谷歌双通道翻译（含二次元/日语热歌/粤语/闽南语语料增强）与双语字幕整合在一个 **Google Material Design 3 浅色毛玻璃**界面中，核心计算与用户画像全部保存在浏览器本地。

## Language / 语言 / 言語

扩展界面支持 **简体中文（`zh-CN`）**、**繁體中文（`zh-TW`）**、**English（`en`）** 与 **日本語（`ja`）** 实时切换：

- **默认模式**：`跟随浏览器 / Follow browser / ブラウザに従う`（`auto`，自动检测浏览器界面语言，未识别时默认 `en`，无浏览器语言环境时回退 `zh-CN`）。
- **切换入口**：工具栏弹窗快捷开关区下拉框、设置页顶栏语言下拉框、B站页面悬浮面板内的 `中 / EN / 日` 分段胶囊。
- **跨页同步**：偏好保存在 `chrome.storage.local` 的 `uiLang` 键中，修改后所有已打开的界面与标签页立即同步更新，无需刷新。
- **扩展元数据**：通过 `_locales/{zh_CN,en,ja}/messages.json` 与 `manifest.json` 的 `default_locale: "zh_CN"` 自动跟随浏览器语言显示扩展名称与简介。

### 为什么选择它？

| 对比维度 | 原生 B 站体验 / 零散脚本 | 本插件（Bilibili Optimizer） |
| --- | --- | --- |
| **隐私与数据去向** | 推荐流与兴趣画像完全云端黑盒 | **核心语料、聚类模型与黑名单 100% 留在本机** `chrome.storage.local` |
| **不感兴趣控制** | 点错难撤销，被动看几秒易误锁权重 | **最近 20 次操作按权重撤销** + **删词墓碑** + **喜欢/不喜欢权重决胜** |
| **兴趣画像透明度** | 不可见、不可修改 | **TF-IDF + 球面 k-means + 逻辑回归**，簇词条可内联删改加，改完即刻推送 |
| **失效视频处理** | 仅显示「已失效视频」占位符 | 自动还原标题/封面，并按 **标题相似度 + 时长差 ≤5s** 双门槛寻找同名补档 |
| **外语与方言翻译** | 无内置多语种增强与方言兜底 | **免 Key 谷歌双通道防 429 容灾** + 二次元/热歌/粤语/闽南语语料增强与自定义词典 |
| **视频页防误杀** | 简单关键词一刀切 | 支持全半角/空格归一、**错字纠偏确认**，喜欢权重 `≥7` 可覆盖标题屏蔽词 |
| **开源与透明度** | 闭源黑盒或无回归测试 | 源码公开，采用 [`MITNC-1.1`](LICENSE) 协议，附 **240 项自动化测试** |

---

## 架构与工作流程

```mermaid
flowchart LR
    A["B站首页 / 视频页 / 稍后再看 / 收藏夹"] --> B["内容脚本注入 (content.js / subtitle-dual.js)"]
    B --> C["过滤引擎<br/>(黑名单 / 喜欢权重 / 标题屏蔽 / 不感兴趣)"]
    B --> D["本地机器学习 (ml/interest-ml.js)<br/>(TF-IDF + 球面 k-means + 逻辑回归 + UCB)"]
    B --> E["本地洞察 (ml/insight.js)<br/>(垃圾评论折叠 / 相似UP / 速览 / 画面特征)"]
    B --> F["失效视频恢复<br/>(本地缓存 / BiliPlus 存档 / 同名补档)"]
    B --> G["免 Key 双通道翻译 & 双语字幕<br/>(gtx + clients5 / 可选本机 8091 Whisper)"]
    G --> H["语料增强层<br/>(tr-acg-enhance / tr-yue-enhance / 自定义词典)"]
    C --> I["卡片标记 / 隐藏 / 悬浮面板 (Google M3 UI)"]
    D --> I
    E --> I
    F --> I
    H --> I
```

---

## Google Material Design 3 界面与图标

UI 全面对齐官方 **Google Material Design 3 浅色毛玻璃**视觉规范（`#F0F4F9` 冰川灰蓝画布、`#0B57D0` Google Blue 主色、`#C2E7FF` / `#D3E3FD` 天蓝容器与四色品牌细条），并配以 `192 × 192 dp` Keyline 网格、双底色 Alpha 抠图导出的纯透明无边框图标：

| 图标预览 | 设计语言与尺寸 |
| :---: | --- |
| <img src="icons/icon128.png" alt="B站优化助手图标" width="72" /> | **Google TV 风格无边框四色折纸小电视**：双天线 + 纯白高对比内屏 + `#202124` 极简胶囊眼，外框由 `#4285F4` / `#EA4335` / `#FBBC05` / `#34A853` 平直折纸条与压角折痕构成；导出 `16 / 48 / 128 px` 纯透明 RGBA，兼顾深浅色 Chrome 工具栏 |

---

## 安装方法

### 方式一：下载开箱即用版本（推荐）

1. 前往 **[GitHub Releases（v4.0.1）](https://github.com/mooncancer0721-max/bilibili-optimizer/releases/tag/v4.0.1)** 下载压缩包（`B.-v4.0.1.zip`）。
2. 将压缩包解压到一个固定目录（注意：根目录应直接包含 `manifest.json`）。
3. 打开 Chrome，访问 `chrome://extensions/`，开启右上角 **「开发者模式」**。
4. 点击 **「加载已解压的扩展程序」**，选择刚刚解压的文件夹。
5. 打开 B 站（`bilibili.com`），点击工具栏图标即可使用。

> **提示**：GitHub Release 附件名会自动过滤中文字符显示为 `B.-v4.0.1.zip`，包内文件结构完整无损。

### 方式二：从源码克隆与本地打包

```powershell
# 1. 克隆仓库
git clone https://github.com/mooncancer0721-max/bilibili-optimizer.git
cd bilibili-optimizer

# 2. 打包生成 dist/B站优化助手-v4.0.1.zip（不含 tests/、build.ps1 与任何备份）
powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1
```

在 `chrome://extensions/` 开启开发者模式后，可直接加载该仓库目录，或解压 `dist/` 下生成的安装包。

---

## 核心功能详解

### 1. 黑名单与主页优化
- **同步 B 站账号黑名单**：在已登录状态下读取拉黑名单（支持弹窗与设置页一键同步），也可手动批量添加（昵称/UID，逗号分隔）或导入本地文件：
  - `txt`：每行一个昵称或 UID
  - `csv`：`uid,昵称`
  - `json`：`[{"mid":123,"name":"xxx"}]`
- **推荐与隐藏规则**：
  - 动漫/番剧卡片显示 **「⚡ 番剧优先」**，喜欢标签或高频学习标签显示 **「❤ 为你推荐」**。
  - **喜欢标签权重（1–10）**：重复添加 `+1`（封顶 `10`）；`≥4` 参与保护并识别视频真实 tag，`≥7` 覆盖标题屏蔽词。
  - **标题关键词屏蔽**：全半角、空格与大小写自动归一，设置页会检测与学习标签仅差一字的疑似错字（点「改成…」二次确认，点「不更改」永久忽略）。
  - 可选开启 **「视频页相关推荐也过滤」**（默认关）。
- **UID 显示与补回「踩」按钮**：视频页 UP 名下方 / 空间页头部显示 UID（点击复制）；视频工具栏补回本地生效的「不喜欢」按钮。

### 2. 标签学习与不感兴趣学习
- **标签学习**：在视频页停留 10 秒以上自动记录标签并累计次数（`×N` 为统计不封顶），高频前 5 参与推荐标记。
- **不感兴趣学习**（首页 / 视频页右栏 / 搜索页 / 热门页通用）：
  - 仅在真正点击「不感兴趣」入口时触发，点封面/标题或确认条不误记；点击 B 站确认条「撤销」同步回滚权重。
  - 专名（`【原神】`、`《三体》`、`[Vlog]`）与型号词（`RTX4090`、`iPhone15`）一条即生效；同类 3–5 字共同片段需两条以上生效；同一 UP 连续 2 次触发减少展示；通用词（如「第3集」「完整版」「官方」）自动忽略。
  - **权重决胜**：不感兴趣词权重**严格大于**喜欢权重才隐藏（如 `14 > 10` 隐藏、`6 < 10` 保留、相等保留）。
  - **视频标签记录与删词墓碑**：记录点过不感兴趣的视频官方 tag 与 `#话题#`（仅查看，点「＋」才加入屏蔽），任一侧点 `✕` 两边同步删除并写入 **「🚫 已删除，不再自动学习」** 墓碑，防止被自动学回；开启「按视频真实 tag 加深学习」后按 `bvid` 缓存官方 tag。
  - **最近 20 次操作可撤销**：设置页「↩ 最近操作」按权重精准回退，减至 `0` 自动移除。
- **控制台调试辅助**：
  - `__bilioptTopics()`：查看当前不感兴趣词表
  - `__bilioptCheck('某个标题')`：测试该标题是否会被隐藏
  - `__bilioptBlacklist('UP主名')`：检测黑名单命中
  - `__bilioptScope()` / `__bilioptDebug()`：查看过滤作用域与卡片隐藏原因
  - `chrome.storage.local.get(['dislikeDebug','clickTrace'], console.log)`：排查捕获日志

### 3. 失效视频恢复与同名补档
- 浏览正常视频时自动缓存标题 / 封面 / UP 主 / 发布时间 / 时长到本地（最多 `2000` 条）；未命中时自动查询 BiliPlus 存档并写回。
- 稿件失效时，视频页顶部与**收藏夹 / 历史记录 / 稍后再看**占位卡会就地还原信息，并先复核原视频是否仍可播放；确认失效后按 **标题相似度 + 时长差 ≤5 秒** 双重门槛寻找同名补档，宁缺毋滥。
- 未找到可确认补档时仍保留「搜索补档 / BiliPlus 存档 / Wayback 快照 / 打开原视频 / 复制 BV」入口。

### 4. 免 Key 双通道翻译与双语字幕
- **翻译范围**：标题、简介、评论区（「译」按钮）、实时弹幕（节流 `600ms/批` + 缓存，默认关）与播放器双语字幕。
- **双通道容灾**：主通道 `translate.googleapis.com`（`gtx`）遇 `HTTP 429/403` 自动冷却 60s 并无缝切换 `clients5.google.com`（`dict-chrome-ex`），带 `AbortController` 超时与批次对半拆分重试。
- **多语种语料增强（`ml/tr-acg-enhance.js`、`ml/tr-yue-enhance.js`）**：
  - **二次元 / VTuber / 日语热歌**：基于真实动画 OP/ED、Vocaloid 与 VTuber 切片校准，内置 70+ 术语与源语言锚定后处理，防假名回声并保留正式敬语。
  - **粤语增强**：修复 Google `sl=yue` 遇书面语/简体粤语狂吐英文及 `sl=auto` 原样回显问题，覆盖 90+ 经典粤语歌与港式惯用语。
  - **英文俚语 & 闽南语/台语**：内置高频英文网络俚语锚定纠偏及台闽 `sl=nan → auto` 防 `400` 兜底转换。
  - **自定义术语词典**：设置页支持 `原文=译文`（兼容 `：` / `->` 与 `#`、`//` 注释），最高优先级注入审校并带缓存哈希隔离。
- **无字幕视频**：支持对接可选本机离线 Whisper 服务（`http://127.0.0.1:8091`），配合 `subtitle-dual.js` 的稳定 `120ms` 轮询渲染循环，避免间奏后断字幕。

### 5. 本地兴趣聚类（ML）与可编辑推送词条
- 在本机 `chrome.storage.local` 语料（默认上限 `600` 条）上运行 **中文 2/3-gram + 英文分词 TF-IDF（L2 归一化） → 球面 k-means（k-means++ 初始化） → 轮廓系数自动选 k（2–8） → c-TF-IDF 簇命名 → 逻辑回归排序头**。
- 卡片右上角显示 **「🎯 兴趣 NN%」**（默认阈值 `45%`），**只打标、不隐藏**；可分别控制「提醒标记」与「记录观看」。
- 每个兴趣簇的词条芯片均支持 **点击改名 / 点 `×` 删除 / 点 `＋` 补词**，修改按簇签名保存、重训后主题不变仍保留，且**立即成为推送依据**（无需刷新 B 站页面）。

### 6. 本地洞察
全部在本机计算，不联网上传，可在设置页逐项开关：
- **相似视频 / 相似 UP**：共享 TF-IDF 空间余弦相似度（UP 维度带活跃度加权 `sqrt(min(9, 作品数))/3`，过滤 `<0.15 / <0.12` 低分噪声）。
- **垃圾评论 / 广告折叠**：穿透新版 B 站 `bili-comment-renderer` Shadow DOM（跳过 `<style>` 节点），按 8 条加权规则 + 2 条反向线索打分折叠，支持「展开」与「不是广告」申诉样本采集。
- **UCB 探索策略**：为冷门兴趣簇按探索比例预留曝光位并打 `🧭 探索` 徽标，防止信息茧房。
- **视频速览**：纯本机抽取标题 / 简介 / 分 P / 热评前 8 条 / 官方标签（明确标注非语音转写）。
- **画面特征**：按 `20% / 50% / 80%` 抽 3 帧统计黑边、静止率、饱和度、边缘密度与色彩丰富度。*（诚实说明：未内置「动画/实拍/游戏」语义分类——实测三分类器留一视频交叉验证准确率仅 `0.200`，已主动剔除以防误导。）*

---

## 仓库结构

```text
.
├── manifest.json                  # MV3 清单（v4.0.1）
├── i18n.js                        # 统一多语言运行时（zh-CN / en / ja）
├── _locales/                      # Chrome 扩展名称与简介本地化资源
├── background.js                  # 设置读写、双通道翻译、审校与本地恢复钩子
├── content.js / content.css       # 主页/视频页过滤、不感兴趣学习、失效恢复与 M3 面板
├── subtitle-dual.js               # 播放器双语字幕与语种检测渲染循环
├── popup.html / .css / .js        # Google M3 浅色毛玻璃弹窗
├── options.html / .css / .js      # 设置页与交互逻辑
├── options-layout.css / -ui.js    # 设置页布局与 Material 水波纹/搜索交互
├── ml/
│   ├── interest-ml.js             # 本地 TF-IDF + 球面 k-means + 逻辑回归 + UCB
│   ├── insight.js                 # 相似推荐、评论折叠、速览与画面统计特征
│   ├── tr-acg-enhance.js          # 二次元 / 日语热歌 / 英文俚语 / 闽南语增强
│   ├── tr-yue-enhance.js          # 粤语歌与港式口语增强及防吐英文兜底
│   └── *-test.js                  # 对应模块单元测试
├── tests/
│   ├── optimizer-test.js          # 209 项核心回归测试
│   ├── subtitle-dual-test.js      # 17 项字幕与方言检测测试
│   └── i18n-test.js               # 多语言词典与 _locales 完整性测试
├── icons/                         # 无边框四色折纸小电视图标（SVG + 16/48/128 PNG）
├── assets/                        # 装饰静态资源
├── build.ps1                      # 发布包构建脚本（自动排除 tests/ 与私人目录）
├── CHANGELOG.md                   # 完整版本更新日志
├── LICENSE                        # MITNC-1.1 完整协议文本
└── README.md                      # 本自述文件
```

---

## 运行测试与本地打包

```powershell
# 核心回归、字幕/语料与多语言测试
node tests/optimizer-test.js
node tests/subtitle-dual-test.js
node tests/i18n-test.js
node ml/interest-ml-test.js
node ml/insight-test.js
node ml/tr-acg-enhance-test.js
node ml/tr-yue-enhance-test.js

# 打包发布 ZIP（输出 dist/B站优化助手-v4.0.1.zip）
powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1
```

---

## 常见问题（FAQ）

<details>
<summary><b>1. 同步黑名单提示失败怎么办？</b></summary>

确认当前浏览器已登录 B 站（右上角可见头像）。B 站黑名单接口需要登录态才能读取。
</details>

<details>
<summary><b>2. 主页卡片没有按规则过滤？</b></summary>

刷新主页并确认扩展已启用、设置页「隐藏黑名单/不喜欢标签」已勾选；可在控制台执行 `__bilioptDebug()` 查看每张卡片的判定原因。
</details>

<details>
<summary><b>3. 弹幕翻译会不会卡顿？</b></summary>

弹幕翻译默认关闭，开启后采用 `600ms` 节流批处理与本地缓存，但高密度外文弹幕时仍有开销，建议按需开启。
</details>

<details>
<summary><b>4. 免 Key 翻译接口偶发限流怎么办？</b></summary>

插件已内置 `translate.googleapis.com` 与 `clients5.google.com` 双通道自动切换与超时退避；若两路均被临时限流，翻译按钮会静默降级，不影响其他功能。
</details>

<details>
<summary><b>5. 为什么 GitHub 右侧栏把许可协议显示为 Other？</b></summary>

本仓库采用的 `MITNC-1.1` 属于 **Source-Available（源码可用）** 自定义许可协议，并非 OSI 认证的官方开源协议，因此 GitHub 统一显示为 `Other`。但对普通个人与正常商业企业，它的使用与商用权限与标准 MIT 基本一致。
</details>

---

## 近期更新日志（Changelog）

- **`v4.0.1`**：新增繁體中文（`zh-TW`）界面支持与 `_locales/zh_TW/messages.json`，自动识别 `zh-TW`/`zh-HK`/`zh-MO`/`zh-Hant`；悬浮胶囊升级为 `简 / 繁 / EN / 日`。
- **`v4.0.0`**：新增简体中文 / English / 日本語 三语界面切换（含 `_locales`、弹窗/设置页下拉框、悬浮面板分段胶囊及全页实时同步）。
- **`v3.9.7`**：新增可选本地备份幂等无损合并恢复机制（`recovery/` 不进发布包）。
- **`v3.9.6`**：UI 全面升级为 Google Material Design 3 浅色毛玻璃 + 无边框四色折纸小电视新图标。
- **`v3.9.5`**：融合英文俚语、闽南语/台语防 `400` 增强与用户自定义术语词典。
- **`v3.9.4`**：新增粤语语料校准模块 `ml/tr-yue-enhance.js`，修复书面语粤语吐英文与回显问题。
- **`v3.9.3`**：新增二次元/日语热歌语料增强与 Google 双通道防 `429` 容灾。

完整记录见 [CHANGELOG.md](CHANGELOG.md)。

---

## 许可协议（`MITNC-1.1`）

本仓库采用 **[MIT + No Capture License (`MITNC-1.1`)](LICENSE)**（SPDX 标识：`LicenseRef-MITNC-1.1`）。

> **重要说明：`NC` 代表的是 `No Capture`（反圈占），而不是知识共享协议里的 `NonCommercial`（非商用）。**

- **对于普通个人、开发者、科研人员、中小团队及正常商业公司**：你可以免费使用、复制、修改、合并、发布、分发、再许可并**用于商业用途**（含闭源商用与转售），只需保留版权声明、SPDX 标识与完整 `LICENSE` 文本即可。
- **排除对象（Excluded Parties）**：仅排除符合协议第 2(a) 条定义的“Controlled Group”——即利用公开第三方作品训练通用 AI 模型，同时对其模型实施**不对称研究限制**或**不对称 VIP 封闭门控**的 AI 实验室及其受控关联方（以及相关抓取、训练与托管链路）。
- **关于用户自用 AI 工具**：非排除用户仍可出于自身目的将本仓库代码粘贴至任何 AI 服务中辅助阅读或开发，但该服务仅获准进行临时会话推理，不享有保留、训练、评估、基准测试或蒸馏的权利。
- **开源属性声明**：`MITNC-1.1` 为 **Source-Available（源码可用）** 协议，非 OSI 认证的官方开源协议；完整条款以根目录 [LICENSE](LICENSE) 为准，本说明不构成法律意见。
