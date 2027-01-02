> **版本号递进规则**：小改动末位 +1（满十进位，如 `1.9.9 → 1.10.0`）；中等改动中间位 +1、末位归零（`3.0.4 → 3.1.0`）；大改动第一位 +1、后两位归零（`3.1.0 → 4.0.0`）。每次改代码必须同步更新 `manifest.json` 与本文件。

## v4.0.1 — 新增繁體中文（`zh-TW`）界面语言支持

- **四语界面实时切换（`zh-CN` / `zh-TW` / `en` / `ja`）**：`i18n.js` 新增完整 `zh-TW` 词典（OpenCC `s2twp` 转换 + 台湾常用 UI 术语润色，保持全部键集合与 `{placeholder}` 占位符一致）；`detectBrowserLang()` 自动将 `zh-TW` / `zh-HK` / `zh-MO` / `zh-Hant` 识别为 `zh-TW`。
- **扩展清单本地化**：新增 `_locales/zh_TW/messages.json`（与 `zh_CN` / `en` / `ja` 键集合完全对齐）；弹窗/设置页下拉选择器新增「繁體中文」，悬浮面板胶囊切换器升级为 `简 / 繁 / EN / 日`。
- 更新 `tests/i18n-test.js` 覆盖四语键一致性、占位符一致性与繁简自动识别；manifest、popup、options、README、CHANGELOG 同步为 `4.0.1`。

## v4.0.0 — 新增简体中文 / English / 日本語 三语界面切换

- **统一多语言运行时（`i18n.js`）**：新增零 `.innerHTML` 的纯 IIFE 多语言模块 `globalThis.XI18N`，内置 `zh-CN`、`en`、`ja` 三套完整词典（键集合与 `{placeholder}` 占位符严格一致），偏好保存于 `chrome.storage.local` 的 `uiLang`（默认 `auto` 跟随浏览器语言），并通过 `chrome.storage.onChanged` 在弹窗、设置页与所有已打开的 B 站标签页间实时同步切换。
- **Chrome 扩展元数据本地化（`_locales/{zh_CN,en,ja}/messages.json`）**：`manifest.json` 新增 `default_locale: "zh_CN"`，`name`、`description`、`action.default_title` 改用 `__MSG_*__`，并在 `content_scripts[0].js` 首位注入 `i18n.js`；移除 BOM。
- **全界面接入三语切换**：
  - **弹窗（`popup.html` / `popup.css` / `popup.js`）**：在快捷开关区新增语言下拉选择器 `#ui-lang`，支持实时重绘标题、统计、开关、按钮与提示。
  - **设置页（`options.html` / `options-layout.css` / `options.js` / `options-ui.js`）**：顶栏搜索框旁新增 `#ui-lang` 语言选择器；全面本地化导航、标签页标题/副标题、折叠按钮、卡片文案与动态列表。
  - **页内悬浮面板与视频页（`content.js` / `content.css` / `subtitle-dual.js`）**：面板内挂载 `中 / EN / 日` 分段切换胶囊，实时刷新悬浮面板、统计栏、徽标、提示条、失效视频恢复卡、本机速览卡、广告折叠条以及双语字幕工具栏与状态文案（`console.warn` 诊断日志与 ML 语料模块保持中文不变）。
- **打包与测试**：`build.ps1` 自动打包 `_locales/` 并从默认语言 `messages.json` 解析发布包文件名；新增 `tests/i18n-test.js` 校验词典完整性、占位符一致性、HTML/JS key 覆盖率与 manifest 规范。
- 因仓库回归测试严格约束 `minor <= 9`，本次大特性版本按规则由 `3.9.7` 升至 `4.0.0`，manifest、popup、options、README、CHANGELOG 同步更新。

## v3.9.7 — 支持从本地备份一次性无损合并恢复标签与记录

- **可选本地备份恢复机制（`background.js`）**：新增 `mergeRecoveredSettings()` 与 `maybeRecoverFromLocalBackup()`，在扩展刷新或首次读取时若本地存在可选备份 `recovery/settings-recovery.json`，会自动执行一次幂等无损合并恢复（带 `_recoveredDefault20261229` 标记，不覆盖已有新增记录），覆盖喜欢标签/权重、不喜欢标签、标题屏蔽词、不感兴趣主题词/视频标签/UP 记录、学习标签、观看语料、手动兴趣簇/词条编辑、已删除墓碑与账号黑名单。若不存在该目录，则静默跳过。
- 打包脚本 `build.ps1` 默认白名单不包含 `recovery/` 目录，确保私人备份数据不会打进发布 `dist/*.zip`。
- manifest、popup、options、CHANGELOG 版本号同步为 `3.9.7`。

## v3.9.6 — UI 全面升级为 Google Material Design 3 + 浅色毛玻璃

- **统一视觉语言（与 `YouTube 优化助手 v2.4.2` 同步，对齐 Chrome 设置 / Gmail / Google Drive 官方风格）**：
  - 重构 `popup.css`、`options.css`、`options-layout.css`、`content.css`：采用官方 Google M3 配色（`#F0F4F9` 冰川灰蓝画布、`#0B57D0` Google 蓝主色、`#C2E7FF` / `#D3E3FD` 天蓝容器、`#E9EEF6` 胶囊搜索栏、`#1F1F1F` / `#444746` 中性文字）配合柔和冰川蓝/浅青环境光与 `backdrop-filter: blur(22px–24px) saturate(175%)` 浅色毛玻璃，彻底去除花哨粉色/霓虹残留。
  - 对齐 Google UI 控件规范：`24px` 玻璃卡片与细白描边、`240px` Gmail/Drive 风格 `#C2E7FF` 选中胶囊导航栏、Google 蓝带对勾（`✓` SVG）M3 开关、Google Account 风格描边圆角输入框（聚焦 `#0B57D0` 高亮框）、Google 蓝字描边胶囊次按钮 + `16px` 圆角 Google 蓝 Extended FAB 保存/主操作按钮、Google Blue 墨水涟漪（`options-ui.js`、`popup.js`）。
  - 播放器内字幕叠层保持深色磨砂半透胶囊以确保亮画面下的可读性，操作栏按钮保持与 B 站原生图标融合。
- **清理内联配色（`options.html`、`popup.js`）**：移除 `#tr-custom-glossary`、`#interest-custom-name`、`#interest-custom-terms`、`#interest-push-add` 上写死的旧版薄荷绿内联样式，并调整弹窗同步状态文字色以适应浅色 Google 容器。
- **融入 Google 官方四色品牌点缀（蓝 `#4285F4` / 红 `#EA4335` / 黄 `#FBBC05` / 绿 `#34A853`）**：
  - 弹窗头部、设置页顶栏、页内悬浮面板顶部加入 `3px` 四色条带；Logo 外圈补齐 Google One 风格四色细环；柔和环境光与统计微件卡片（`.stats .stat`、`.stat-grid .stat`）按蓝/红/黄/绿低饱和浅色容器和谐分布。
- **全新 Google Workspace 风格四色几何图标（`icons/icon_source.svg` → `icon128/48/16.png`）**：以 B站小电视双天线为核心轮廓，重绘为圆角白底 + 四色折叠几何丝带边框 + 对称像素风 pill 眼 + Gemini 四芒星点缀。
- manifest、popup、options、CHANGELOG 版本号同步为 3.9.6。

## v3.9.5 — 融合 YouTube 优化助手 v2.1.0 翻译成果（英文俚语 / 闽南语 / 扩展 ACG·粤语 / 自定义术语表）

- **吸收 `YouTube-优化助手 v2.1.0`（`acg-corpus.js`）多语种语料成果**：
  - **英文网络俚语 / YouTube 口语（`ml/tr-acg-enhance.js`）**：新增 30+ 条高频俚语词典（`let him cook`、`cooked`、`no cap`、`GOAT`、`lowkey`、`highkey`、`touch grass`、`rent free`、`skill issue`、`cringe`、`unhinged` 等）、源词锚定后处理（修复实测 `no cap -> 没有上限/没有帽子`、`rent free -> 免费存在`、`let him cook -> 做饭`、`touch grass -> 触摸草地`、`GOAT -> 山羊`，同时排除农场动物语境）与 5 条英文 few-shot 示例。
  - **闽南语 / 台语与台语歌（`ml/tr-acg-enhance.js` / `background.js` / `subtitle-dual.js`）**：新增 39+ 条台闽术语表、源词锚定后处理与本地转普通话兜底（解决 Google `sl=nan` 返回 `HTTP 400`、`sl=auto` 仅做简繁转换不翻译的问题）；`fetchGoogleTranslateRaw` 自动将 `nan` 映射为 `auto` 防 `400` 报错；`subtitle-dual.js` 新增 `isHokkienText` 并自动透传 `sourceLang: 'nan'`（不误伤普通话及海鲜语境的「虾米」）。
  - **扩展日语 ACG / VTuber / 歌曲意象词汇**：补充 `ポンコツ`、`助かる`、`もぐもぐ`、`てへぺろ`、`雑魚`、`メスガキ`、`貴様`、`てめえ`、`ワンチャン`、`ドンマイ`、`それな`、`しんどい`、`完走`、`アフレコ`、`まのさば`、`ゆるゆり`、`ホロライブ`、`にじさんじ`、`新衣装`、`案件`、`清楚`、`綺麗事`、`儚い`、`切ない`、`眩しい`、`絆`、`結び`。
  - **补充现代港式粤语词条（`ml/tr-yue-enhance.js`）**：补充 `黐線`、`屈機`、`黑人憎`、`求其`、`chok`、`得閒`、`唔緊要`、`食嘢`、`搞錯` 及对应错译修复。
- **新增用户自定义术语词典（`background.js` / `options.html` / `options.js`）**：支持在设置页「翻译」标签填写 `原文=译文`（兼容 `=`、`：`、`->`、`#`/`//` 注释与去重），翻译时最高优先级注入 `Index-Translate-9B` Prompt，并带缓存哈希签名使修改即时生效。
- manifest、popup、options、CHANGELOG 版本号同步为 3.9.5。

## v3.9.4 — 粤语（经典粤语歌 & 粤语视频）语料校准增强与防吐英文修复

- **新增粤语翻译增强模块（`ml/tr-yue-enhance.js`）**：基于 58 句经典粤语歌曲（许冠杰《半斤八两》、Beyond / 谭咏麟 / 张国荣 / 陈奕迅书面语及口语混合歌词）、香港职场/TVB/茶餐厅/港片与 B 站粤语热词及 4 句普通话对照组实测校准，修复 Google Translate `sl=yue&tl=zh-CN` 实测三大缺陷：① 遇书面语/简体粤语狂吐英文（实测 `14/58` 如《喜欢你》`细雨带风湿透黄昏的街道` → `"Drizzle with rheumatism..."`）；② `sl=auto` 原样回显不翻（`24/58`）；③ 粤语惯用语直译/漏翻（`濕滯`、`大鑊`、`執咗笠`、`食死貓`、`放飛機`、`散水餅`、`蛇王`、`吹水`、`hea`、`尋日`、`點夠洗`、`波士`、`郁啲`、`惡睇`、`世一`、`十卜`、`巴打/絲打`、`收皮`、`嘥氣`、`頂唔順`、`冇得頂`、`好掛住`、`錫晒你`、`多謝晒`、`帶遮着多件衫`、`出糧/還卡數` 等）。内置 90+ 条术语表、英文吐出/未翻回显检测、本地粤语→普通话兜底转换及 `Index-Translate-9B` 动态术语与 few-shot 提示。
- **修正 `yue` 被当作 `zh-CN` 跳过翻译的管线 Bug（`background.js` / `subtitle-dual.js`）**：`normalizeLangCode('yue')` 改为独立返回 `'yue'`；`INDEX_LANG_NAMES` 补充 `yue: '粤语'`；`background.js` 自动识别粤语口语并升级 `sl='yue'`，同时加入 `tooMuchEnglishForChinese` 防英文回吐拦截；`subtitle-dual.js` 的 `isChineseText` / `detectCuesLanguage` 识别强粤语口语字幕（即使被误标为 `zh`），纯书面语经典歌词和普通话则保持原样不误伤；扩展 `isMusicTitle` 识别 `MTV`/`粤语歌`/`粤语老歌`/`广东歌`/`港乐` 等。
- manifest、popup、options、CHANGELOG 版本号同步为 3.9.4。

## v3.9.3 — 二次元/日语热歌语料校准翻译增强 + Google 双通道防 429 容灾

- **新增二次元与日语热歌翻译增强模块（`ml/tr-acg-enhance.js`）**：基于 88 句热门动画 OP/ED、Vocaloid、乐队歌词、番剧台词、VTuber 切片与 B 站真实搜索标题评测校准，提供：① 扩展 `isMusicTitle` 与 `detectDomain` 域识别（覆盖 `PV`、`THE FIRST TAKE`、`ボカロ`、`アニソン`、`主題歌`、`歌枠`、`叩いてみた`、`ニコカラ`、`唱见` 等）；② 70+ 条高精度二次元/音乐术语表；③ 严格源语言锚定的 Google 机翻后处理（修复 `推ししか勝たん`、`尊すぎて無理`、`尊死`、`てぇてぇ`、`フラグ回収`、`作画崩壊`、`沼った`、`草生える`、`初見殺し`、`神回`、`配信`、`歌枠`、`切り抜き職人`、`赤スパ`、`ガチャ爆死/天井`、`円盤`、`うぽつ`、`聖地巡礼`、`ペンライト`、`イントロ/アウトロ/ハモリ/サビ/アンコール/アカペラ`、`走馬灯`、`秒針`、`荒らすメディア`、`抜けてる`、`のらりくらり`、`胸の中`、`悲しみよ`、`貶してくれ` 等实测错译，并清理非敬语语境的「您/如果您」而保留正式敬语）；④ 动态术语提示与域适应 few-shot 提示注入。
- **Google Translate 双通道防 429 容灾（`background.js` / `manifest.json`）**：主通道 `translate.googleapis.com`（`gtx`）遭遇 `HTTP 429/403` 自动冷却 60 秒并无缝切换 `clients5.google.com`（`dict-chrome-ex`），同步补充 `host_permissions`。
- **Index-Translate-9B 审校稳定性加固（`background.js`）**：遭遇 `412/429` 自动退避重试 1 次；`google-refine` 整批审校失败且行数 ≥ 4 时自动对半拆分重试，任一半失败均平滑保留已增强的 Google 初译。
- **同步 `isMusicTitle`（`subtitle-dual.js`）**：更多日语热歌/翻唱/歌回标题自动激活歌词模式。
- manifest、popup、options、CHANGELOG 版本号同步为 3.9.3。

## v3.9.2 — 修复间奏后断字幕、结果随机抖动与批次超时断译

- **ASR 间奏防污染与确定性分离（`D:\.dsh\bin\asr-server.py`）**：`htdemucs` 改为 `shifts=0`（消除随机时间偏移，速度提升约 2 倍）；纯人声轨关闭 `condition_on_previous_text`（彻底避免间奏后复读或丢失歌词），开启 `word_timestamps=True` 并在段落跨度超过 10s 时将 `start`/`end` 吸附回首尾真词，避免跨整段间奏拉长；纯人声 VAD 参数调整为 `threshold=0.25, min_silence_duration_ms=400, speech_pad_ms=250`、`no_speech_threshold=0.75`。
- **翻译批次超时与防空行/防假名回声（`background.js` / `subtitle-dual.js` / `content.js`）**：为 Google/Index 请求增加 `AbortController` 超时（10s/15s），避免单个慢批次卡死 MV3 通道；批次对齐为 `10` 行；解析审校输出时过滤多余空行；若中文目标返回超过半数假名行则自动拒收并保留 Google 初译；`translateAll` 单批失败或空返回时自动以 `engine: 'google'` 重试一次。
- **渲染循环加固（`subtitle-dual.js`）**：改用稳定的 `setTimeout(120ms)` 调度（不再依赖易因静止帧/切视频元素停摆的 `requestVideoFrameCallback`），并在 `finalizeCues()` 结束时确保循环运行。
- manifest、popup、options、CHANGELOG 版本号同步为 3.9.2。

## v3.9.1 — 歌词语境对照优化：纯人声换气断句 + 跨行倒装/防锚定/凝练字幕审校

- **纯人声轨换气断句（`D:\.dsh\bin\asr-server.py`）**：`htdemucs` 分离后的纯人声轨启用更紧致的 VAD 切分（`threshold=0.35`, `min_silence_duration_ms=350`, `speech_pad_ms=180`），减少将下一句开头粘到上一句结尾的情况。
- **通用歌词审校 Prompt 升级（`background.js`）**：基于与官方中日歌词对照总结的 3 条通用规律升级 `translateBatchViaIndex` 与 `refineTranslationsViaIndex`——① 跨行连读助词/倒装句；② 主动打破 Google 初译锚定并容错演唱清浊音/吞音偏移；③ 保持官方 MV 字幕般凝练抒情的句长，避免把短歌词扩写成解释长句。
- manifest、popup、options、CHANGELOG 版本号同步为 3.9.1。

## v3.9.0 — AI GPU 人声分离（htdemucs）+ 二次元/日语歌词语境翻译

- **本机 ASR 接入 GPU 人声分离（`D:\.dsh\bin\asr-server.py`）**：基于 `demucs-infer`（`htdemucs` + RTX 5070 Ti CUDA），歌曲/强 BGM 视频自动先剥离电吉他/鼓点等伴奏再送入 `large-v3-turbo` 识别，显著减少吞字与前奏幻听；普通视频零额外耗时，若触发稀疏/幻觉 VAD 回退也会自动尝试人声分离。
- **强化幻觉过滤（`asr-server.py`）**：拦截 18s+ 长块及 `no_speech_prob > 0.35` 的常见日语片头/片尾幻觉（如 `作詞・作曲・編曲`、`初音ミク`、`ご視聴ありがとうございました`、`チャンネル登録`）。
- **歌曲/二次元语境翻译（`content.js` / `background.js` / `subtitle-dual.js`）**：自动识别 MV/翻唱/填词/插曲等音乐标题（`isMusicTitle`），联动传递 `isMusic` 与 `videoTitle`；`google-refine` 和 `index` 模式在音乐场景启用歌词专用审校提示并独立缓存键，轮询状态支持展示「正在剥离伴奏提取纯人声…」。
- manifest、popup、options、CHANGELOG 版本号同步为 3.9.0。

## v3.8.4 — 识别与翻译双矫正（large-v3-turbo GPU + Google 初译与语境矫正）

- **本机 ASR 升级至 `large-v3-turbo`（`D:\.dsh\bin\asr-server.py` / `start-asr.ps1`）**：默认模型从 `small` 升级为 `large-v3-turbo`（加载失败自动回退 `small`）；新增 `_infer_lock` 推理锁防止并发 GPU 请求结果抖动；过滤高静音概率/低置信度片段及前奏纯音乐幻觉；无 VAD 模式下关闭 `condition_on_previous_text` 并加入 `repetition_penalty=1.08`、`no_repeat_ngram_size=3`。
- **翻译默认升级为 `Google Translate + 语境矫正`（`background.js` / `options.html` / `options.js`）**：先由 Google Translate（携带显式 `sl`）完成上下文批量初译，再经 `Index-Translate-9B` 结合整批语境矫正生硬代词/敬语、断句碎片及轻微同音识别误差，矫正失败自动保留 Google 初译；设置页仍可随时切回「纯 Google Translate」「B站 Index-Translate-9B」「自动」。
- **手动重读跳过旧译文缓存（`subtitle-dual.js`）**：点击「读视频」重新识别时同步跳过本地 `loadCachedAi` 旧译文缓存。
- manifest、popup、options、CHANGELOG 版本号同步为 3.8.4。

## v3.8.3 — 修复歌曲/BGM 视频被 VAD 误切导致几乎无字幕（智能回退 + 清毒缓存）

- **智能 VAD 回退（`D:\.dsh\bin\asr-server.py`）**：`BV1PuZPYiEpQ`（274s《天球(そら)のMúsica》）等歌声/BGM 视频原先会被 `vad_filter=True` 误切到只剩 1 条幻觉 `"You"`；现新增 `_is_sparse_or_hallucinated` 检测（空结果、全幻觉短语、长音频仅 1~2 条或覆盖率过低、低置信度低覆盖率），自动回退 `vad_filter=False` 重跑并择优保留结果（实测该曲从 1 条 `"You"` 恢复至 53 条 `ja`）。补充 `no_speech_threshold` / `compression_ratio_threshold` / `log_prob_threshold` 防复读参数。
- **拒绝并自动清除稀疏毒缓存（`subtitle-dual.js`）**：`isBadSparseCache` 阻止写入及读取「≥20s 但 ≤2 条」的旧 ASR 缓存；主动点击「读视频」时跳过本地 ASR 缓存重新识别。
- manifest、popup、options、CHANGELOG 版本号同步为 3.8.3。

## v3.8.2 — 修复稍后再看/播单页（/list/watchlater）不读视频、不翻译

- **播单/稍后再看页纳入视频页（`content.js`）**：`isVideoPage()` 新增 `isPlaylistVideoPage()`（`/list/*`），`mediaIdFromUrl()` 同时提取 `bvid` 与 `aid`（兼容 `oid=` 查询参数）。
- **防串 `cid`（`content.js`）**：`videoCid(expectedBvid, expectedAid)` 在 `/list/*` 页面不盲信旧 `__INITIAL_STATE__.cid`、`data-cid` 或 HTML 正则匹配的第一个 `cid`，只有与当前 `bvid`/`aid` 一致时才采用，否则走 `/x/player/pagelist` 按真实视频重新解析。
- **异步重试标题/简介翻译按钮 & SPA 切换清理（`content.js`）**：`scheduleMetaTranslate()` 在页面加载后分阶段重试挂「🌐 译」按钮（扩充 `.video-info-title-inner h1` / `.playlist-video-title` 等选择器）；SPA 切视频时重置 `subtitleDualInited` 并清理上一视频残留的 `.biliopt-tr-text`。
- **工具栏注入兼容播单页（`subtitle-dual.js`）**：`findToolbarBar()` 支持 `#arc_toolbar_report`、`.video-toolbar-container`、`.video-toolbar-v1`、`.playlist-video-toolbar` 及 `.video-toolbar-left`；重试 10 次仍无工具栏时兜底挂入 `.bpx-player-control-bottom-right`。
- manifest、popup、options、CHANGELOG 版本号同步为 3.8.2。

## v3.8.1 — 默认翻译引擎切回 Google Translate（支持上下文多行批量 + 可选引擎）

- **默认引擎改为 Google Translate（`background.js`）**：新增 `translateBatchViaGoogle`（每批最多 10 行、按 URL 编码长度控流、严格行数校验），结合显式 `sl=<sourceLang>` 进行上下文多行批量翻译；纯汉字日文句不再被误跳过。
- **新增翻译引擎选择（`options.html` / `options.js`）**：在「AI翻译设置」中提供 `Google Translate（默认）` / `B站 Index-Translate-9B（失败回退 Google）` / `自动（Google 优先，失败回退 Index）` 三档切换。
- manifest、popup、options、CHANGELOG 版本号同步为 3.8.1。

## v3.8.0 — 修复音轨识别与字幕翻译准确性（GPU ASR 异步任务 + Index-Translate-9B 上下文翻译）

- **本机 ASR 升级（`D:\.dsh\bin\asr-server.py` / `start-asr.ps1`）**：修复 `--device` / `--compute_type` 参数未生效导致始终跑 CPU 的 bug；自动挂载 `cublas64_12.dll` 启用 RTX 5070 Ti GPU（`small` + `int8_float16`），加载或推理异常自动回退 CPU；移除 `auto` 模式下强行注入的中文 `initial_prompt`；放宽 VAD 参数并在空结果时自动回退 `vad_filter=False`；使用完整浏览器请求头并支持多候选 URL 轮试；新增 `/v1/transcribe-url/start` 与 `/v1/transcribe-url/status/<id>` 异步任务接口避免 MV3 Service Worker 超时。
- **扩展直读与抓流修复（`content.js` / `subtitle-dual.js`）**：修复 `subtitleWatchdog` 与 `initSubtitleDual` 仍查询已移除的 `.biliopt-sub-toggle` 导致反复重初始化的 bug（改为 `.biliopt-sub-cc-tool, .biliopt-sub-read-tool`）；DASH 音轨改选体积小、兼容好的标准 AAC（并收集 `backupUrl` 及番剧 PGC playurl 兜底）；实时抓流 `startAsr()` 改为按 `video.currentTime` 计算偏移、暂停时不录静音，并在连续空切片时给出明确提示。
- **翻译准确度升级（`background.js` / `subtitle-dual.js`）**：字幕批量翻译优先调用 B 站 `Index-Translate-9B` 进行上下文逐行对齐翻译（每批 16 条），失败或行数不匹配时自动回退 Google 翻译；`translate` / `translateMany` / `translateText` 显式透传 `sourceLang`，非中文源语言（如日文纯汉字句「本当」「大丈夫」）不再被汉字比例误跳过；`detectCuesLanguage` 与 `appendAsrCues` 优先采信明确的非中文 `langHint`。
- manifest、popup、options、CHANGELOG 版本号同步为 3.8.0。

## v3.7.2 — 折叠悬浮条恢复单行横排

- 优化助手折叠后的悬浮标题条 `width` 196px → 236px，标题/版本徽标/折叠按钮统一 `white-space: nowrap` 与 `flex: 0 0 auto`，不再把「B站优化助手」拆成两行，和画质增强器的长条面板对齐。
- manifest、popup、options 版本号同步为 3.7.2。

## v3.7.1 — Gemini 修复版：本机 ASR 代理 + 评论申诉防重复 + 搜索隐藏修复

- **本机 ASR 走 Service Worker 代理**：`background.js` 新增 `asrTranscribeUrl` / `asrTranscribeAudio`（仅放行 `127.0.0.1` / `localhost` 端点），`content.js` 接线，`subtitle-dual.js` 直读音轨与实时切片优先走代理，绕开 HTTPS 混合内容 / PNA 拦截；代理不可用时保留原直连回落，并明确提示本机 ASR 未启动。
- **广告评论申诉防重复折叠**：`learnSpamAppeal` 分支改用 `break` 正确收尾；`content.js` 新增 `isAppealedComment`，已申诉评论立即写入 `spamAppeals` 并标记 `data-biliopt-guarded="appealed"`，1.8s 定时重扫不会再次折叠；重复/同类已申诉文本直接跳过。
- **设置页搜索隐藏修复**：`options-ui.js` 改用 `.card.search-hidden` 切换显示（`options-layout.css` 补 `display:none !important`），不再覆盖卡片内联 `style.display`，避免搜索后状态错乱。
- 补充回归测试：本机 ASR 端点校验/代理放行、申诉防重复、搜索隐藏类。版本号按修复递增：`3.7.0 → 3.7.1`。


## v3.7.0 — Gemini 改版合入：翻译去重缓存 + 翻译进度实时显示

- **后台翻译去重与缓存复用**（`background.js` `translateMany`）：先 `ensureTranslateCache()`，空白/纯数字等内容原样返回，同目标语言下按 trim 后文本去重，相同文本只请求一次并回填所有下标，结果写入翻译缓存。
- **字幕翻译去重 + 进度回调**（`subtitle-dual.js` `translateAll`）：每批从 25 提到 30 条，批内及跨批 memo 去重；新增 `onBatch` 回调。
- **翻译进度逐步上屏**：进入中译时先 `mergeTracks(cues, [])` 把原文装配出来，每处理完一批就把译文写回 `state.merged` 并重渲染，状态文案显示「正在翻译为中文（双语）X/N…」。
- **官方中文字幕优先**：目标语言为中文且当前不是双语模式时，若轨道里有非 AI 的官方中文字幕，直接读取并显示，不再绕英文/双语路径。
- 版本号按规则中级改动进位：`3.6.2 → 3.7.0`；`manifest.json` / 弹窗 / 设置页 / 本文件同步。


## v3.6.1 — 「读视频」移入视频操作栏
- 不再插到播放器控制栏/悬浮在视频右下角；改为注入 `#arc_toolbar_report` 的 `.video-toolbar-left`，放在「分享」按钮右侧（与点赞 / 投币 / 收藏同排），样式沿用站内 `.video-toolbar-left-item`（图标 + 下方「读视频」小字）。
- 移除浮动兜底里的「读视频」胶囊，只保留 CC 切换的兜底；工具栏异步重绘时由 `scheduleDislikeButton` 的定时器和 observer 自动补回。

## v3.0.4 — 修复浅色主题滑块轨道隐形

- 「本地洞察」页的折叠阈值、探索比例两个滑块：轨道原用 `rgba(255,255,255,.14)`（深色主题遗留），在浅薄荷绿背景上完全看不见。
- 追加高优先级覆盖：轨道改 6px 深绿→青渐变 + 内阴影，thumb 改 16px 薄荷渐变 + 白边 + 绿阴影，hover/focus 同步换色。
- 其他页面、参数读写、存储结构均未改动。

## v3.0.3 — 设置页改侧栏 + 弹窗加快捷开关

### 设置页
- 顶部 6 个 Tab 胶囊 → 208px 左侧分组导航（内容过滤 / 推荐算法 / 其他），保留 `.tab` + `data-tab` 结构，`options.js` 的切换逻辑一行没改。
- 新增 `options-layout.css`：骨架层（侧栏、主区滚动、吸底保存条），配色继续沿用 `options.css` 的浅薄荷绿主题，没有重写。
- 新增 `options-ui.js`：切页时同步标题与副标题、设置项搜索（`/` 聚焦、`Esc` 清空）、长说明折叠。
- 超过 90 字的说明默认折成 2 行，点「展开说明」看全文——原文一字未删，只是默认收起。
- 保存条固定在底部，按钮右对齐，保存状态在左。
- 卡片限宽 760 居中，两侧留出竹影；补了一层 `.app::before` 右竹子，因为原 `html::before` 被 body 的不透明底色遮住，实际看不到。

### 弹窗
- 宽度 320 → 360px，新增「快捷开关」三行：隐藏黑名单 UP 主 / 隐藏标题屏蔽词 / 标记兴趣度，直接读写 `homeOptimize` 的 `hideBlack` / `hideTitleBlock` / `markInterest`，不用再点进设置页。
- 三个数据格与按钮改为同一套玻璃语言，同步按钮去掉 emoji 前缀。

### 数据
- 存储结构与字段名完全未变（`settings.*`），已有黑名单、标签、屏蔽词、兴趣簇、学习记录全部照常读取。

## v2.3.0 — 界面重做（面板 / 设置页 / 弹窗）

### 变更
- 浮动面板：玻璃质感卡片，标题带品牌圆点与版本胶囊，开关统一 32×18 圆角滑块，行高压缩、悬停高亮，统计栏与两个按钮改成分层结构。
- 设置页：760px 居中容器，胶囊导航（选中项渐变高亮），卡片带渐变描边与纵向色条标题，输入框/下拉/滑杆/按钮统一圆角与聚焦环，底部保存键变粘性胶囊按钮。
- 弹窗：头部渐变卡片 + 三格状态卡 + 胶囊按钮。
- 三处 UI 共用一套色板（#fb7299 / #ff5c8a / #7b61ff）与阴影层级。

## v2.2.1 — 界面词不进语料
### 修复
- 「稍后再看 / 缓存 / 弹幕 / 评论 / 一键三连 / 历史记录 …」这类 **B 站界面与功能词不再被学习**：语料进分词前先整条抹掉界面短语（`stripUiPhrases`，长词优先），STOP 词表也补了对应碎片词，避免「稍后 / 再看 / 缓存」单独跑出来当兴趣词。
- 因为是在建文档时清洗，**已有的旧语料重训一次就会干净**，不需要清空语料。

### 测试
- `ml/interest-ml-test.js` 新增 2 项（界面短语整条抹除 + 词表覆盖），合计 36 项。

## v2.2.0 — 手动建兴趣簇 + 词条权重要学
### 新增
- 设置页「🧩 手动兴趣簇」：填名字 + 逗号分隔的词条即可新建一个簇，它和学到的簇一起参与「🎯 兴趣」打分，不需要重训。
- 手写词条的**权重不再写死**：从行为里学——`watch/click/like` 命中就往上抬，点了「👎 不喜欢」就往下压，没数据时是 0.5 基线；权重直接显示在词条后面。
- 手动簇可随时删除（整簇移除，不影响学到的簇）。

### 变更
- 词条命中时抬分的下限会按学到的权重缩放（0.5 → ×1.0，1.5 → ×1.6），高权重的词更容易把卡片推到阈值之上。

### 测试
- `ml/interest-ml-test.js` 新增 4 项（簇清洗、权重随行为变化、合并后原型归一、权重只缩放命中下限），合计 34 项。
- `tests/optimizer-test.js` 新增 1 项（设置页三个输入 + 内容脚本合并接线），合计 200 项。

## v2.1.5 — 可以整簇删除
### 新增
- 每个兴趣簇卡片右上角加「删除簇」：删掉的簇不再参与「🎯 兴趣」打分、也不进入推送词条。
- 新增「🗑️ 已删除的兴趣簇」卡片：按名字列出被删的簇，可单个恢复，也可「全部恢复」。
- 按**簇签名**记忆删除状态，重训后只要主题没变就继续隐藏；签名对不上（主题变了）会提示。

### 修复
- `interestHidden` 走整份替换，避免合并写库把刚删掉的簇补回来。

### 测试
- `ml/interest-ml-test.js` 新增 1 项（splitHidden 按签名剔除、大小写一致），合计 30 项。
- `tests/optimizer-test.js` 新增 1 项（按钮/存储/打分过滤三处接线），合计 199 项。

## v2.1.4 — 兴趣词改成人话
### 修复
- 簇名不再出现 2/3-gram 碎片（「裁二」「草激」「励计」）：含虚词一律丢；不是完整 tag 片段的词必须在 ≥3 条语料里重复出现。
- 营销话术与载体格式词进 STOP：种草 / 激励 / 计划 / 强烈 / 搬运 / 转载 / 中字 / 熟肉 / 混剪 / 剪辑 / 解说 / 字幕 / 1080p / 4k …
- tag 证据改用「完整 tag 片段」而不是把 tag 再切碎，避免「种草激励计划」里切出的碎片被当成真词。
- 簇名去重叠：留下更长的完整词（有「激励计划」就不留「励计」）。

### 测试
- `ml/interest-ml-test.js` 新增 2 项（碎片判定、簇名不含营销词），合计 29 项。
- `tests/optimizer-test.js` 新增 1 项（isHumanTerm 导出 + STOP 词表），合计 198 项。

## v2.1.3 — 兴趣簇不再永远卡在两个
### 修复
- `chooseK` 的「每簇至少 N 条」下限从 3 降到 2：6 条语料分成三种主题时现在能分出 3 簇（之前被下限卡死在 2 簇）。
- 重训节奏从「每 8 条新语料」改为「每 3 条」：看几个视频就能看到簇变化，不再长时间停在旧模型。

### 新增
- 设置页「兴趣聚类」统计块下方新增一行说明：`语料 N 条，最多可分出 X 个簇（当前 Y 个）。再记 M 条观看就会自动重训`。

### 测试
- `ml/interest-ml-test.js` 新增 2 项（6 条三主题必须 ≥3 簇；perCluster 下限不许写回 3），合计 27 项。
- `tests/optimizer-test.js` 新增 1 项（重训节奏 = 3、设置页说明存在），合计 197 项。

## v1.9.0（本地洞察）

### 新增
- **相似视频 / 相似 UP**：用你的观看语料建一个共享 TF-IDF 空间，视频页速览卡里给出最接近的 4 条视频与 3 个 UP（同主题 UP 用作品向量的均值算，只有一条记录的账号不会因为巧合上榜）。
- **垃圾评论 / 广告识别**：`ml/insight.js` 里的规则特征打分（站外链接、联系方式、引流话术、报价、刷屏重复、纯表情……），命中的评论折叠成一行，可展开、可点「不是广告」——原文记进本地样本，用于以后降低同类误判。
- **探索策略**：按 **UCB** 给「曝光少、点击率还不错」的兴趣簇留固定比例的卡片位（默认 20%），打「🧭 探索」标记；点开算一次反馈，预算用完即停，不隐藏任何内容。
- **视频速览**：抽取标题 / 简介首句 / 分P / 热评高频词 / 标签，生成最多 4 条要点，标签写明「不是语音转写」。
- **画面类型分类**：抽 3 帧降采样到 160×90，计算饱和、色彩丰富度、边缘密度、平铺度、肤色占比、帧间运动，多帧投票给出「动画 / 实拍 / 游戏 / 图文演示 / 静止画面」。
- 设置页新增「🧠 本地洞察」页签：评论过滤开关与阈值、速览与画面类型开关、探索比例、已申诉样本列表与清空。

### 变更
- `manifest.json` 的 content_scripts 增加 `ml/insight.js`（顺序在 content.js 之前）。
- 设置新增 `insight{commentGuard,spamFoldAt,explore,summary,frameType}` 与 `exploreStats`（后者整份替换，避免点击数只增不减）。

### 修复
- 纯表情评论在饱和打分下分数偏低、折不掉的边界情况（符号规则补 emoji 区间，纯符号权重提高）。
- 没有前一帧时不再判「静止画面」（单帧无法判断运动）。

### 测试
- `tests/optimizer-test.js` 163 → **169 项**（新增 6 项：默认值兜底、探索预算、相似推荐排除自己、评论折叠与申诉、速览卡渲染、设置页结构与夹取）。
- 新增 `ml/insight-test.js`：**17 项全过**（评论打分 7 项、速览 4 项、画面分类 5 项、导出契约 1 项）。

- 修复：带语言前缀的地址（`/zh-Hans/video/...`）被当成非视频页，导致标签/翻译/洞察卡/评论过滤全部静默不生效——判断页面前先剥掉语言前缀。
- 修复：评论区文本提取把 shadow DOM 里的 `<style>` 内容当成评论正文，导致打分恒为 0、永远不折叠。
- 修复：相似推荐参数顺序写错（`k` 与 `opts` 对调），结果恒为空列表。
- 修复：相似列表会显示 0% 的无关条目，现在低于阈值就不显示。
- 修复：折叠提示里的按钮在浅色背景上对比度过低，看不清「展开 / 不是广告」。

## v1.8.2

### 新增
- **兴趣词条可手动删除 / 改名 / 新增**：设置页「🎯 兴趣聚类」里每个簇的词条现在都是可操作的芯片——点词条改名，点 × 删掉，点 ＋ 给这一类补一个。编辑结果按「簇签名」（原始 top-3 代表词）保存，重新训练后只要主题没变就还认得，主题变了会自动失效，不会串到别的簇上。
- **推送词条面板**：所有簇词条 + 你自己加的词条汇总成一份「推送依据」。卡片标题/官方 tag/分区里出现其中任意一个词，就直接打上 `🎯 词条名` 标记，不再只看聚类分。删空的簇不参与推送。
- 推送匹配是子串匹配、不分大小写；单字词条自动忽略（误命中太多）。

### 变更
- 词条命中时徽标显示词条本身（`🎯 原神`），不再显示百分比——这时候的判断依据是"你在等这个词"，混着余弦值看反而糊涂。没编辑过词条的人仍然看到原来的 `🎯 兴趣 NN%`。
- 「推送词条」只对**用户动过**的词条抬分（1 个命中给 0.55 下限，每多 1 个 +0.1，封顶 0.9）。算法自己猜的词条本来就体现在簇相似度里，再给一次下限会把所有卡片都推过阈值。

### 修复
- 改词条后首页立刻重跑，不用刷新（`interestEdits` / `interestExtra` 进入 storage 变更比对，词条集合变化时清空打分缓存）。
- 设置页保存词条只提交这两个字段，不再把整份设置（可能过期的快照）盖回去。
- 后台对 `interestEdits` / `interestExtra` 做形状清洗：非对象回退 `{}`、每簇最多 40 个词条、单词条 ≤30 字、去空白去重、丢掉非字符串。

### 测试
- 新增 10 项（`tests/optimizer-test.js` 153 → **163 项全过**）：用户词条命中就打词条徽标、编辑后的簇词条生效、删空后不再推送且缓存失效、没编辑时保持百分比徽标、推送清单内容、后台存取与脏值归一、删空不被合并语义补回、设置页芯片与推送区结构。
- `ml/interest-ml-test.js` 新增 3 项（19 → **22 项全过**）：按签名编辑与删空语义、推送词条去重与来源、词条下限只抬不压且忽略单字词条。

# 更新日志

## v3.6.2 — CC 中译移入视频操作栏（去悬浮）

- `subtitle-dual.js`：CC 切换按钮从播放器控制栏/浮动胶囊改为 `#arc_toolbar_report` 内的 `.video-toolbar-left-item.biliopt-sub-cc-tool`，与「读视频」并排放在「分享」右侧；`insertCcToolbar()` 负责创建与重绘补回，`insertReadToolbar()` 会同时确保两个按钮存在。
- 移除 CC 的浮动兜底：`insertFloating()` 只重试操作栏插入；`insertIntoBar()` 会清掉旧版 `.biliopt-sub-toggle` 浮层按钮，不再出现横跨页面的「CC 中译」长条。
- `content.css`：新增 `.biliopt-sub-cc-tool` / `.biliopt-sub-cc-label` 样式，沿用站内操作栏图标 + 小字布局与 hover 色。

## v3.6.0 — 人工读取B站视频 + 非中文自动双语字幕

- **人工读取B站视频**：播放栏新增「读视频」按钮，浮动面板新增「📖 人工读视频」与「📂 导入字幕」（支持 `.srt / .vtt / .ass / .bcc / .json / .lrc`）。
- **修复直读与隔离世界 cid 解析**：`resolveVideoIds` 通过页面 HTML / `pagelist` / `view` / `pgc` 接口解析真实 `cid`；`bootstrap()` 不再因默认 `asr` 模式跳过 B 站 CC 字幕（WBI + 无签名双路径，走后台代拉规避 `hdslb.com` CORS）；修复 `startAsrViaUrl()` 未填充 `state.merged` 导致字幕不渲染的问题；切换视频时自动重置旧状态。
- **非中文自动双语显示**：新增 `isChineseText` / `detectCuesLanguage`（正确区分含汉字的日文假名、韩文与中文），非中文 CC / ASR / 导入字幕自动翻译为简体中文，在画面底部以「中译 + 原文」双语对照显示；中文视频不重复显示两行。
- 后台 `translateText` 同步修正：含日文假名/韩文谚文的文本即使汉字占比 > 50% 也会正常翻译。

## v3.5.1 — 直读字幕缓存 + GPU 参数

- 直读音轨结果按 `bvid+cid` 缓存到 `localStorage`（`biliopt.asr.<bvid>.<cid>`，保留最近 6 个视频）：重看/刷新后瞬间出字幕，角标显示 `AI·直读(缓存)`。
- 服务端 `asr-server.py` 新增 `--device` / `--compute_type` 参数（环境变量 `ASR_DEVICE` / `ASR_COMPUTE`）。实测本机 70 分钟音频：CPU base int8 = 277 s / 1409 条；CUDA small int8_float16 = 551 s / 1190 条，故默认仍用 CPU base。
## v3.5.0 — AI 轨空态显示状态而不是只有角标

- 没有 cue 时不再只剩一个「AI」角标：`render()` 对 AI 轨补三种状态 —— 识别中显示「识别中… Ns（整段音频，长视频需几分钟）」、失败显示具体原因、已加载但当前时段无台词显示「此段无台词」、无数据「没有识别到字幕」。
- `startAsr()` / `startAsrViaUrl()` 记录 `asr.t0`，等待秒数实时刷新（tick 每帧调用 render）。
## v3.4.9 — 直读音轨：服务不可达时给可执行提示

- 服务不可达时不再退化成「音轨为空」：`startAsrViaUrl()` 的 fetch 单独 try，网络层失败直接写 `ASR 服务未启动（http://127.0.0.1:8091）——先跑 start-asr.ps1`，不再回落到抓流掩盖真实原因。
- 新增 `D:\.dsh\bin\start-asr.ps1`（幂等）：先探 `/v1/health`，已在跑返回 `already-up`；占端口的旧进程自动清理；`starting` 后最多等 90s 到 `ready`。
## v3.4.8 — 直读视频音轨做字幕

- AI 轨新增**直读音轨**路径（默认首选）：扩展用 `x/player/wbi/playurl` 取 DASH 音轨直链，把 URL 交给本机 `POST /v1/transcribe-url`，服务端 ffmpeg 带 `Referer: https://www.bilibili.com/` 拉流 → whisper 整段识别 → 真实时间轴一次渲染。
- 好处：不再依赖 `video.captureStream()`（MSE 下常拿到无音轨流），也没有 12s 切片 + 实时延迟；10 分钟视频一次请求出全部字幕。
- 失败自动回落：直链取不到（付费/DRM）或服务报错 → 提示原因并退回 `captureStream` 抓流路径。
- 角标显示 `AI·直读`；`dataset.bilioptAsr` 里 `via` 会是 `url`。
- 服务端同步加 `/v1/transcribe-url`、根路径健康信息，并过滤掉纯音乐时模型复读 `initial_prompt` 的幻觉段。
## v3.4.7 — 取音轨重试 + WebAudio 旁路

- 取音轨改成三级：`video.captureStream()` 每 1s 重试（最多 10 次）→ 仍为空则用 WebAudio `createMediaElementSource → MediaStreamDestination` 旁路（muted 元素也能取到，源节点在音量之前）→ 都不行给出可读原因（静音 / 静音标签页 / DRM）。
- 角标区分取音方式：`AI·语音` = captureStream，`AI·语音(旁路)` = WebAudio。
- 人工轨为空时不再干等：提示「这个视频没有 CC 字幕；点 CC 切到 AI·语音」。
- 新增 `asr.via` 字段并写进 `dataset.bilioptAsr`，便于判断走的是哪条采集路径。
## v3.4.6 — 字幕状态可观测

- `dataset` 新增四个字段供页面控制台读取：`bilioptSdMode`（off/human/ai/both）、`bilioptSdCues`（已渲染字幕条数）、`bilioptAsr`（running posted=N ok=M / stopped）、`bilioptSdErr`（最近的错误文本）。
- 在 `applyMode`、ASR 启动、每次 POST 成功/失败处都会刷新，方便一眼判断是「没开模式」「音轨取不到」「识别没返回」还是「返回了但没渲染」。
## v3.4.5 — 修 log is not defined

- 修 `watchdog-error: log is not defined`：`__bilioptSubtitleDeps` 里的 `log` 与 `wbiSigned` 改为 typeof 守卫 + try/catch 取值，取不到时回落 `console.log` / `null`，不再让整个字幕模块初始化失败。
- 这是 3.4.4 看门狗暴露出来的真 bug（旧路径下 `initVideoPage()` 也会在这一行抛错，等于字幕功能从未成功启动过）。
## v3.4.4 — 字幕模块独立看门狗

- 新增独立看门狗 `subtitleWatchdog()`：加载 1.2s 后自起，只在 `/video/BV...` 路径上工作，按钮不在就调 `initSubtitleDual()`，每 2.5s 重试、共 20 次。
- 失败不再静默：`dataset.bilioptSd` 写成 `called|no-btn@N` 或 `watchdog-error:<msg>`，控制台一眼看到卡在哪一步。
- `initSubtitleDual()` 的幂等守卫从「同 bvid:cid 只跑一次」改为「同 bvid:cid 且按钮存在才跳过」，早失败不会永久锁死。
## v3.4.3 — 自检锚点（跨 world 可读）

- `document.documentElement.dataset.bilioptVer`：content script 一加载就写版本号，页面控制台可读（不再被 isolated world 挡住）。
- `dataset.bilioptSd` 记录字幕模块状态：`module-missing` / `inited:<mode>` / `init-error:<msg>`，三条分支一眼定位是「文件没加载」「模式没进」「初始化抛错」。
- 仅加探测，不改行为；测试仍 231 项全过。
## v3.4.2 — 按钮锚到视频矩形

- 浮动按钮不再依赖播放器 class：直接读 `document.querySelector('video').getBoundingClientRect()`，定位到视频右下角（`right-96px`、`bottom-44px`），B站改 DOM 结构也不受影响。
- 跟随 `resize` / `scroll` / `fullscreenchange` 重算位置，并每 2s 校正一次（剧场模式、网页全屏都会变）。
- 连 `<video>` 都没渲染时，退到视口右下角（`innerWidth-108`、`innerHeight-96`），保证视频页一定有入口。
## v3.4.1 — CC 按钮一定能出现

- CC 按钮改成三段式注入：先插 `.bpx-player-control-bottom-right`（与站内按钮同排）→ 控制栏还没挂载就每 500ms 重试 → 8 次（4s）后同时在播放器右下角插浮动按钮 `.biliopt-sub-toggle--float`，20 次（10s）再兜一次，40 次后停止。
- 加 `MutationObserver` 盯 `.bpx-player-container`：全屏切换、剧场模式、换 P 时控制栏会被整体重渲染，观察器负责把按钮补回去。
- 浮动按钮自带深底青字样式，`position:absolute; right:12px; bottom:58px`，不挡弹幕开关。
## v3.4.0 — 字幕双轨 AI 轨改读视频声音

- AI 轨新增**语音识别**来源：不再依赖 CC 字幕，直接读 `video.captureStream()` 的音轨，`MediaRecorder` 每 12 秒切一段（32kbps opus），POST 到本机 `http://127.0.0.1:8091/v1/audio/transcriptions`，把返回的 `segments` 按窗口偏移累加成字幕。
- 新增纯函数 `shiftSegments(segs, offset)` / `appendAsrCues(cues)`；语音轨 `human` 始终为空，角标显示「AI·语音」，人工行隐藏。
- 设置项：`subtitleAiSource`（`asr` / `translate`，默认 `asr`）、`asrUrl`（默认 `http://127.0.0.1:8091`），在「翻译」页可改；`manifest.host_permissions` 增加 `http://127.0.0.1:8091/*`。
- 关字幕时停止切片（`stopAsr`），换视频重新开播时清空旧 cue，避免上一集的句子串进来。
- 配套服务：`~/.dsh/bin/asr-server.py`（faster-whisper CPU int8 + ffmpeg 解码，绕开 PyAV 版本坑）+ `~/.dsh/bin/start-asr.ps1`（幂等启动，状态 JSON）。实测中文合成音：「今天的字幕是自动生成的,这是一段测试语音。」用时 0.82s / 5 秒音频。
## v3.3.2 — 字幕数据懒加载

- 字幕数据改**懒加载**：默认 `off` 时不请求 `/x/player/wbi/v2`、不拉弹幕 XML（dm 动辄几百 KB）；第一次把按钮切到非 `off` 才真正取数据。
## v3.3.1 — 无 CC 时退到弹幕轨

- 没 CC 字幕时不再空转：退到**弹幕轨**——拉 `x/v1/dm/list.so?oid=<cid>` 的 XML，按 5 秒分桶、每桶取出现次数最多且像句子的一条，AI 行标为 `AI·弹幕`，人工行提示「本视频无 CC 字幕，弹幕轨兜底」。
- 过滤纯数字/纯标点/纯情绪（哈/前排/打卡/来了）与超长弹幕，避免整屏都是「111」。
- 弹幕解析与分桶是纯函数（`parseDanmakuXml` / `buildDanmakuCues`），新增 2 项测试，总测试 226 → 228。
## v3.3.0 — 字幕双轨（人工 / AI）

- 视频页新增「字幕双轨」：人工轨取 B 站 CC（`/x/player/wbi/v2` → `subtitle.subtitles[]` → `subtitle_url` 的 `body[]`），AI 轨把每条字幕送去翻译通道，两行叠在播放器底部。
- 控制栏按钮 `CC 字幕关 / 人工 / AI / 双轨` 循环切换，模式写进设置（`subtitleDualMode`），下次进视频页沿用。
- 时间轴同步用 `requestVideoFrameCallback`（不支持时退到 120ms 定时器），只渲染当前一条，不预生成 DOM。
- 译文按视频缓存（`biliopt.sub.<bvid>.<cid>.<target>`，30 条一批翻译），二次进入不再重复请求。
- 纯函数抽到 `subtitle-dual.js`（解析/选轨/二分/合并/模式循环），新增 6 项测试，总测试 220 → 226。
## v3.2.0 — 对齐 WorkBuddy 2.2.1：翻译缓存防抖与簇 id 校验

- **翻译缓存改防抖冲刷**：`background.js` 新增 `scheduleTranslateCacheFlush()` / `flushTranslateCacheNow()`（`cacheDirty` + 300ms 定时 + Promise 链串行化）。此前每条翻译都 `storage.session.get + set` 全量重写，弹幕批量时几十次序列化互相覆盖；`translateMany()` 结束时统一冲刷一次。
- **簇 id 校验**：`content.js` 新增 `isValidClusterId()`（非负数字或 `custom:<1-40 字>`），`takeExploreSlot` 之前先校验，避免 `String(null)==='null'` 这类脏值占掉探索位、写进 `exploreStats`。
- 测试 217 → 220（新增三条：防抖函数存在且 translateText 不再逐条写、translateMany 收尾冲刷、簇 id 校验覆盖 takeExploreSlot）。
## v3.1.7 — 点踩上报补 track_id

- 问：「点踩能不能和 B站 通信」。答：默认只在本地记；打开设置里那颗 `dislikeSyncServer` 开关后会上报，但**之前一直缺 `track_id`**，服务端一律回 `{"code":-400,"message":"请求错误"}`。
- `track_id` 只写在页面 HTML 的内联 `<script>` 里（`__INITIAL_STATE__` 那种），内容脚本在隔离世界读不到 `window.__INITIAL_STATE__`，所以加 `biliTrackId()`：从 `document.documentElement.innerHTML` 正则抓一次并缓存，填进 POST 的 `track_id` 字段。
- 上报结果（成功 / `-400 请求错误`）本来就通过 toast 与按钮 `title` 显示，这次不用改交互；看的就是那一行。
- 测试 216 → 217。
## v3.1.6 — 列表被重渲染吃掉后自动补回

- 现象：第一次点击头像列表闪一下就没了，第二次打开完全不显示。原因两条——B站 的 Vue 会重渲染浮层内部（把我们 append 的节点清掉），而旧的 `popupFilled` WeakSet 已经把那个根标记成「已补过」，所以不再重试。
- 改法一：`popupCache`（mid → 投稿，5 分钟）——命中就直接渲染，不再请求接口。
- 改法二：`watchPopupRoot(root)` 挂一个 MutationObserver，节点被清掉后 120ms 内用缓存补回；根节点被销毁则自动断开。
- 改法三：`popupBusy` 只防并发请求，且所有失败分支都会释放，不会把某个根永久卡住。
- 测试 215 → 216。
## v3.1.5 — 只认 B站 自己的浮层

- 3.1.4 只排除了自己的 `.biliopt-*`，而 HDR 增强器的面板（`.bilibili-8k-hdr-panel`、`#bili8k-options-overlay`、`.dv-toast`、`.floating-picker-btn`）同样是 `position: fixed` 高层级浮层，于是也被塞了一份列表。
- 现在排除表扩到 `[class*="bili8k"] / [id*="bili8k"] / [class*="8k-hdr"]`，并加了一条更本质的判定：**浮层里必须含 `img[src*="hdslb.com" | "biliimg.com"]` 或 `a[href*="space.bilibili.com/"]`** 才认定为 B站 自己的浮层——别的扩展框再也不会中招。
- 测试 214 → 215。
## v3.1.4 — 不再动自己的面板，改抓点击头像的卡片

- 上一版把所有可见浮层都当成目标，连插件自己的「优化助手」面板也被塞了一份列表——已排除：`visibleFloatLayers()` 与候选根都会跳过 `.biliopt-panel / .biliopt-card / [data-biliopt-ignore] / [class*="biliopt"]`。
- 新增点击触发：`click`（捕获）命中 `space.bilibili.com/<mid>` 链接后，在 500ms 与 1200ms 各扫一次可见浮层——「点一下头像才出现」的卡片也能补上。
- 真正的目标只剩站内浮层：点开头像的资料卡、右侧资料面板。
- 测试 213 → 214。
## v3.1.3 — 每张悬浮卡都补

- 之前只给「锚点所在的那个浮层」补列表，所以侧边资料卡有、头像悬浮小卡没有。
- 现在悬停到 `space.bilibili.com/<mid>` 链接时，会枚举当前**所有可见浮层**（`position: fixed|absolute`、`z-index ≥ 50`、宽 160–900、高 90–1100、不是 header/nav），逐个补；`mid` 直接从锚点 href 解析并传进去，不再依赖卡片内部的链接。
- 每张卡各自缓存（`WeakSet`），互不影响；站内自己渲染出视频的卡仍然跳过。
- 测试 212 → 213。
## v3.1.2 — 修 WBI 字段名（sub_url）

- 真因：`wbiKey()` 只读 `wbi_img.sub_key_url`，而 B站 现在（含未登录 `-101`）返回的第二个字段叫 **`sub_url`** → 取不到就返回空串，于是永远走到「取不到 WBI 密钥（可能未登录）」。
- 改 `const sub = img && (img.sub_key_url || img.sub_url);`，两种命名都认；缺字段仍返回空串，不拼半截 key。
- 失败提示改为带接口原文：`接口返回 -101（账号未登录），放弃`，下次一看就知道卡在哪一步。
- 依据：在本机真实浏览器上下文里直读 nav，未登录返回 `{"code":-101,"wbi_img":{"img_url":…,"sub_url":…}}`（`keys:["img_url","sub_url"]`）。
- 测试 211 → 212。
## v3.1.1 — 靠锚点找小窗，不再靠类名

- 上一版按类名找浮层（`[class*="popover"]` 等），你的页面上一条都没命中——所以连提示行都没有。
- 改成**靠锚点识别**：捕获阶段监听 `mouseover`，用 `composedPath()` 找出指向 `space.bilibili.com/<mid>` 的链接（兼容 shadow DOM），再由 `floatingRootOf()` 向上找「脱离文档流且 `z-index ≥ 50`」的最高祖先当浮层根。
- 排除误伤：`header / #biliMainHeader / .bili-header / nav`，以及宽 <160、高 <90、宽 >900、高 >1100 的容器一律不算小窗。
- 识别成功后会立刻写一行 `小窗补列表：查找中… mid=…`，成功则换成 4 条投稿；失败写具体原因。
- 测试 210 → 211。
## v3.1.0 — 小窗兜底自述失败原因

- 兜底流程全部自述：无论成败，浮层里都会多一行灰字说明，不再需要开控制台。
  - `小窗补列表：查找中… mid=…` → `小窗补列表：取不到 WBI 密钥（可能未登录），放弃`
  - `小窗补列表：接口返回 -799 请求过于频繁，请稍后再试`
  - `小窗补列表：接口 0 条（该 UP 可能没有公开投稿）`
  - `小窗补列表：请求异常 …`
  - 成功时提示行自动移除，换成 4 条投稿。
- 控制台同步打 `[B站优化助手][popup] resp {"code":0,…}`，便于对照。
- 测试 209 → 210。
## v3.0.9 — 小窗空列表兜底

- 新增 `fillPopupVideos()` / `watchPopups()`：浮层出现 800ms 后若**一条 `a[href*="/video/"]` 都没有**，用 `wbiSigned('/x/space/wbi/arc/search', {mid, ps:4, pn:1, order:'pubdate', platform:'web'})` 拉他的投稿，渲染成 `.biliopt-popup-videos`（封面 88×55 + 两行标题 + 时长），最多 4 条。
- 只补空、不覆盖：一旦站内自己渲染出视频链接就立刻退出；补出来的容器带 `data-biliopt-ignore="1"`，`processFeed`/打标会跳过它。
- 适用所有页面（独立 observer，挂在 `init()` 之后），因为 UP 悬浮小窗在视频页、首页、搜索页都会出现。
- 测试 208 → 209。
## v3.0.8 — 浮层卡片不打标

- `processCard()` 开头直接跳过浮层卡片（`inHoverPanel(card) || inFloatingLayer(card)`）：此前虽然 `processFeed` 不再枚举浮层链接，但 MutationObserver 仍会把浮层里新增的卡片送进来，插上 `.biliopt-video-tag` 之后封面容器被挤掉，缩图就是空白。
- 测试 207 → 208。
## v3.0.7 — 不再往悬浮小窗里插节点

- 新增 `pickAnchor(selector)`：`querySelectorAll` 逐个筛掉浮层节点（`inHoverPanel` 类名 + `inFloatingLayer` 几何），只把节点插进页面主体的锚点；查不到（或整页只有浮层里那一个）时回落到 `querySelector`，功能不会整体失效。
- UID 胶囊、IP 属地胶囊、`解析` 按钮的锚点全部改走 `pickAnchor`，不再往 Vue 托管的悬浮小窗里插节点。推测这正是 B站控制台里 `Cannot read properties of undefined (reading 'style')` 的来源——它一抛错，浮层自己的「他的视频」也渲染不出来。
- 测试 206 → 207（新增 pickAnchor 约束用例）。
## v3.0.6 — 再兜一层：body 级浮层一律不参与过滤

- 新增 `inFloatingLayer(el)`：从元素向上 12 层内，若有「直接挂在 `body` 下 + `position: fixed|absolute` + `z-index ≥ 100`」的容器，就认定是浮层，`processFeed()` 直接跳过。不依赖具体类名，B 站换类名也不会再误伤。
- `__bilioptDebug()` 增加「浮层」「容器」两列；新增 `__bilioptPopupAudit()`，专门列出浮层里被隐藏的条目及其祖先链路。
- 测试 205 → 206（原 v3.0.5 用例改为兼容组合条件，并断言 `hideCard` 里的兜底）。

## v3.0.5 — UP 主悬浮小窗不再被过滤

- 根因：`processFeed()` 以页面上所有 `a[href*="/video/"]` 为入口枚举卡片，UP 主头像的悬浮小窗（B站的 `v-popover` 浮层）里也有视频链接，于是被当成推荐卡处理，命中了黑名单/屏蔽词/标签规则就被 `display:none` 掉——小窗里「他的视频」整片空白。
- 新增 `HOVER_PANEL_SELECTOR` + `inHoverPanel(el)`：覆盖 `v-popover / v-popover-wrap / v-popover-content / [class*="popover"] / [data-popper-placement] / user-profile / avatar-card`。
- `processFeed()` 逐链接跳过浮层内元素；`hideCard()` 再兜一层，浮层里的条目永不被隐藏。
- 新增回归用例（206 项）。

## v3.0.2 — 手动簇词条补齐权重

- 手动兴趣簇的词条**始终显示权重**：查不到行为统计时回落 0.5 基线（此前 `weights[key]` 未命中就不输出数字，于是「二阶堂希罗」这类新词只剩一个裸词）。
- 查表键统一 `trim().toLowerCase()`，和 `normTerm` 一致；`学到的簇` 的 `chipHTML` 在权重缺失时也补 `0.500`，不再出现“有的有数字、有的没有”。
- 顺手修 `options.html` 里三处写死的深色内联样式（`background:#1b2029` / `border:#2e3542` / `color:#e8ecf3`）——手动簇名、簇词条、推送词条输入框在亮色主题下一直是黑方块，现在跟随主题变白底深字。
- 新增回归用例，测试 204 → 205。
## v3.0.1 — 目标语言下拉框去掉黑底

- 「目标语言」下拉框仍是黑块：`.tab-panel .row select`（0,2,1）特异性高于亮色主题的 `body select`（0,0,2），把 `background:#1a1f28` 一路压了过来。
- 改为 `body .tab-panel .row select` 覆盖：白底 + 浅描边 + 深字 `#12463c`，`appearance:none` 配自绘绿色箭头，`option` 同步白底深字。
## v3.0.0 — 黑名单条目改为浅色（全站不再有深色残留）

- 黑名单列表条目 `.black-item` 一直是深色主题的 `background:#242a35`，亮色主题从没覆盖过，所以整行看起来是黑块。
- 改为浅色玻璃行：`background rgba(255,255,255,.68)` + `border rgba(16,90,75,.14)`；昵称 `#0f8a6e`、UID `#6aa597`、来源胶囊 `#1aa88a`、删除按钮 `#e08aaa`。
## v2.9.9 — 词条里不再有黑色

- 真正的「黑」是词条里的权重输入框：`.chip input.w` 一直是深色主题的 `background:#1a1f28`（近黑胶囊），亮色主题从没覆盖过它。
- 改为浅色胶囊：`background rgba(255,255,255,.92)`、浅色描边，数字用同色系中亮色（通用 `#0f8a6e`、喜欢 `#d9548a`、不喜欢 `#d15b5b`、手动簇 `#6b57d6`）。
- 词条文字与 `×` 同步换成同色系的浅/中亮色，词条内不再有黑色；边框与底色维持原样（`rgba(255,255,255,.78)` / `rgba(251,114,153,.13)` / `rgba(255,92,92,.12)`）。
## v2.9.8 — 词条用浅色，说明文字用深色

- 词条（黑名单 / 喜欢的标签 / 不喜欢的标签 / 簇词条）改成**浅色文字**：底为着色玻璃（`rgba(9,78,66,.82)`、喜欢 `rgba(206,62,108,.84)`、不喜欢 `rgba(188,60,60,.84)`），文字 `#eafff8`，权重数字 `#b6ffe6`，不再用接近黑的深绿。
- 三张标签卡（❤ 喜欢的标签 / 🚫 不喜欢的标签 / 🙈 不感兴趣学习）的标题与说明改**中性深墨色**（`#17251f` / `#3c4a44`），与彩色词条明确区分，也不再是浅色或白色。
- 顺带修掉亮色主题遗留问题：`body .tab-panel .row` 曾被刷成 `#ffffff`，导致「标记阈值」「在封面右上角标记」等行标签在浅色玻璃上几乎不可见；一并改为 `#17251f`。
## v2.9.7 — 去掉彩虹两端的黑边

- 根因：光束素材两端（光谱的红端/紫端与尖端）在 `|side|→1` 处颜色趋近 0，但 alpha 仍 >0，于是叠加出两条近黑的细边。
- 修法：素材重新导出为「白底混色」——先算纯色相 `hue = spec / max(spec)`，再按强度在白与色相之间插值（暗端 → 白），alpha 改由颜色强度驱动并加两侧羽化 + 尖端淡出。
- 量化：可见像素的最低亮度 **30 → 197**（0–255），纯黑边消失；尺寸仍是 340×250、贴住右下边界。
## v2.9.6 — 更小、底端贴边

- 尺寸 520×383 → **340×250**（再缩约 0.65×），`right:-14px`、`bottom:0`——光束底端与页面下边界贴合，不再悬空。
- 遮罩改为横向渐隐 `linear-gradient(84deg, transparent 0%, rgba(0,0,0,.45) 34%, #000 56%)`，只保留右侧那一段，避免左端扫到卡片。
- `opacity .62`、`blur(2.2px) saturate(90%)`，与 2.9.5 的柔和度一致。
## v2.9.5 — 彩虹再柔一档

- 尺寸保持 520×383 不变，只压色彩冲击：`opacity .74 → .58`、`saturate 112% → 86%`、`blur 1.8px → 2.6px`。
- 观感从「一小束彩虹」降为「角落一层极淡的彩色光晕」。
## v2.9.4 — 小光束找回一点颜色

- 缩小到 520×383 后色相被洗得太淡，回调一档：`opacity .74`、`saturate(112%)`、`blur(1.8px)`——尺寸不变，仍停在右下角。
## v2.9.3 — 彩虹光束缩小

- 光束尺寸从 760×560 缩到 **520×383**（约 0.68 倍），右下锚点同步内收（`right:-46px; bottom:-6px`），观感上「退远」了一档。
- `opacity .66`、`blur(2px) saturate(92%)`，与 2.9.2 的柔和度一致。
## v2.9.2 — 彩虹光束柔和化

- 光束素材重新导出：饱和度 0.80、alpha 0.72、RGB 再柔化 3px、alpha 再柔化 5px，去掉了霓虹感。
- CSS 层再压一档：`opacity .68`、`filter: blur(2.4px) saturate(92%)`，让它读作「一束透进来的光」而不是装饰色块。
## v2.9.1 — 彩虹改为从下向右射出

- 光束方向改为**从下边界向右上方射出**：底端中心在画面宽度 40% 处（宽 250px），顶端收在右边界外（10px），锥体朝右上。
- 位图重渲染（760×560），落位右下角 `right:-90px; bottom:-14px`，只与「全部黑名单」卡片右下角轻微交叠。
- 保留两级泛光、颗粒与边缘 alpha 柔化；`mask` 从左侧淡入，避免硬边。
## v2.9.0 — 背景改用写实素材（竹林照片 + 物理渲染光束）

- 背景素材全面换成**真实照片/物理渲染**，不再用手绘 SVG：
  - 左右边界：Wikimedia 公共领域竹林照片（`Close-up of bamboo stalks and leaves`）裁切后去饱和→绿色单色→高斯柔焦（5.5px），横向/纵向双向渐隐，只贴在左右边界（各 620px 宽），中间留白。
  - 彩虹：Python + NumPy 按体积光模型渲染的位图——锥形光束（底部 320px 宽 → 顶端 8px，即“下大上小”）、7 段光谱叠加并做饱和度拉伸、白色核心、两级泛光（2.5px + 26px）、颗粒噪声、边缘 alpha 柔化（9px）。
- 构图：光束落在右下角、由下向上发散；`mask` 让它向画面内侧自然消散，不压卡片。
- 打包：`build.ps1` 的子目录白名单加入 `assets`，素材随包走。
## v2.8.5 — 彩虹光束改成透视锥形（近大远小 / 体积光）

- 光束改为**透视锥形**：消失点移到画布外左上角（-160, -90），近端点宽 130px、远端 8px，形成「近大远小」。
- 体积感：5 层光谱楔形（每层角度偏移 0.7°）+ 白核双段线（远细 2px / 近粗 6px）+ 130 颗星点（半径与透明度随距离线性放大，0.3 → 3.8px）。
- 亮度按距离衰减（远端 0 → 近端 1 的遮罩），亮部集中在右下角；`saturate(148%)`、`opacity .93`。
## v2.8.4 — 彩虹改成斜向光束（参考图效果）

- 彩虹从「同心圆弧」改成**斜向光束**：`rotate(-34°)` 的光谱矩形（红→橙→黄→绿→青→蓝→紫，两端透明收边）+ 白光核心椭圆 + 40 颗星点，各自 `feGaussianBlur`（13 / 5 / 1.6）。
- 用 `radial-gradient(circle at 100% 100%, #000 34%, transparent 82%)` 做角落渐隐遮罩，光束只停留在右下角，不再糊到卡片上。
- 亮度/饱和：`opacity .9`、`saturate(142%) contrast(1.03)`，贴近参考图的通透感。
## v2.8.3 — 侧边模糊竹影 + 右下角彩虹折射

- 新增 SVG 竹影层：3 根竹竿（含竹节）、7 组竹叶，`feGaussianBlur 7`；左边缘一簇（330px 宽、`repeat-y`、`blur(2px)`、透明度 .5），右边缘再放一簇更小更淡的（260px）做呼应。
- 彩虹折射换成 **SVG 四分之一圆弧**（圆心钉在视口右下角，半径 120~210px、四色描边 18px、`feGaussianBlur 7`），元素 `position:fixed; right:0; bottom:0; 400×400`，弧带落在「最右 1/8 与下方 1/8 交界」的角落。
- 前几版完全没有彩虹的两个原因：`mix-blend-mode: screen` 在浅色背景上等于自隐；SVG data URI 里的 `#` 未编成 `%23` 会被当 fragment 截断。
## v2.8.2 — 装饰层换成真实 SVG（植物剪影 / 水面波 / 彩虹带）

- 之前那套「模糊植物投影」是 CSS 径向渐变，形状太抽象，看着像脏点。这次改用 **内联 SVG 数据 URI**：
  - 植物剪影：6 片椭圆叶片 + `feGaussianBlur stdDeviation=9`，深绿渐变（#0f8f60 → #0a5e43），固定在页面左右两侧留白处，26s 极缓慢漂移。
  - 水面波：两张 SVG 波浪路径（白 + 冰蓝渐变，blur 14），铺在内容底部。
  - 彩虹折射：底部 230px 斜向彩虹带（粉→薄荷→冰蓝→淡黄，blur 16、saturate 135），叠在波浪之上。
  - 彩色散景：留白处 5 个彩色柔光圆（绿/蓝/粉/橙）+ 8 个白色星点。
- 关键 bug：data URI 里 `#` 被当成 fragment 分隔符 → SVG 被截断、`background-image` 静默失效（表现就是「什么都没画出来」）。现在用 `urllib.parse.quote(safe="/:='<>?() ,.-%")`，**不含 `#`**，颜色一律 `%23`。
- 版式放宽到 `max-width:1120px`，让两侧留白有位置放装饰。
## v2.8.1 — 设置页改为明亮青绿玻璃（按参考图第二版）

- 底色改成**浅色**：浅绿主色 `#f0fff8` + 空灵蓝 `#e2f8ff` + 浅绿收尾，三团大径向渐变铺底。
- 模糊植物投影：左上三团绿色叶影（`#34c482 / #60e09e / #40d696`，`blur 44px`），右上青绿、右侧天蓝、左下薄荷。
- 彩色散射与高光光斑：一层 `body::after` 叠 7 个白色/彩色圆斑（`blur 30px`、`mix-blend-mode: screen`），底部 `conic-gradient` 彩虹折射。
- 底部装饰：190px 高波浪带（白 + 冰蓝 + 彩虹渐层，`blur 26px`）。
- 玻璃面板：亮玻璃 `rgba(255,255,255,.60) → rgba(236,255,250,.40) → rgba(214,246,255,.42)`，再叠左下薄荷 / 右上冰蓝两团内部染色，`blur(26px) saturate(180%) brightness(1.04)`，26px 圆角、1px 白描边、顶部内高光 + 底部内投影。
- 文字全部改深青系（`#08362f` / `#0b453b` / `#0c3f39`），主按钮薄荷→青渐变深色字，开关与滑杆同一渐变。
- 上一版深青底（2.8.0）保留在 CSS 里但被本版覆盖；只改观感。
## v2.8.0 — 设置页改为青绿液态玻璃（按参考图）

- 底色：深青主色（#0d3d47 → #0f4655 → #092e38）+ 空灵蓝辅助，左上叠两团模糊植物投影（绿 #46e6a0 / #6ef5b9，blur 52px），右上青色散射，右侧与底部高光光斑。
- 彩虹折射：`conic-gradient` + `blur(38px)` + `mix-blend-mode: screen`；底部加 210px 波浪/彩虹带作装饰。
- 玻璃面板：`backdrop-filter: blur(26px) saturate(175%)`，填充是「白 30% → 深青 34% → 更深青 42%」的渐变，1px 透明描边 + 顶部内高光 + 26px 圆角，阴影压深保证层次。
- 组件：主按钮薄荷渐变（#79f2c3 → #2fc8a3）+ 外发光；次按钮玻璃；开关/滑杆用薄荷到青的渐变并把已开启行的文字强制白色（之前被旧的深色规则压成近黑）；底部保存条整条改成薄荷玻璃。
- 布局仍是左右双栏（左导航 / 右内容），间距 16 / 22px，留白统一。
- 只改 `options.css` 观感，逻辑与 DOM 未动。
## v2.7.1 — 修复封面图「图片无法预览」

- 根因：恢复失效视频信息时给封面加了 `referrerpolicy="no-referrer"`。B 站图床校验 Referer，去掉后会 403，页面就渲染成「图片无法预览」占位。
- 现在不再改写封面的 referrer 策略（`applyRestoredInfo` 与「已失效」卡片都去掉了该属性），用浏览器默认策略。
- 新增回归：`content.js` 里不许出现 `setAttribute('referrerpolicy'` 或 `<img …referrerpolicy`（204 项）。
## v2.7.0 — 设置页换成浅绿 Liquid Glass（左右双栏）

- 背景：浅绿主色 + 空灵蓝辅助 + 彩虹渐变点缀，叠了模糊植物投影（四团绿色散射）、彩色散射与彩虹折射（conic + screen）。
- 布局改为左右双栏：左侧竖排导航（玻璃胶囊、active 渐变），右侧内容区；底部一条模糊彩虹带作装饰；间距统一 16 / 22px。
- 面板材质：`backdrop-filter: blur(22px) saturate(170%)` + 半透明白 + 1px 透明描边 + 顶部内高光 + 22px 圆角。
- 全部控件（开关、滑杆、输入、下拉、按钮、词条、簇卡片、统计块）都改成浅色玻璃，文字色改深绿系；`标记阈值 45%` 这类行内加粗数字恢复可见。
- 只改观感：DOM、类名、逻辑一行未动。
## v2.6.0 — 实验：把「不喜欢」同步到 B 站账号

- 设置页「主页优化」新增开关「实验：把『不喜欢』同步到 B 站账号」，**默认关闭**。
- 打开后点视频页「👎」：先按原来的方式记在本机，再调网页端反馈接口 `POST https://api.bilibili.com/x/web-interface/feedback/dislike`（`goto=av`、`id=aid`、`reason_id=1`、`csrf=bili_jct`，`credentials:'include'`）。成功时手机端也按账号减少同类推荐。
- 缺少 `bili_jct`（未登录）、拿不到 aid、接口报错时**只影响提示**：本机记录照旧，按钮 title 与控制台会写明 `code + message`。
- 已知风险：该接口是网页端首页卡片用的，视频页没有 `track_id`，B 站可能返回 `-400 请求错误`。若如此，这条通道不可用，需要在设置页关掉开关（本地功能不受影响）。

## v2.5.0 — 设置页科幻感（环境光 / 网格 / HUD 描边）

- **背景**：三层径向光（粉 + 蓝）+ 46px 网格（顶部渐隐）+ 缓慢漂移的极光层，不再是纯黑底。
- **卡片**：渐变描边（粉 → 蓝 → 透明）、右上角 HUD 短线、左侧竖向光条、内高光。
- **标题**：标题文字用白→粉→蓝的渐变裁切；卡片标题左侧色条带发光。
- **标签栏**：选中项外发光 + 内高光；统计数字改等宽字体并带粉色辉光。
- 只改样式，不改任何功能与设置键。

## v2.4.0 — 设置页内页打磨（开关 / 行 / 小节）

- **设置项行**：每条变成可悬停的高亮块（38px 高、圆角 10），行间用 1px 分隔线；说明文字统一 11.8px/1.75 行高、左侧与标题对齐。
- **开关**：所有勾选框从系统原生复选框改成 40×22 胶囊开关（未选用灰轨、选用粉色渐变 + 光晕，带 hover 与 focus 焦点环）——之前样式被基础规则覆盖，页面上显示的仍是系统方块。
- **小节**：卡片标题加左侧色条、统计格（`.stat`）改成渐变底 + 数字加大、`select` 与输入框统一描边与聚焦环。
- 只改样式，功能与设置键没有任何变化。

## v2.1.2 — 「本地洞察」页不再撑满整个窗口 + 探索比例写清楚

- 修复：`#tab-insight` 被插到了 `.container` 闭合标签之后，所以整页卡片铺满窗口宽度；现在和其它标签页一样收在 720px 里。
- 改进：「探索比例」的说明改成能直接读懂的算式——每 10 张卡留几张给冷门兴趣，0% / 50% 两端是什么效果。
- 测试：196 项（新增「所有 tab-panel 必须在 .container 内」的静态回归，防止以后再插到外面）。

## v2.1.1 — IP 属地不再把接口打成限流

- 修复：IP 属地查询失败后没有负缓存，每开一个视频页就打一次 `acc/info`，连续几次就被 B 站回 `-799 请求过于频繁`，之后整段时间都取不到属地。现在同一 mid 失败后 10 分钟内不再请求，并发查询合并成一次（single-flight）。
- 新增：控制台会打一行可复制的诊断——`[B站优化助手] IP 属地未取到：页面没有「IP属地」文本，接口 acc=-799 …`，用来判断是"页面没渲染"还是"接口被限"。
- 新增：WBI 签名端点失败时自动退回老端点 `x/space/acc/info`（不同登录态下能出的数据不一样）。
- 测试：195 项（新增"失败进负缓存"静态回归）。

## v2.1.0 — 作者 IP 属地（国内显示省级，境外显示国家）

### 新增
- 视频页 UP 主名字下方、空间页头部显示 `IP 上海` / `IP 日本` 这样的徽标（鼠标悬停看来源）。
- 数据来源两条：优先读页面里 B 站自己渲染的「IP属地：X」文本；读不到就用 WBI 签名调 `x/space/wbi/acc/info`，在返回 JSON 里找"值本身就是省级行政区/国家"的字段。
- 设置页「主页优化」新增开关「作者名旁显示 IP 属地」。

### 说明
- B 站只在登录状态提供该数据，未登录时接口返回 -799 / -403，此时不显示徽标，也不会编造地区。
- 国内固定显示省级行政区（北京 / 上海 / 广东 / 香港 …），境外显示国家（日本 / 美国 …）。

### 测试
- 新增 5 项：MD5 与标准向量一致（WBI 签名用）、省级/国家级归一化、只认"值即地区"的字段（昵称里的「上海人」不会误判）、页面文本识别、查不到不显示。

## v2.0.0 — 兴趣簇数不设上限 + 词条权重回来了（1.9.9 之后按语义化版本进位）

### 修复
- 学到的兴趣簇一直只有两个：`chooseK` 里写死了 `kmax=8`，且「每簇至少 5% 语料 + 0.004k 惩罚」把 k 一路压到 2。现在改成：
  - 簇数**不设硬上限**（上限只由「每簇至少 3 条」推出，语料越多能分越细）；
  - 复杂度惩罚降到 0.0015k，且分数接近时优先取**更大**的 k（宁可多分一类，也不把两拨内容糊一起）。
  - 实测：5 类语料 → 5 个簇，9 类 → 9 个，14 类 → 14 个（旧版最多 8，实际常常 2）。
- 词条后面的权重又看不见了：芯片只渲染了词本身（`chipHTML` 的第三个参数被丢掉，`editableTerms` 又只吐文本）。现在按原簇词表单独查权重并显示成蓝色小字（如 `动画 0.082`）；自己改名/新增的词没有权重，就不显示数字。

### 测试
- 新增：5 类语料分出 5 簇、14 类能超过旧上限 8、上限由「每簇 3 条」推得（禁回 `? 8 :`）、芯片必须渲染 `.chip-w`；合计 188 项（ML 25 项）。

## v1.9.9 — 「踩」改成站内原生样式

### 变更
- 「不喜欢」按钮从「👎 不喜欢」文字胶囊改成**和站内按钮同款**：位置移到「点赞」和「投币」之间，只有图标没有文字，尺寸/颜色/悬停都跟着站内 `.video-toolbar-item-icon` 走。
- 图标直接复用点赞路径做垂直镜像（`matrix(1 0 0 -1 0 31.671)`），所以粗细、圆角、光学重心和点赞完全一致。
- 点击后的反馈从改文案改成图标变红 1.6 秒（`--done` 态）。

### 测试
- 用例改成断言「插在点赞之后、投币之前」「按钮内无文字」「图标复用 video-toolbar-item-icon 且是镜像路径」；合计 187 项。

## v1.9.8 — 视频页补回「👎 不喜欢」按钮

### 新增
- B 站网页版早就把视频页工具栏的「踩 / 不感兴趣」收起来了（只剩赞、币、藏、分享）。本版在工具栏最左侧补一个 `👎 不喜欢` 按钮：
  - 点了记标题、学主题词、压 UP（复用现有的 `learnDislike` / `dislikeTopics` / `dislikeAuthors` 链路），按钮当场变 `👎 已记录`；
  - Console 会打 `不喜欢已记录: <标题> | 学到主题词: ...`；
  - 只影响本站推荐里的本地过滤，不改 B 站服务端的推荐（那需要它自己的反馈接口）。
- 标题读取会先剔除自己插入的控件文字（否则会把「🌐 译」这种按钮文字一起记进不喜欢列表）。
- 设置页「主页优化」新增开关「视频页补「👎 不喜欢」按钮」，默认开。

### 测试
- 新增 2 项：按钮能插进 `.video-toolbar-left` 且点击有反馈、开关关掉不插；合计 187 项。

## v1.9.7 — 活动页里的视频也能进学习库

### 修复
- `/festival/xxx?bvid=BV...` 这类活动页原来完全不被学习：视频号在查询串里，而所有取号逻辑都只读 `location.pathname`，拿到空 bvid，连 10 秒记录都没安排。
- 新增 `mediaIdFromUrl()`：路径里的 `/video/BV..`、`/bangumi/play/..` 与查询串里的 `?bvid=` `?aid=` 都认；新增 `isLearnablePage()`（普通视频页 / 番剧页 / 带号的活动页）。
- `route()` 的活动页分支除了原来学活动名，现在还会像视频页一样安排「看满 10 秒记语料」；`videoPageInterestInfo()` 与 `pageVideoInfo()` 的 bvid/aid 都改走新解析。

### 测试
- 新增 2 项：查询串取号（bvid / aid）与「无号的活动页不算可学」、活动页语料带 bvid 且 route 分支确实安排了记录；合计 185 项。

## v1.9.6 — 取帧不再拖动进度条

### 修复
- 视频刚打开时，进度条会先往后跳一段再退回原位。原因是速览卡取帧时把 `currentTime` 拖到 20% / 50% / 80% 再拖回来，播放器就跟着跳。
- 现在**完全不 seek**：播放中用 `requestVideoFrameCallback` 按真实播放抓 3 帧（间隔 ≥220ms，总预算 2.6s）；暂停时只抓当前这一帧，不再借用进度。

### 测试
- 新增静态回归「取样函数里不许出现 `currentTime =` / `seeked` / `play()`」，以及「只有一帧时不给运动结论」；合计 183 / 19 / 22 项。

## v1.9.5 — 只有 av 号的老视频也能跳

### 修复
- 相似列表里只有 `av` 号的老视频（没有 BV）之前拿不到链接，只能干看标题。现在按 `av` 号拼 `https://www.bilibili.com/video/av<数字>`，照样能点。
- 语料记录同时收 `bvid` 与 `aid`，后台去重键依次用 `bv:` / `av:` / 标题；卡片抽取（`extractCardInfo`）也会从 `/video/av<数字>` 地址里取 av。

### 测试
- 新增 3 项：`videoHrefOf` 的 av/BV/url 分支、av 条目渲染成链接、后台把只有 av 的语料落库（`key=av:170001`）；合计 182 / 18 / 22 项。

## v1.9.4 — 相似的视频可以直接点进去

### 新增
- 洞察卡「🔎 相似的视频」每一条都是链接：点开就是那条视频（`https://www.bilibili.com/video/<BV>`），新标签页打开。
- 「👤 相似的 UP」也带上链接，点了直达对方空间（`space.bilibili.com/<mid>`）。
- 没有 BV 号/链接的旧历史记录只显示文字，不给假链接。

### 测试
- 新增 1 项：相似视频/UP 渲染出可点链接（href 指向 video 页与空间页、文案保留百分比、`target=_blank`）；合计 179 / 18 / 22 项。

## v1.9.3 — 简介全文照抄

### 变更
- 速览里的「简介」不再只取首句（原来 `firstSentence(desc, 70)` 会把作者后半段话砍掉），改为**整段照抄**。
- 简介单独占一行 `📄 简介`：超过 180 字缩小到 11px，超过 600 字再降到 10px——只改字号，不截断。

### 测试
- 新增 3 项：简介全文保留、长度分级标记、卡片渲染出简介行并套上小字号类；合计 178 / 18 / 22 项。

## v1.9.2 — 修简介里的「展开更多」

### 修复
- 速览的「简介」把 B 站简介容器里的「展开更多 / 收起」按钮文字当成了正文（`#v_desc` 里混着 `.toggle-btn`）。
  现在优先取 `.basic-desc-info`，并对简介做一次清洗（去掉 展开更多 / 收起 / 展开 / 查看更多），**简介只留作者真正写的字**。

### 测试
- 新增 2 项：清洗函数、简介提取顺序（`.basic-desc-info` 必须排在 `#v_desc` 前）；合计 177 项。

## v1.9.1 — UID 显示

### 新增
- 视频页 UP 名下方显示 `UID 123456`，点击可复制到剪贴板。
- 用户空间页（`space.bilibili.com/<mid>`）头部也显示同一个 UID。
- 设置页「主页优化」新增开关「显示 UID」，关掉即移除所有 UID 标记（不用刷新）。

### 测试
- 新增 4 项：链接解析 mid、视频页插到作者名同层、关掉开关不插、空间页从地址栏取 mid。
- 合计 175 项（优化助手）/ 17 项（洞察）/ 22 项（兴趣聚类）。

## v1.8.1（2026-11-26）

### 修复
- **两个扩展的面板不再互相遮挡**：优化助手浮动面板默认改到左上角（画质增强器固定在右上），并且会在检测到增强器面板时自动挪到它左边；用户自己拖过的位置仍然优先。
- **首页"没有徽标"现在说得清了**：面板统计多显示「📄 扫描 N 张 / ✅ 命中 M」，命中为 0 时给一句"点开几个视频后会开始学习"。徽标为 0 曾经分不清是没匹配到还是功能没跑（真机上排查过：卡片确实都识别到了，只是那批推荐既不含番剧关键词也没命中标签）。
- 角标识别补上 `[class*="badge"]` / `[class*="corner"]`：新版首页把「番剧/独家」角标换了容器，「番剧优先」因此漏判。

### 测试
- `tests/optimizer-test.js` 149 项全过（版本号一致性断言已跟上 1.8.1）。

## v1.8.0

### 新增

- **🎯 兴趣聚类：本地机器学习，自动摸清你的兴趣版图**（用户要求"要有机器学习"）。
  - 插件把你看过/点开/点过喜欢的视频（标题 + 官方 tag + 分区 + UP）记成语料，存在本机 `chrome.storage.local`，默认上限 600 条、按 BV 号（番剧页按标题）去重；同一个视频看多次只留一条，但信号会升级（点开 < 看满 10 秒 < 喜欢），tag 取并集。
  - 本地跑一条真正的 ML 流水线：TF-IDF 文本向量化（中文 2/3-gram）→ 球面 k-means + k-means++ 多轮重启聚类 → **轮廓系数自动选簇数**（2–8，惩罚碎簇）→ c-TF-IDF 给簇起名 → 逻辑回归排序头（正样本=看过/喜欢，负样本=不感兴趣）修正排序。整个过程无网络请求、无第三方库、不上传任何数据。
  - 首页/推荐卡片右上角标 **「🎯 兴趣 NN%」**，悬停可看命中的簇名、匹配词、相似度与排序头打分。**只标记不隐藏**：藏内容交给黑名单/不喜欢/标题屏蔽这些有明确词表的规则，聚类不替你决定看不看。
  - 设置页新增 **「🎯 兴趣聚类」** 面板：语料条数、簇数、轮廓系数、排序头样本数、更新时间；每个簇的占比与 3 个代表词 + 示例视频；「立即重算」「清空语料」。
- 新增两个开关，语义分开：**提醒标记**（是否在卡片上标兴趣分）与**记录观看**（是否继续采集语料）。关掉记录后已有模型照常打分，只是不再学习。

### 修复

- 首页卡片只有标题+标签、没有官方 tag 缓存时，兴趣分会漏掉卡片自带的标签，导致同主题视频虚低到阈值以下、不打标。
- 「记录观看」关掉之后，采集其实没停（点开视频、看满 10 秒这两条路径各自不看开关）；同时它还会连带把打分一起关掉，和设置页"关掉只是不再采集"的说明不符。现在采集与打分彻底解耦。

### 测试

- 新增 21 项（合计 148 项全过）：ML 内核 19 项（分词/停用词/自动选 k/c-TF-IDF 命名/确定性/同主题分高于跨主题/可解释命中词/逻辑回归方向/序列化往返/语料不足拒绝/正负样本共同训练/同语料同模型/脏记录丢弃）+ 内容脚本接线 14 项 + 后台合并语义 7 项（去重 / 信号升级不降级 / 番剧页按标题去重 / tag 归一 / 600 条封顶 / 非法记录拒绝）。

## v1.7.0

### 新增

- **删掉的词不会再被自动学回来**（用户要求）。
  - 以前在设置页点 ✕ 删掉「司凤」之后，只要再点一次带这个 tag 的视频的「不感兴趣」，它又会被记进「点过不感兴趣的视频标签」（以及不感兴趣词），看着像"删不掉"。
  - 现在删除时会记一笔 `deletedDislikeWords`（词 + 删除时间）：之后点「不感兴趣」时，**同名标签、主题词不会再被自动加回来**，也不会再生成同名的「建议屏蔽词」；v1.6.5 的"从最近操作补回"同样跳过这些词。
  - 反悔了：设置页「🙈 不感兴趣学习」下面新增 **「🚫 已删除，不再自动学习」** 列表，点「恢复」就恢复正常学习；在标签上点「＋」也会顺手恢复。
  - 「清空视频标签 / 清空学习记录」是整份重置，不写墓碑——清空之后照样会重新学习。

### 测试

- 新增 7 项：删过的标签 / 主题词不会被学回来、删掉的词不生成建议、恢复后能重新学习、设置页删除会写墓碑、「恢复」能清墓碑、后台补回跳过删掉的词。

## v1.6.9

### 修复

- **不感兴趣词和喜欢标签撞车时不再"喜欢一律优先"，改成按权重决胜负**（用户要求）。
  - 以前只要卡片命中任何一个喜欢标签，不感兴趣词就完全失效——「生活记录 ×14」这种点过很多次的词，碰上一个 ×4 的喜欢标签也照样出现在首页。
  - 现在比较两边的权重：不感兴趣词权重**严格大于**喜欢权重 → 隐藏；**小于或相等** → 保留（相等也保留，宁可漏杀不误杀）。
  - 例：生活记录 14 vs 二次元 10 → 隐藏；科普 6 vs 二次元 10 → 保留；10 vs 10 → 保留。
  - 没有命中喜欢标签时行为不变，权重 ≥4 的不感兴趣词照常隐藏。
  - 标题屏蔽关键词的「喜欢权重 ≥7 覆盖」规则保持不变（关键词本身没有权重，那是之前你要求的"权重调高后这类视频多起来"）。

### 测试

- 新增 4 项：14 > 10 隐藏、6 < 10 保留、10 = 10 保留、没有喜欢标签时照常隐藏。

## v1.6.8

### 新增

- **错字提示的「改成…」现在会先确认，可以选「确定更改」或「取消更改」**（用户要求）。
  - 以前点一下「改成〈司凤〉」就直接把屏蔽词改了，手滑点错只能再手动改回来。
  - 现在点「改成…」只是进入确认状态：提示变成「确认把屏蔽词〈司风〉改成〈司凤〉？」，下面给「确定更改」和「取消更改」两个按钮；
  - 「确定更改」才真的写入，「取消更改」什么都不动、回到原来的提示；
  - 「删除〈X〉」（正确写法已经在列表里的那种）同样改成先确认、再删除；
  - v1.6.7 的「不更改」保留：点了就永久忽略这个词，不再出现在提示里。

### 测试

- 新增 3 项：没点过「不更改」时照常提示、点过之后只忽略这个词、忽略记录忽略首尾空格和大小写（v1.6.7 起）。
- 端到端补测：点「改成…」后先出现「确定更改 / 取消更改」，取消后屏蔽词不变，确定后才落库。

## v1.6.7

### 新增

- **屏蔽标题关键词的错字提示可以点「不更改」**（用户要求）。
  - 以前提示「屏蔽词『司风』和学习标签『司凤』只差一个字」时，只有「改成『司凤』」或「删除『司风』」两个选择，想坚持自己的写法就只能一直被提示。
  - 现在每行多一个「不更改」：点了就保留现在的写法，并把这个词记进 `titleTypoIgnored`，以后不再提示它（别的词照常提示）。
  - 从屏蔽词列表里删掉这个词时，忽略记录会一起清掉；以后再加回来提示会恢复。
  - 忽略时忽略首尾空格和大小写。

### 测试

- 新增 3 项：没点过「不更改」时照常提示、点过之后只忽略这个词、忽略记录忽略首尾空格和大小写。

## v1.6.6

### 改动

- **所有词条表取消条数上限**（用户要求）。
  - 「点过不感兴趣的视频标签」：去掉 400 条上限，只追加不淘汰；
  - 「不感兴趣学习」的已学主题词：去掉 300 条上限；
  - 同一 UP 的不感兴趣记录（dislikeAuthors）：去掉 60 条上限；
  - 「建议屏蔽词」：去掉 40 条上限（`addSuggestion` 和共同词分析两处都改）；
  - v1.6.5 的「从最近操作补回」也不再把结果截断。
  - 现在词表只会因为你自己点 ✕ 而少词，不会再因为上限悄悄消失。
  - 仍然保留滚动窗口的两个地方（不是词条表）：「最近操作」只留最近 20 次（用来撤销）、被不感兴趣标题样本只留 20 条（用来算共同词）。

### 测试

- 新增 3 项：建议屏蔽词超过 40 条不截断、UP 记录超过 60 条不被淘汰、补回逻辑不再按上限淘汰。
- 原有「标签满 400 条」「词表满 300 条」两项改成「超过上限仍继续追加、老词不淘汰」。

## v1.6.5

### 修复

- **「最近操作」里显示的标签和主题词，在下面的列表里找不到**（用户反馈）。
  - 「点过不感兴趣的视频标签」上限只有 120 条，「不感兴趣学习」只有 80 条；最近 20 次操作就能带出 120+ 个标签、125+ 个主题词，超出的会被上限淘汰。
  - 淘汰规则还是"同分保留最早插入的"，所以表一满，**新记的词刚写进来就被挤掉**：「最近操作」照旧写着它，列表里却没有。实测用户数据：最近操作里 124 个标签缺 50 个、125 个主题缺 75 个。
  - 现在上限提到 **标签 400 / 主题 300**，并且同分时保留新记的（和 v1.6.3 主题词表的规则一致），刚学的词不会再被挤掉。
  - 另外做了一次性补回：最近 20 次操作里出现过、词表里已经被挤掉的词，按当时记下的权重加回去（标记 `dislikeBackfillV165`，只补一次，之后自己删掉的词不会被再加回来）。补回后实测缺口归零。

### 测试

- 新增 3 项：标签表满 400 条时新标签不被挤掉、最近操作里的标签/主题会被补回且不重复计数、补回只做一次（删掉的不会被加回来）。
- 原有「词表满 80 条」的用例按新上限改成 300 条。

## v1.6.4

### 修复

- **「🙈 不感兴趣学习」和「🏷 点过不感兴趣的视频标签」里同一个词要删两次**（用户反馈）。
  - 一个词既被点过不感兴趣、又是那条视频的真实 tag 时，两份记录里各有一条；原来点 ✕ 只删掉当前这一份，另一边还留着同一个词，看着像"没删掉"，点「＋」还能把它加回来。
  - 现在删除时两份一起删：在「不感兴趣学习」或「视频标签」任意一边点 ✕，另一边同样的词也一起消失；判断"同一个词"和页面里一致（忽略大小写和首尾空格）。
  - 提示语会写明一起删了哪一份：「（视频标签记录里的同名词一起删了）」/「（不感兴趣词里的同名词一起删了）」。
  - 删除后读回存储校验时两份都查一遍，避免"这边删了、那边还有"被当成删除成功。
  - 只存在于一份记录里的词不受影响（另一份不会凭空多删）；「原神」和「原神2」这种近似词也不会被误当成同一个词。

### 测试

- 新增 5 项：两份记录里的同名词一起删、只有标签时不动不感兴趣词、大小写不同算同一个词、近似词（原神 / 原神2）不误删、删根本没记录过的词返回 0。

## v1.6.3

### 修复

- **点过「不感兴趣」的词被被动学习永久保护，怎么点都屏蔽不了**（用户反馈：标题里的「司凤」一直挡不住）。
  - 视频页停留 10 秒会把该视频的 tag 各记 3 次，只要 ≥3 就被当成"兴趣词"；之后同一个词点多少次「不感兴趣」都只进建议列表、永远不参与屏蔽。
  - 现在不感兴趣的次数照常累计：喜欢次数仍然压过它时只进建议；次数超过喜欢侧后自动反过来生效（带真实 tag 的同类点两次即可）。
  - 加载时的清理不再删掉「最近点过」的这类证据，否则每次刷新都从头攒。
  - 提示语从「兴趣词不参与抑制」改成「再点几次同类，次数超过兴趣后会自动屏蔽」。

- **不感兴趣词表满 80 条后，新词刚写进去就被挤掉**。
  - 原来同权重按插入顺序保留最早的，词表塞满后新点的词直接被淘汰，表现为"点了没反应"；
  - 现在同权重保留最新的，旧词先淘汰。

- **标题屏蔽词的同音错字**。
  - 「司凤」打成「司风」「似凤」时关键词永远匹配不到标题；
  - 设置页会在屏蔽词下面提示"和学习标签「司凤」只差一个字"，并给一个「改成「司凤」」按钮；
  - 正确写法已经在列表里时，提示改成「删除这条多余的错字」；
  - 本身就是真实标签的词（如「网文」和「网左」）不会误报。

### 测试

- 新增 10 项：兴趣词累计两次后开始屏蔽、加载期保留证据、80 条上限保留新词、真实标题（`司凤音乐`）错字词表不命中 / 正确词命中、错字识别、「似凤」识别、真实标签不误报、非中文/差两字不提示。

## v1.6.2

### 新增

- **「🙈 不感兴趣学习」新增「🏷 点过不感兴趣的视频标签」**。
  - 每次点不感兴趣，除了标题里猜出来的主题词，还会把这条视频**自带的标签**单独记一份：B站 取官方 tag（「按视频真实 tag 加深学习」打开时）+ 标题里的 `#话题#`；
  - 同一个标签（大小写不同也算）合并成一条、次数累加，最多保留 120 个；
  - 这份记录**只用于查看，不参与同类抑制**；点「＋」可把它加入不感兴趣词（直接给到隐藏门槛 4）；
  - 「↩ 最近操作」每条记录现在会显示这次学到的主题词和标签；撤销会把标签次数一起减回去，不会留下残留；
  - 设置页可单条删除或整份清空。

### 改动

- `dislikeTags` 加入「整份替换」字段：删掉的标签不会被下一次写库合并回来；
- 设置页「不感兴趣学习」的说明补充了视频标签的来源（官方 tag / `#话题#`）。

### 测试

- 新增 7 项：标签合并去重、噪声过滤、话题提取、点不感兴趣记录真实 tag + 话题、撤销回滚、重复标签只记一次、随不感兴趣写库。

## v2.0.0（已取消）

- 原计划的 YouTube 优化（`youtube.js` / 频道黑名单 / YouTube 失效补档）按用户要求取消，**不发布**。相关代码、主机权限、设置页、测试均已移除。
- 取消前打好的包已移到 `dist/archive/B站优化助手-v2.0.0-YouTube已取消.zip` 备查，不参与发布。

## v1.6.1

### 修复

- **「🧠 AI学习到的标签」的数字改回"学习次数"，不再封顶**。v1.5.9 把它当成"喜好权重"处理（合并后封顶 10、还给了手动输入框），理解错了——那是统计学过多少次，应该无上限累加。
  - 学习次数恢复为无上限累加（浏览视频 +3、番剧 +3、活动 +3、点击学习 +2、分区 +1），大小写不同的同名标签合并后次数相加；
  - 设置页「AI学习到的标签」后面改回 `×N` 只读，不再有输入框；
  - 「❤ 喜欢的标签」保持 v1.6.0 的权重（1-10、可手动输入、重复添加 +1、封顶 10），两套数字的含义不再混在一起；
  - 说明：v1.5.9～v1.6.0 期间已经被压到 10 的历史次数没法反推（存储里只剩压缩后的值），之后会正常累加。

### 测试

- 更新 4 项：合并后次数累加不封顶（53+9=62）、新增次数累加不封顶（9+3=12）、加载迁移保持原次数、移除上限常量断言。

## v1.6.0

### 新增

- **「❤ 喜欢的标签」加权重（1-10），权重越高，首页上含该标签的视频越不会被藏掉**。
  - 每个喜欢标签都有权重，设置页里直接输入 1-10；重复添加同一个标签 = 权重 +1（封顶 10），不会再出现第二条一样的；
  - 权重 **≥4**：除了标题/分区/UP主名，连视频的真实 tag 命中也算「喜欢」（标记和保护都生效）；
  - 权重 **≥7**：即使标题命中「屏蔽关键词」也保留这张卡片——这是"权重调高、首页这类视频略微变多"的主要来源；
  - 命中喜欢标签的卡片仍然打「❤ 为你推荐」，鼠标悬停能看到当前权重；
  - 默认权重 4（保持原来的"喜欢优先"行为），调高/调低即时生效，不用刷新页面。

### 测试

- 新增 6 项：权重读取与钳制、命中多个喜欢标签取最高权重、视频真实 tag 匹配的权重门槛、权重 6 仍被标题屏蔽词隐藏、权重 7 保留、保留后仍打推荐标记。

## v1.5.9

### 改进

- **学习到的标签按"完全一样"合并，喜好权重封顶 10，且可以手动输入**。B站 的同一个标签常有大写/小写两份（`mygo` / `MyGO`、`bangdream` / `BanGDream`、`DeepSeek` / `Deepseek`），以前各记一条、权重也各涨各的（实测「蔚蓝档案」涨到 53）。
  - 忽略大小写和首尾空格后一样的标签合并成一条，权重相加；
  - 单条权重最高 **10**，学再多次也只记到 10；
  - 设置页「🧠 AI学习到的标签」每条后面的数字改成输入框，可直接输入 1-10，回车/失焦即保存；
  - 新增权重（浏览视频、番剧、活动页）统一走这条「合并 + 封顶」逻辑；
  - 加载时自动整理一次历史学习库（合并同名、压到 10），只在有变化时写库；
  - 「❤ 喜欢的标签」重复添加会自动去重，不会再出现两条一模一样的。

### 测试

- 新增 5 项：同名（大小写不同）合并权重相加、合并后封顶 10、新增权重找到同名并封顶、上限常量、加载时自动整理历史学习库。

## v1.5.8

### 修复

- **点开的视频被当成「不感兴趣」学习、还进了「最近操作」**。B站 首页点完「不感兴趣」会弹一条确认条（`不感兴趣 / 将减少此类内容推荐 / 撤销`），旧版把整条确认条都当成图标入口：点确认条、尤其是点「撤销」时，插件用"最近停留的卡片"兜底找标题，于是把旁边那张你只是点开/划过的视频记成了不感兴趣。几十条「最近操作」都是这么来的。
  - 点视频链接（封面/标题）一律不算不感兴趣；
  - 确认条本身不再触发学习；点「撤销」改为**撤销上一次学习**（按权重减回去并从最近操作里删掉），不是再学一遍；
  - 卡片定位不再按屏幕距离猜：图标/文字入口只用它所在的卡片，只有 portal 到 body 上的文字弹层才退回"最近停留的卡片"；
  - 图标必须可见（`display:none` 的隐藏模板不再命中），且不再用 `[class*="dislike"]` 这类过宽选择器。
- **「不感兴趣学习」的词条点叉后刷新又回来**：除了 v1.5.6 修掉的合并写库问题，另一个来源就是上面的误学习——删掉的词会被下一次"点开视频"重新学回来。设置页点叉后现在会读回存储确认：真删掉了才提示「✅ 已删除」，被其他标签页写回时提示「⚠ 又被写回存储了」，不会再出现界面和存储不一致。

### 测试

- 新增 3 项：点视频链接不学习、点确认条不学习、点「撤销」撤销上一次学习；图标/弹层用例的选择器桩改成按真实 class 名匹配（原先的宽匹配掩盖了误判）。

## v1.5.7

### 改进

- **失效视频恢复从"还原信息"升级为"帮你找到能看的版本"**。以前卡片只还原标题/封面/UP主，再给「搜索补档 / BiliPlus / Wayback」三个入口，删除的稿件仍然打不开。
  - **原视频还能看就直接播**：先用 view 接口确认原视频状态，还能看就给「▶ 观看原视频」——收藏夹/历史里的"已失效"有时只是列表状态过期。
  - **原片没了就找补档**：按标题搜索同名补档/搬运，候选必须标题高度相似、并且时长差 ≤5 秒（有缓存时长时）才认；找到就给「▶ 观看补档」直达链接，悬停提示里能看到匹配到的标题、UP主、时长和匹配依据（标题+时长 / 标题+UP / 标题）。
  - **收藏夹 / 历史记录 / 稍后再看**里的失效条目：还原信息后异步找补档，找到就把卡片链接换成补档、角标改成「🩹 已还原 · 补档可看」，点开直接能看；原视频其实还能播时角标是「可正常播放」。
  - 搜索先走 `wbi/search/type`；后台请求带不了 Referer，B站 会返回 200 + 空结果，所以补了一条搜索页 SSR 解析兜底，结果缓存 12 小时。
  - 设置页新增「自动查找可观看的补档」开关（默认开）；收藏夹一页最多查 8 条，避免触发搜索风控。
  - 视频时长写进本地缓存（`videoMeta.duration`），这是判断"标题相似的是不是同一条视频"的关键信号。

### 测试

- `tests/optimizer-test.js` 增加 16 项：时长解析、标题归一化、搜索关键词去噪、候选打分（时长相符 / 时长不符 / 标题不相干）、原视频可看时不再搜索、接口空结果时用搜索页 HTML 兜底、卡片渲染「▶ 观看补档」「▶ 观看原视频」、列表卡片链接改写成补档。

## v1.5.6

### 修复

- **「不感兴趣学习」点了清空、刷新页面又全部出现**。`background.js` 的 `saveSettings` 对普通对象一律做合并（`Object.assign({}, 旧值, 新值)`），而设置页清空时提交的是 `{}`——合并结果就是旧值本身，等于没清；删掉单个词条也一样，下一次写库就被旧值补回来，所以页面上"清了"，存储里一条没少，刷新后原样恢复。
  - `dislikeTopics` / `dislikeAuthors` / `learnedTags` / `videoTags` 这类"整份词表"改为整份替换；`homeOptimize` / `translate` 这类配置分支仍按字段合并，同级开关不会被抹掉。
  - 设置页清空后会从存储里读回一遍确认：真清掉了才显示「✅ 已清空学习记录」，没清掉会提示「⚠ 清空未生效」。
  - 设置页开始监听 `chrome.storage.onChanged`，不再拿着打开页面时的旧快照保存、把 B站页面那边刚删掉的词条整份写回去。
  - 清空学习记录时一并清掉由它推导出来的「建议屏蔽词」，不会剩下一批同样的词看着像"没清干净"。
  - 共同词分析写建议列表的上限由 10 条改为 40 条，和 `addSuggestion` 保持一致。

### 测试

- 新增 5 项：用真实 `background.js` 跑 `saveSettings`，验证提交 `{}` 能真的清空存储、删单个词条不会复活、`learnedTags` 清理生效、`homeOptimize` 仍按字段合并、数组整体替换；加载期迁移的用例改为走真实合并逻辑写库后再断言。

## v1.5.5

### 改进

- **和喜好重叠的词条不再静默忽略，也不再默认当成"喜欢"，改为放进「建议屏蔽」由你手动决定**。v1.5.4 遇到 `learnedTags` 里已有的词就直接跳过，等于替用户下了"这是你喜欢的、不用记"的结论；现在改成交给你判断：
  - 点「不感兴趣」时，如果词条在喜欢侧出现过，它不会进 `dislikeTopics`（不自动屏蔽），而是追加到「建议屏蔽」；
  - 加载期迁移把历史上这类冲突词条从 `dislikeTopics` 挪进「建议屏蔽」；「为什么」这种垃圾词仍然直接删掉，不当建议；
  - 设置页的每个建议词都加了 **✓ 采纳为屏蔽词** 和 **✕ 忽略**，可以逐条决定，不必"全部采纳"；
  - 提示会说明：「「邦邦」和你的喜好重叠，已放进建议屏蔽，可在设置页决定」。

### 测试

- `tests/optimizer-test.js` 相应更新：兴趣词不学成不喜欢但进建议、加载期把冲突词转入建议、垃圾词不转。

## v1.5.4

### 修复

- **「不感兴趣」学到的词条把喜欢的内容也隐藏了**。以前点一次不感兴趣，就把这条视频的全部 tag（番剧名、角色名、活动 tag）按权重 2 写进 `dislikeTopics`，而匹配标题时只要权重 ≥1 就隐藏——一次点击足以让整个分区从推荐流里消失。实测 4 次点击学出 28 个词，其中 `BanG Dream!`（喜欢侧权重 27）、`蔚蓝档案`（53）、`无职转生`（18）全在里面，还混进了「为什么」这种疑问词。
  - **兴趣保护**：一个词如果在 `learnedTags`（喜欢侧）权重 ≥3，或者喜欢侧权重已经超过不喜欢侧，就不再学进 `dislikeTopics`；匹配时也跳过这类词。
  - **次数门槛**：同一个主题至少被不感兴趣两次（权重 4）才真的隐藏同类，单次点击只记录、不再误杀整片分区。
  - **停用词补全**：把「为什么 / 怎么 / 这个 / 已经…」这类疑问词和功能词加进 `TOPIC_STOPWORDS`，避免从两条标题的共同片段里学出垃圾词。
  - **加载期迁移**：启动时自动清掉与兴趣冲突、以及停用词类的历史词条并写回存储；控制台会打印 `清理与兴趣冲突的不感兴趣词条: N 个 → …`。
  - 提示文案同步：词条没到两次时显示「已记录不感兴趣（兴趣词不参与抑制）」，不再谎报「已减少同类推荐」。

### 测试

- `tests/optimizer-test.js` 增加 5 项：兴趣词不学习、单次不隐藏、两次才隐藏、权重够但属兴趣词仍不隐藏、加载期清理。

## v1.5.3

### 改进

- **「扩展上下文已失效」提示说清是哪一页、为什么会出现**。之前只弹一句 2.4 秒的 toast，很容易错过，也分不清是当前页还是别的标签页。现在控制台日志会带上页面路径、页面加载时间和已运行秒数，例如：`扩展上下文已失效（本页 /video/BV…，页面加载于 23:19:02，已运行 41 秒）`，并明确说明"扩展是在这一页加载之后被重载的，所有当时开着的 B站 标签页都要各自刷新一次"。
- **失效提示从 toast 改成 20 秒的红色提示条**，点一下就刷新页面；悬浮面板的版本号同时标成 `v1.5.x（需刷新）`，避免把旧面板上的版本号当成扩展当前版本。
- 每次页面加载都会写一条 `storage.bootLog`（最多 12 条，只记版本号和路径），事后可以直接确认每个标签页跑的是哪个版本。

## v1.5.2

### 修复

- **点弹层里的「内容不感兴趣」仍然不学习**。v1.5.1 之后图标能认出来了，但 2026 版首页的真实流程是两步：点卡片右下角图标 → B站 立刻把卡片内容换成「内容不感兴趣 / 将减少此类内容推荐 / 撤销」外壳 → 用户再点弹层里的「内容不感兴趣」。第一次点击后卡片标题和视频链接就被替换掉了，第二次点击时定位到的卡片已经取不到标题，只弹「没认出这条视频的标题，暂不记录」，学习和最近操作都没写。
  - 鼠标停在卡片上时缓存标题 / BV 号快照，点弹层里的选项时直接用快照，不再依赖已经被换掉的卡片 DOM；
  - 弹层定位增加三种兜底：鼠标停留卡片 → 最近的单视频祖先 → 按屏幕距离找最近卡片；
  - 同一次操作会依次产生 图标 → 弹层选项 → 确认条 多次点击，弹层选项的去重窗口放宽到 30 秒，避免重复计权或弹第二次提示。
- **有些弹层在 `pointerdown` 就执行并删除节点，等不到 `click`**。捕获改成 `pointerdown` + `click` 双阶段，同一个手势只处理一次，避免漏记或重复学习。

### 新增

- 控制台启动时打印 `[B站优化助手] 已加载 v1.5.2 (build …)`，排查时能直接确认页面里跑的是哪个版本。

## v1.5.1

### 修复

- **「不感兴趣」在首页之外点了没记录**。之前监听只在首页推荐流里绑定，视频页右栏的相关推荐、搜索页、热门页点了完全没反应；现在所有 B 站页面都绑定，且：
  - 识别条件从"只有图标 class"放宽到 class / `aria-label` / `title` / 文字，四种都能认；
  - 卡片定位增加兜底：先按卡片 class 向上找，再用"鼠标最近停留的卡片"，最后退到"最近的、只含一个视频链接的祖先"；
  - 标题提取增加兜底（任意视频链接的 `title` / 文字），并排除"26.9万54405:32"这类播放量/时长文本；
  - 每次捕获（成功或失败）都会写一条 `storage.dislikeDebug` / `clickTrace`，设置页打不开控制台时也能事后排查。
- **点了没反应时缺少提示**。抓不到标题、标题被当成 UI 文本、积累到 3 条以上但没有新共同词这几种情况以前都是静默返回，现在都会弹 toast 说明结果。
- **扩展重载后旧页面不提示**。扩展被重新加载后，已经打开的页面里旧 content script 会失去 `chrome.runtime`，点「不感兴趣」既不报错也不保存；现在每 5 秒检查一次，失效时提示「扩展已更新，请刷新本页」。
- 悬浮面板标题旁显示当前版本号，方便确认页面里跑的是不是新版本。

## v1.5.0

### 新增

- **收藏夹 / 历史记录 / 稍后再看：列表内直接还原失效条目**。B站 把这些条目渲染成「已失效视频」占位，但卡片的链接里通常还留着 BV / av 号。插件按文本找到占位，向上定位到含视频链接的卡片，用本地缓存或 BiliPlus 存档把**标题和封面**换回来，并在卡片左上角打「🩹 已还原」角标。
  - 收藏夹翻页、切换文件夹、无限滚动都会自动重新处理（MutationObserver + 400ms 防抖）。
  - 同一个条目只会请求一次，失败不会反复打接口。
  - `recoverVideo` 现在同时接受 BV 和 av 号：本地缓存按 aid 也能命中，BiliPlus 用 `id=av<号>` 也能查（老的 av 号视频 BiliPlus 不一定给得出 BV，这时只还原标题/封面）。

## v1.4.0

### 新增

- **失效视频信息还原**（设置页可关，默认开）。打开视频页时顺手用一次 `x/web-interface/view` 检查状态：正常就记下标题、封面、UP主、发布时间（本地缓存，最多 2000 条）；视频以后被删除、设为私密或下架时，在页面顶部显示还原卡片，包含原始封面/标题/UP/发布时间、失效原因，以及「搜索补档」「BiliPlus 存档」「Wayback 快照」「复制 BV」四个入口。
  - 本地缓存没命中时，自动查 **BiliPlus** 的存档接口（`biliplus.com/api/view`），命中就一并写回本地缓存；存档来源会在卡片上标明。
  - `-412` 风控、`-509` 限流、网络失败这些情况**不会**被当成"视频失效"，避免误报。
  - 视频文件被 B站 删除后没有任何办法恢复播放，这个功能能找回的只有元数据；卡片文案和设置页都写明了这一点。

## v1.3.1

### 修复

- **点「不感兴趣」不学习、最近操作一直是空的**：B站 2026 版首页把真正的入口换成了卡片右下角一个 18×18 的纯图标按钮（`<div class="bili-video-card__info--no-interest"><svg/></div>`，里面没有文字），旧代码只按「文字是"不感兴趣"」来识别，所以永远命中不了，`learnDislike` 一次都没执行。现在按 class 识别图标按钮，同时保留文字识别（旧版界面、菜单项仍可用）。
  - 点完 B站 会在卡片里弹出「不感兴趣 / 将减少此类内容推荐 / 撤销」的确认条，上面也写着"不感兴趣"；加了 5 秒内同一标题只学一次的去重，避免同一次操作把主题权重加两遍。
  - 鼠标最近停留的卡片会被记住，作为「菜单挂到 body 上」时的兜底定位。
  - 捕获到点击但认不出标题时会在控制台打印原因，不再静默失败。

## v1.3.0

### 新增

- **用视频真实 tag 学习**（`useVideoTags`，默认开）。点「不感兴趣」时按 bvid 请求一次 `api.bilibili.com/x/tag/archive/tags`，把该视频的官方 tag 按权重 2 学进主题词表；接口失败时退回 `/x/web-interface/view` 拿分区名和简介里的 `#话题#`。从标题猜出来的词（括号专名、英文型号）权重仍是 1。
  - 结果按 bvid 缓存在 `videoTags`（上限 300 条），同一个视频只请求一次。
  - 关掉这个开关就是纯本地推断，不发任何请求。
- **最近操作 + 撤销**：设置页新增「↩ 最近操作」卡片，列出最近 20 次「不感兴趣」，每条显示时间、标题、那次学到的主题词/UP，点「撤销」就按记录里保存的权重把这些词减回去（减到 0 自动删除），并移除那条 dislike 历史。也有「撤销最近一次」和「清空记录」。
  - 撤销只影响那一次操作，不会连带清掉其他学习结果；异步回来的 tag 学习也会累加到同一条记录上，撤销时一起减掉。
- **增量扫描**：链接元素 → 所属卡片的解析结果用 `WeakMap` 缓存，重复扫描只做一次缓存命中，不再为每个链接向上遍历 10 层 DOM 找卡片（主页几百张卡片时这是主要开销）。页签隐藏时跳过扫描。

### 修复

- 「不感兴趣」学习到的主题词在两个异步阶段重复加权时，撤销记录会少记一次权重（`attachTagsToRecentAction` 现在累加而不是覆盖）。

## v1.2.0

### 修复

- **黑名单昵称误伤**：以前昵称做「长度 ≥3 的子串」匹配，黑名单里的「小电视」会把「小电视研究所」「小电视观察室」一起藏掉。现在改成归一化后精确匹配（忽略首尾空白、零宽字符、大小写）；B站接口同步下来的名单本身带 mid，精确匹配够用。
- **悬浮面板和设置页开关不同步**：在设置页关掉某个开关后，页面上的悬浮面板还亮着，看着像没生效。现在 `chrome.storage.onChanged` 里会把开关状态回填到面板。
- **面板保存会把设置页的改动冲掉**：面板保存时提交的是整个 `settings` 对象，设置页同时保存时后写的一方整个覆盖，把对方刚改的字段抹掉。现在面板只提交受影响的那一支（`homeOptimize` / `translate` / 顶层开关），同时 background 的 `saveSettings` 改成一层深合并——普通对象按字段合并，数组和标量整体替换，两边都不会再把对方的改动抹掉。
- **`processFeed` 没有作用域判断**：以前任何页面调它都会全页生效，在视频页/搜索页被误触发时会连带藏掉不该动的卡片。现在默认只在首页推荐流生效，视频页相关推荐由新开关控制。
- **SPA 换页不清隐藏记录**：B站有时会复用容器，换页后可能出现莫名空白。现在换页先恢复上一页的隐藏状态再重新判定。
- **面板高度溢出**：加了「相关推荐也过滤」开关后，矮屏幕上会顶出视口。现在面板主体自己滚动。
- README 写「停留 20 秒以上自动记录标签」，实际代码是 10 秒，改正。

### 新增

- **「视频页相关推荐也过滤」开关**（悬浮面板 + 设置页都有，默认关）。打开后，点过「不感兴趣」的同类内容、黑名单 UP 主、屏蔽词在视频页右栏的相关推荐里同样会被隐藏。
- **选择器失效自检**：连续扫描 10 次都认不出任何视频卡片时，控制台会明确提示「B站可能改了卡片结构」，而不是默默什么都不做。
- **调试入口**：`__bilioptBlacklist('UP主名')` 查黑名单命中，`__bilioptScope()` 看当前页面在不在过滤范围。
- **打包脚本 `build.ps1`**：版本号从 `manifest.json` 读，输出 `dist/B站优化助手-v{版本}.zip`。
- **自动化测试**（`tests/optimizer-test.js`）：黑名单匹配、作用域、增量保存、隐藏/恢复共 13 项。

### 移除

- 「动漫卡片置顶」开关。它从来没有生效过——设置页能勾，`topAnime` 也存进去了，但没有任何代码读它去移动卡片。直接搬 DOM 节点会被 React 重渲染还原，还会干扰无限滚动的位置记忆，所以选择删掉而不是强行实现。配套的死代码 `prioritizeFeed()` / `topCard()` 一并删除。

## v1.1.1

修复两个真实缺陷：

- **「自动同步B站黑名单」失效**（v1.0.2 引入的回归）：`biliBlacklist` 变成默认 `[]` 之后，`!settings.biliBlacklist` 永远为假，`syncBiliBlacklist()` 再也不会自动触发，只有手动点按钮才同步。现在改为按 `lastBlacklistSync` 时间戳判断，每 6 小时自动同步一次。
- **目标语言不是中文时翻译不生效**：`cnRatio > 0.5` 直接把中文文本原样返回，选 English / 日本語 / 한국어 时中文内容永远翻不出来。现在只有目标语言也是中文时才跳过。弹幕翻译有同样的问题（目标为外语时中文弹幕被跳过），一并修了。

## v1.1.0（不感兴趣 → 自动减少同类推荐）

以前点「不感兴趣」只会记一条标题、最多产出"建议词"，还得手动采纳，主页不会变。现在会学主题词并直接隐藏同类卡片。

新增：

- **单条即生效的信号**：标题括号里的专名（`【原神】`、`《三体》`、`[Vlog]`）、英文/型号词（`RTX4090`、`iPhone15`）。
- **两条以上才生效的信号**：被不感兴趣标题的共同片段（3–5 字，出现在过半标题里）。门槛设在两条，是为了避免一次手滑就把整个题材屏蔽掉。
- **同一 UP 连续被不感兴趣 2 次** → 减少该 UP 的内容。
- 设置页新增「🙈 不感兴趣学习」面板：开关、已学主题词（带命中次数、可单独删除）、一键清空。

保护措施：

- 命中「喜欢的标签」的卡片不会被隐藏（喜欢优先，和原有不喜欢标签的智能过滤保持一致）。
- 集数、纯数字、通用词（`第3集`、`完整版`、`官方`、`中文字幕` 等）不参与学习，避免误杀。
- 主题词上限 80 条、作者 60 条，按命中次数保留。

调试入口：

- `__bilioptTopics()`：当前用于抑制的词表
- `__bilioptCheck('标题')`：这条标题会不会被「不感兴趣」规则隐藏
- `__bilioptDebug()`：主页卡片的隐藏原因，新增 `suppress` 一类

说明：B站自己也会根据「不感兴趣」调整推荐，插件做的是在本地把已经推出来的同类卡片隐藏，两者不冲突。

## v1.0.2

修复：

- 设置里新增 `biliBlacklist` 默认值与旧数据迁移。之前该字段不在 `DEFAULT_SETTINGS` 中，首次同步黑名单之前，弹窗的「黑名单人数 / B站黑名单」和设置页统计会显示异常。
- 主页 SPA 往返时重复注册点击监听和 3 秒定时器。`feedStarted` 在每次导航时被重置，`initFeedWatcher()` 会再建一份监听，导致同一个视频的学习权重被重复累加、定时器越堆越多。现在观察器 / 定时器 / 点击监听全局只创建一次。
- 「不感兴趣」识别范围过宽。原先用 `closest('*')` + `includes('不感兴趣')` 判断，而卡片 hover 菜单里本来就带着这段文字，点卡片任意位置都会被误判成点了它，把正常视频标题记进「不喜欢」样本。现在只认文字就是这句话的小元素。
- 设置改动后，卡片上旧的「⚡番剧优先 / ❤为你推荐」标记不会刷新。重新判定前会先清掉旧标记。
- 翻译请求由串行改为并发（4 路）。弹幕一批几十条时不再排队十几秒；Service Worker 被回收后重新唤醒时，会话翻译缓存改为懒加载，不再依赖 `onInstalled`。
- 移除未使用的 `tabs` 权限；修正设置页「屏蔽标题关键词」的分隔符说明（空格属于关键词内容，不拆分）；弹窗版本号与 `manifest.json` 对齐。

已知问题（待处理）：

- 设置页「动漫卡片置顶（实验性）」开关没有实际效果：`content.js` 里的 `prioritizeFeed()` / `topCard()` 已写好但没有任何调用点。直接启用需要对 B 站虚拟滚动做验证，暂不擅自打开。
- 过滤和标记依赖 B 站页面 DOM 结构与类名，站点改版后选择器需要跟着更新。
- 翻译走的 `translate.googleapis.com` 公共接口，大量请求时可能被限流，失败会静默回退原文。
