/* 字幕双轨与人工读视频（B 站 CC 字幕 / 直读音轨 ASR / 本地字幕导入 + 非中文自动双语翻译）
 * 人工读取：1) 解析真实 bvid/aid/cid -> 拉取 B 站 CC 字幕（WBI + 无签名双路径）
 *           2) 无 CC 时直读视频音轨（playurl -> ASR）或抓流识别（captureStream/WebAudio）
 *           3) 支持人工导入本地 .srt / .vtt / .ass / .bcc / .lrc 字幕文件
 * 双语显示：检测文本语言（含日文假名/韩文识别），若非中文则自动翻译为简体中文，
 *           与原文一起双语显示（中文翻译 + 原文）。
 * 纯函数可直接在 Node 下单测，不碰 DOM。
 */
(function (root) {
  'use strict';

  var MODES = ['off', 'both', 'human', 'ai'];
  var MODE_LABEL = { off: '字幕关', both: '双语', human: '原文', ai: '中译' };
  function _t(key, params) {
    var X = root.XI18N;
    if (X && typeof X.t === 'function') return X.t(key, params);
    var fallback = {
      'sub.mode.off': '字幕关',
      'sub.mode.both': '双语',
      'sub.mode.human': '原文',
      'sub.mode.ai': '中译',
      'sub.read': '读视频',
      'sub.reading': '读取中…'
    };
    return fallback[key] || key;
  }
  function modeLabel(mode) {
    if (mode === 'both') return _t('sub.mode.both');
    if (mode === 'human') return _t('sub.mode.human');
    if (mode === 'ai') return _t('sub.mode.ai');
    return _t('sub.mode.off');
  }
  function syncModeLabels() {
    MODE_LABEL.off = _t('sub.mode.off');
    MODE_LABEL.both = _t('sub.mode.both');
    MODE_LABEL.human = _t('sub.mode.human');
    MODE_LABEL.ai = _t('sub.mode.ai');
  }

  function cycleMode(cur) {
    var i = MODES.indexOf(cur);
    return MODES[(i < 0 ? 1 : i + 1) % MODES.length];
  }

  // ---------- 语言检测（区分中文 vs 日文假名/韩文/粤语口语/英文等非普通话） ----------
  var YUE_STRONG_CHAR_RE = /[嘅咗喺冇佢哋畀俾諗睇搵㗎啩嚟咁乜撚瞓嘥攰嬲啱嗱翳籴糴]/;
  var YUE_COMPOUND_RE = /唔係|唔系|唔使|唔好|唔知|唔會|唔会|唔得|唔夠|唔够|唔該|唔该|點解|点解|點算|点算|點夠洗|点够洗|邊度|边度|幾多|几多|幾好|几好|呢度|嗰度|呢間|呢间|呢個|呢个|呢件|呢班|呢啲|咁樣|咁样|搞掂|痴線|痴线|大鑊|大镬|執笠|执笠|執咗笠|执咗笠|傾偈|倾偈|打邊爐|打边炉|尋日|寻日|琴日|聽日|听日|依家|而家|老細|老细|返工|放工|落車|落车|着衫|行街|睇戲|睇戏|吹水|濕滯|湿滞|郁啲|惡睇|恶睇|波士|撲街|扑街|收皮|世一|十卜|巴打|絲打|丝打|好正|好犀利|真係|真系|梗係|梗系|其實係|其实系|直頭係|直头系|確係|确系|係咪|系咪|有冇|得唔得|知唔知|去邊|去边|做乜|做嘢|好掛住|好挂住|錫晒你|锡晒你|走佬|食死貓|食死猫|放飛機|放飞机|炒魷魚|炒鱿鱼|蛇王|拍拖|散水餅|散水饼|出糧|出粮|還卡數|还卡数|頂唔順|顶唔顺|冇眼睇|算罷啦|算罢啦|食咗飯|食咗饭|仲未|仲有|仲係|仲系|好耐|好鬼|勁好|劲好|勁抽|劲抽|喺度hea|度hea|亂嚟|乱嚟|翳親|翳亲|走籴|走糴|最弊|開胃|屋企|細佬|细佬|冇得頂|冇得顶|多謝晒|多谢晒|帶遮|带遮/;

  function isCantoneseText(text) {
    var s = String(text == null ? '' : text).trim();
    if (!s) return false;
    return YUE_STRONG_CHAR_RE.test(s) || YUE_COMPOUND_RE.test(s);
  }

  var NAN_PHRASE_RE = /毋免|歹[勢势]|拍[謝谢]|水啦|甘安捏|敢按呢|毋通|母[湯汤]|袂[曉晓振]|啥物|啥咪|蝦米|逐家|巴豆[妖夭]|無影|无影|足[讚赞好]|免[驚惊]|按怎|佗位|叨位|咱兜|攏總|拢总|龜毛|龟毛|頭家|头家|查某|查埔|古[錐锥]|緣投|缘投|無彩|无彩|食[飽饱]未|三小|啥潲|啥小|尛|呷洨|吃洨|食潲|豪洨|唬[爛烂]|虎[爛烂]|衝啥|創啥|冲啥|创啥|北七|白目|林北|恁爸|靠腰|靠夭/;

  function isHokkienText(text) {
    var s = String(text == null ? '' : text).trim();
    if (!s) return false;
    return NAN_PHRASE_RE.test(s);
  }

  function countCantoneseCues(cues) {
    var list = cues || [];
    var sampleLimit = Math.min(list.length, 40);
    var nonEmpty = 0;
    var yueCount = 0;
    for (var i = 0; i < sampleLimit; i++) {
      var t = list[i] && (list[i].text || list[i].human || list[i].content);
      var s = String(t == null ? '' : t).trim();
      if (!s) continue;
      nonEmpty++;
      if (isCantoneseText(s)) yueCount++;
    }
    return { nonEmpty: nonEmpty, yueCount: yueCount };
  }

  function countHokkienCues(cues) {
    var list = cues || [];
    var sampleLimit = Math.min(list.length, 40);
    var nonEmpty = 0;
    var nanCount = 0;
    for (var i = 0; i < sampleLimit; i++) {
      var t = list[i] && (list[i].text || list[i].human || list[i].content);
      var s = String(t == null ? '' : t).trim();
      if (!s) continue;
      nonEmpty++;
      if (isHokkienText(s)) nanCount++;
    }
    return { nonEmpty: nonEmpty, nanCount: nanCount };
  }

  function isChineseText(text) {
    var s = String(text == null ? '' : text).trim();
    if (!s) return null;
    // 含有日文平假名/片假名或韩文谚文，直接判为非中文（日文里常夹大量汉字，不能只算汉字比例）
    if (/[\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/.test(s)) {
      return false;
    }
    // 含有强粤语或闽南语/台语口语特征时视作需翻成普通话的非普通话字幕
    if (isCantoneseText(s) || isHokkienText(s)) return false;
    var hanzi = (s.match(/[\u4e00-\u9fff]/g) || []).length;
    var letters = (s.match(/[\u4e00-\u9fffA-Za-z\u00c0-\u024f\u0400-\u04ff]/g) || []).length;
    if (letters === 0) return null;
    return hanzi > 0 && (hanzi / letters) >= 0.4;
  }

  function detectCuesLanguage(cues, langHint) {
    var hint = String(langHint || '').trim().toLowerCase();
    var strippedHint = hint.replace(/^ai-/, '');
    var yueStat = countCantoneseCues(cues);
    var nanStat = countHokkienCues(cues);
    if (strippedHint === 'yue' || strippedHint === 'cantonese' || strippedHint.indexOf('yue-') === 0) {
      return yueStat.yueCount > 0 ? 'non-zh' : 'zh';
    }
    if (strippedHint === 'nan' || strippedHint === 'minnan' || strippedHint === 'hokkien' || strippedHint === 'zh-tw-nan') {
      return nanStat.nanCount > 0 ? 'non-zh' : 'zh';
    }
    if (strippedHint && strippedHint !== 'auto') {
      if (/^(zh|cmn|wuu)/.test(strippedHint)) {
        var needYue = yueStat.nonEmpty <= 2 ? 1 : Math.max(2, Math.ceil(yueStat.nonEmpty * 0.15));
        if (yueStat.yueCount >= needYue) return 'non-zh';
        var needNan = nanStat.nonEmpty <= 2 ? 1 : Math.max(2, Math.ceil(nanStat.nonEmpty * 0.15));
        if (nanStat.nanCount >= needNan) return 'non-zh';
        return 'zh';
      }
      return 'non-zh';
    }
    var list = cues || [];
    var zhCount = 0;
    var nonZhCount = 0;
    var sampleLimit = Math.min(list.length, 40);
    for (var i = 0; i < sampleLimit; i++) {
      var t = list[i] && (list[i].text || list[i].human || list[i].content);
      var r = isChineseText(t);
      if (r === true) zhCount++;
      else if (r === false) nonZhCount++;
    }
    var yueThreshold = yueStat.nonEmpty <= 2 ? 1 : Math.max(2, Math.ceil(yueStat.nonEmpty * 0.15));
    if (yueStat.yueCount >= yueThreshold) return 'non-zh';
    var nanThreshold = nanStat.nonEmpty <= 2 ? 1 : Math.max(2, Math.ceil(nanStat.nonEmpty * 0.15));
    if (nanStat.nanCount >= nanThreshold) return 'non-zh';
    if (nonZhCount > 0 && nonZhCount >= zhCount) return 'non-zh';
    if (zhCount > 0 && zhCount > nonZhCount) return 'zh';
    return 'zh';
  }

  function isChineseTarget(target) {
    return /^zh/i.test(String(target || 'zh-CN'));
  }

  // ---------- 时间轴与字幕解析 ----------
  // {body:[{from,to,content}]} 或 {segments:[{start,end,text}]} → [{from,to,text}]
  function parseSubtitleBody(json) {
    var body = (json && (json.body || json.segments)) || [];
    var out = [];
    for (var i = 0; i < body.length; i++) {
      var c = body[i] || {};
      var raw = c.content != null ? c.content : c.text;
      var text = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
      var from = Number(c.from != null ? c.from : c.start);
      var to = Number(c.to != null ? c.to : c.end);
      if (!text) continue;
      if (!isFinite(from) || !isFinite(to) || to <= from) continue;
      out.push({ from: from, to: to, text: text });
    }
    return normalizeCues(out);
  }

  function parseTimestamp(str) {
    var s = String(str || '').trim().replace(',', '.');
    var parts = s.split(':');
    if (parts.length === 3) {
      return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
    }
    if (parts.length === 2) {
      return Number(parts[0]) * 60 + Number(parts[1]);
    }
    return NaN;
  }

  // 支持 .bcc/.json / .srt / .vtt / .ass/.ssa / .lrc
  function parseSubtitleText(rawText, filename) {
    var text = String(rawText == null ? '' : rawText).replace(/^\uFEFF/, '').trim();
    if (!text) return [];
    var ext = String(filename || '').toLowerCase();
    // 1. JSON / BCC
    if (text[0] === '{' || text[0] === '[' || /\.(json|bcc)$/i.test(ext)) {
      try {
        var j = JSON.parse(text);
        if (Array.isArray(j)) return parseSubtitleBody({ body: j });
        return parseSubtitleBody(j);
      } catch (e) { /* 继续尝试文本格式 */ }
    }
    // 2. ASS / SSA
    if (/^Dialogue:/m.test(text) || /\.(ass|ssa)$/i.test(ext)) {
      var assOut = [];
      var lines = text.split(/\r?\n/);
      for (var i = 0; i < lines.length; i++) {
        var ln = lines[i];
        if (ln.indexOf('Dialogue:') !== 0) continue;
        var cols = ln.slice(9).split(',');
        if (cols.length < 10) continue;
        var from = parseTimestamp(cols[1]);
        var to = parseTimestamp(cols[2]);
        var msg = cols.slice(9).join(',')
          .replace(/\{[^}]*\}/g, '')
          .replace(/\\[nNh]/g, ' ')
          .replace(/\s+/g, ' ').trim();
        if (msg && isFinite(from) && isFinite(to) && to > from) {
          assOut.push({ from: from, to: to, text: msg });
        }
      }
      if (assOut.length) return normalizeCues(assOut);
    }
    // 3. LRC ([mm:ss.xx]text)
    if (/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(text) && text.indexOf('-->') < 0) {
      var lrcOut = [];
      var lrcLines = text.split(/\r?\n/);
      for (var j2 = 0; j2 < lrcLines.length; j2++) {
        var m = lrcLines[j2].match(/^\s*\[(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)\]\s*(.*)$/);
        if (!m) continue;
        var t0 = parseTimestamp(m[1]);
        var msg2 = String(m[2] || '').trim();
        if (isFinite(t0) && msg2) lrcOut.push({ from: t0, to: t0 + 4, text: msg2 });
      }
      for (var k = 0; k < lrcOut.length - 1; k++) {
        if (lrcOut[k + 1].from > lrcOut[k].from) {
          lrcOut[k].to = Math.min(lrcOut[k].from + 8, lrcOut[k + 1].from);
        }
      }
      if (lrcOut.length) return normalizeCues(lrcOut);
    }
    // 4. SRT / VTT
    var blocks = text.replace(/^WEBVTT[^\n]*\n*/i, '').split(/\r?\n\s*\r?\n/);
    var srtOut = [];
    for (var b = 0; b < blocks.length; b++) {
      var blines = blocks[b].split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
      if (!blines.length) continue;
      var timeIdx = -1;
      for (var r = 0; r < blines.length; r++) {
        if (blines[r].indexOf('-->') >= 0) { timeIdx = r; break; }
      }
      if (timeIdx < 0) continue;
      var tm = blines[timeIdx].match(/(\d{1,2}:?\d{2}:\d{2}[.,]\d+|\d{1,2}:\d{2}[.,]\d+)\s*-->\s*(\d{1,2}:?\d{2}:\d{2}[.,]\d+|\d{1,2}:\d{2}[.,]\d+)/);
      if (!tm) continue;
      var f = parseTimestamp(tm[1]);
      var to2 = parseTimestamp(tm[2]);
      var content = blines.slice(timeIdx + 1).join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (content && isFinite(f) && isFinite(to2) && to2 > f) {
        srtOut.push({ from: f, to: to2, text: content });
      }
    }
    return normalizeCues(srtOut);
  }

  // 去重叠 + 排序：同一时刻只留一条（后一条的 from 早于前一条 to 时，把前一条截断）
  function normalizeCues(cues) {
    var list = (cues || []).slice().sort(function (a, b) { return a.from - b.from; });
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.to - c.from < 0.08) continue;
      var prev = out[out.length - 1];
      if (!prev) { out.push({ from: c.from, to: c.to, text: c.text }); continue; }
      if (c.from < prev.to) {
        prev.to = c.from;
        if (prev.to - prev.from < 0.08) out.pop();
      }
      var last = out[out.length - 1];
      if (last && c.from < last.to) continue;
      out.push({ from: c.from, to: c.to, text: c.text });
    }
    return out;
  }

  function isAiTrack(t) {
    var lan = String((t && (t.lan || t.lang)) || '').toLowerCase();
    return (t && t.ai_status === 1) || lan.indexOf('ai-') === 0 || /\bai\b/.test(lan);
  }

  function isZhTrack(t) {
    var lan = String((t && (t.lan || t.lang)) || '').toLowerCase();
    return /^zh/.test(lan) || lan === 'ai-zh';
  }

  // 选轨：优先人工中文（zh-*）→ 人工任意 → AI 字幕 → 第一条
  function pickTrack(tracks, prefer) {
    var list = (tracks || []).filter(function (t) { return t && (t.subtitle_url || t.url); });
    if (!list.length) return null;
    var p = String(prefer || 'zh').toLowerCase();
    var score = function (t) {
      var lan = String(t.lan || t.lang || '').toLowerCase();
      var s = 0;
      if (lan.indexOf(p) === 0) s += 100;
      if (/zh/.test(lan)) s += 40;
      if (isAiTrack(t)) s -= 5;
      if (lan === 'ai-zh') s += 30;
      return s;
    };
    return list.slice().sort(function (a, b) { return score(b) - score(a); })[0];
  }

  // 选双轨对：{ origTrack (非中文原文优先), zhTrack (中文轨) }
  function pickTracksPair(tracks) {
    var list = (tracks || []).filter(function (t) { return t && (t.subtitle_url || t.url); });
    if (!list.length) return { origTrack: null, zhTrack: null };
    var zhList = list.filter(isZhTrack).sort(function (a, b) {
      return (isAiTrack(a) ? 1 : 0) - (isAiTrack(b) ? 1 : 0);
    });
    var nonZhList = list.filter(function (t) { return !isZhTrack(t); }).sort(function (a, b) {
      return (isAiTrack(a) ? 1 : 0) - (isAiTrack(b) ? 1 : 0);
    });
    return {
      origTrack: nonZhList[0] || null,
      zhTrack: zhList[0] || null
    };
  }

  // 将另一条时间轴上的中文 CC 对齐到原文 cues（按最大时间重叠）
  function alignTracksByTime(origCues, zhCues) {
    var orig = normalizeCues(origCues || []);
    var zh = normalizeCues(zhCues || []);
    return orig.map(function (c) {
      var bestText = '';
      var bestOverlap = 0;
      for (var i = 0; i < zh.length; i++) {
        var z = zh[i];
        if (z.to <= c.from) continue;
        if (z.from >= c.to) break;
        var ov = Math.min(c.to, z.to) - Math.max(c.from, z.from);
        if (ov > bestOverlap) {
          bestOverlap = ov;
          bestText = z.text;
        }
      }
      return bestOverlap > 0.15 ? bestText : '';
    });
  }

  // 二分找当前时刻的 cue；没有就返回 null
  function activeCueAt(cues, t) {
    var arr = cues || [];
    var lo = 0, hi = arr.length - 1, ans = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (arr[mid].from <= t) { ans = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    if (ans < 0) return null;
    var c = arr[ans];
    return t < c.to ? c : null;
  }

  // 原文轨 + 译文数组 → 对齐后的 [{from,to,human,ai}]
  function mergeTracks(human, aiTexts) {
    var h = normalizeCues(human || []);
    var t = aiTexts || [];
    return h.map(function (c, i) {
      var ai = t[i] == null ? '' : String(t[i]).trim();
      return { from: c.from, to: c.to, human: c.text, ai: ai === c.text ? '' : ai };
    });
  }

  // 弹幕 XML（<d p="time,mode,size,color,ts,pool,uid,rowid">text</d>）→ [{t, text}]
  function parseDanmakuXml(xml) {
    var s = String(xml || ''), out = [], re = /<d\s+p="([^"]*)"[^>]*>([\s\S]*?)<\/d>/g, m;
    while ((m = re.exec(s))) {
      var t = parseFloat(String(m[1]).split(',')[0]);
      var text = String(m[2] || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
      if (!text || !isFinite(t) || t < 0) continue;
      out.push({ t: t, text: text });
    }
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }

  // 弹幕 → 伪字幕轨：每 bucket 秒一条，取该桶内出现次数最多的「像句子」的那条
  function buildDanmakuCues(list, opts) {
    opts = opts || {};
    var bucket = Number(opts.bucket) > 0 ? Number(opts.bucket) : 5;
    var minLen = opts.minLen || 2, maxLen = opts.maxLen || 40;
    var buckets = {};
    (list || []).forEach(function (d) {
      var text = String(d.text || '').trim();
      if (text.length < minLen || text.length > maxLen) return;
      if (/^[\d\s.,!?~\-—…、。！？·]+$/.test(text)) return;
      if (/^(哈+|啊+|awsl|前排|打卡|来了)$/i.test(text)) return;
      var k = Math.floor(d.t / bucket);
      var b = buckets[k] || (buckets[k] = { counts: {}, best: '' });
      b.counts[text] = (b.counts[text] || 0) + 1;
      if (!b.best) b.best = text;
    });
    return normalizeCues(Object.keys(buckets).map(function (k) {
      var b = buckets[k], best = '', n = -1;
      for (var txt in b.counts) {
        var c = b.counts[txt];
        if (c > n || (c === n && txt.length < best.length)) { n = c; best = txt; }
      }
      var from = Number(k) * bucket;
      return { from: from, to: from + bucket, text: best };
    }).filter(function (c) { return c.text; }));
  }

  // ---------- 运行时 ----------
  var state = {
    mode: 'off', bvid: '', aid: '', cid: 0, tracks: [], cues: [], merged: [],
    source: 'cc', lang: 'zh', sourceLang: '', overlay: null, btn: null, readBtn: null,
    raf: 0, rvfcId: 0, useRVFC: false, loading: false, translating: false, error: '', statusText: '',
    prefix: 'biliopt'
  };

  function deps() { return root.__bilioptSubtitleDeps || {}; }
  function cls(suffix) { return (state.prefix || 'biliopt') + '-sub-' + suffix; }
  function log() { var d = deps(); if (d.log) d.log.apply(null, arguments); }
  function notifyStatus() {
    syncProbe();
    var d = deps();
    if (d.onStatus) {
      try {
        d.onStatus({
          mode: state.mode, source: state.source, lang: state.lang,
          count: state.merged.length, loading: state.loading, translating: state.translating,
          asrRunning: asr.running, error: state.error, statusText: state.statusText
        });
      } catch (e) {}
    }
  }

  function fmt(t) {
    var m = Math.floor(t / 60), s = t % 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }

  function cacheKey(tag) {
    var d = deps();
    var target = tag || (d.target && d.target()) || 'zh-CN';
    var id = state.bvid || ('av' + (state.aid || '0'));
    return (state.prefix || 'biliopt') + '.sub.' + id + '.' + (state.cid || 0) + '.' + target;
  }

  function asrCacheKey() {
    var id = state.bvid || ('av' + (state.aid || '0'));
    return (state.prefix || 'biliopt') + '.asr.' + id + '.' + (state.cid || 0);
  }

  function isBadSparseCache(segs, dur) {
    if (!Array.isArray(segs) || !segs.length) return true;
    var dSec = Number(dur) || 0;
    if (dSec >= 20 && segs.length <= 2) return true;
    return false;
  }

  function loadAsrCache() {
    try {
      var k = asrCacheKey();
      var raw = root.localStorage && localStorage.getItem(k);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (obj && isBadSparseCache(obj.segs, obj.dur)) {
        try { localStorage.removeItem(k); } catch (e2) {}
        return null;
      }
      if (obj && Array.isArray(obj.segs) && obj.segs.length) return obj;
    } catch (e) { /* ignore */ }
    return null;
  }

  function saveAsrCache(segs, dur, language) {
    if (isBadSparseCache(segs, dur)) return;
    try {
      var prefix = (state.prefix || 'biliopt') + '.asr.';
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(prefix) === 0) keys.push(k);
      }
      if (keys.length >= 6) {
        keys.sort(function (a, b) {
          var ta = 0, tb = 0;
          try { ta = JSON.parse(localStorage.getItem(a)).at || 0; tb = JSON.parse(localStorage.getItem(b)).at || 0; } catch (e) {}
          return ta - tb;
        });
        while (keys.length >= 6) { localStorage.removeItem(keys.shift()); }
      }
      localStorage.setItem(asrCacheKey(), JSON.stringify({ segs: segs, dur: dur || 0, language: language || '', at: Date.now() }));
    } catch (e) { /* ignore */ }
  }

  function loadCachedAi(target) {
    try {
      var raw = root.localStorage && localStorage.getItem(cacheKey(target));
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (obj && obj.n === state.cues.length && Array.isArray(obj.t)) return obj.t;
    } catch (e) { /* ignore */ }
    return null;
  }

  function saveCachedAi(texts, target) {
    try {
      localStorage.setItem(cacheKey(target), JSON.stringify({ n: state.cues.length, t: texts, at: Date.now() }));
    } catch (e) { /* ignore */ }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function ensureOverlay() {
    if (state.overlay && state.overlay.isConnected) return state.overlay;
    var host = document.querySelector('.bpx-player-video-wrap')
      || document.querySelector('.bilibili-player-video')
      || document.querySelector('#bilibili-player')
      || document.querySelector('.bpx-player-container');
    if (!host) return null;
    var el = document.createElement('div');
    el.className = cls('dual');
    // 中文翻译行在前（上方突出显示），原文行在后（下方双语对照）
    el.innerHTML =
      '<div class="' + cls('line') + ' ' + cls('ai') + '"><i>' + esc(_t('sub.tag.ai')) + '</i><span></span></div>' +
      '<div class="' + cls('line') + ' ' + cls('human') + '"><i>' + esc(_t('sub.tag.orig')) + '</i><span></span></div>';
    host.appendChild(el);
    state.overlay = el;
    return el;
  }

  function setTags(aiLabel, humanLabel) {
    if (!state.overlay) return;
    var aTag = state.overlay.querySelector('.' + cls('ai') + ' i');
    var hTag = state.overlay.querySelector('.' + cls('human') + ' i');
    if (aTag && aiLabel) aTag.textContent = aiLabel;
    if (hTag && humanLabel) hTag.textContent = humanLabel;
  }

  function render(t) {
    var el = state.overlay;
    if (!el) return;
    if (state.mode === 'off') { el.style.display = 'none'; return; }
    el.style.display = '';
    var cue = activeCueAt(state.merged, t);

    var aRow = el.querySelector('.' + cls('ai'));
    var hRow = el.querySelector('.' + cls('human'));
    var aEl = aRow && aRow.querySelector('span');
    var hEl = hRow && hRow.querySelector('span');

    var hText = cue ? cue.human : '';
    var aText = cue ? cue.ai : '';

    var isBilingual = state.lang === 'non-zh' || !!(cue && cue.ai && cue.human && cue.ai !== cue.human);

    if (state.source === 'danmaku' && !hText && cue) {
      hText = '';
    }

    // 状态提示（未加载出当前时刻台词时）
    if (!cue) {
      if (state.loading || asr.running || state.translating) {
        var waited = asr.t0 ? Math.round((Date.now() - asr.t0) / 1000) : 0;
        var msg = state.statusText || (asr.running ? _t('sub.status.asrRunning', { sec: waited }) : _t('sub.status.loading'));
        if (state.mode === 'human') hText = msg;
        else aText = msg;
      } else if (state.error) {
        if (state.mode === 'human') hText = state.error;
        else aText = state.error;
      } else if (state.merged.length) {
        // 间歇无台词时保持安静，不遮挡画面
      }
    }

    var showAi = false;
    var showHuman = false;
    if (state.mode === 'both') {
      if (aText && hText && isBilingual) {
        showAi = true;
        showHuman = true;
      } else if (aText && !hText) {
        showAi = true;
      } else if (hText) {
        showHuman = true;
      }
    } else if (state.mode === 'human') {
      if (!hText && aText) { hText = aText; }
      showHuman = !!hText;
    } else if (state.mode === 'ai') {
      if (!aText && hText) { aText = hText; }
      showAi = !!aText;
    }

    el.classList.toggle(cls('dual--bilingual'), !!(showAi && showHuman));
    if (aRow) aRow.style.display = showAi ? '' : 'none';
    if (hRow) hRow.style.display = showHuman ? '' : 'none';
    if (aEl) aEl.textContent = aText || '';
    if (hEl) hEl.textContent = hText || '';
  }

  function tick() {
    var d = deps();
    var v = d.video && d.video();
    if (v) render(v.currentTime || 0);
    schedule();
  }

  function schedule() {
    if (state.mode === 'off') return;
    if (state.raf) { clearTimeout(state.raf); state.raf = 0; }
    state.raf = setTimeout(function () {
      state.raf = 0;
      tick();
    }, 120);
  }

  function stopLoop() {
    if (state.raf) { clearTimeout(state.raf); state.raf = 0; }
    var d = deps();
    var v = d.video && d.video();
    if (v && v.cancelVideoFrameCallback && state.rvfcId) {
      try { v.cancelVideoFrameCallback(state.rvfcId); } catch (e) { /* ignore */ }
    }
    state.rvfcId = 0;
  }

  function updateButtonsUi() {
    syncModeLabels();
    if (state.btn) {
      var modeText = 'CC ' + modeLabel(state.mode);
      var ccLabel = state.btn.querySelector ? state.btn.querySelector('.biliopt-sub-cc-label') : null;
      if (ccLabel) ccLabel.textContent = modeText; else state.btn.textContent = modeText;
      state.btn.classList.toggle('on', state.mode !== 'off');
      state.btn.title = _t('sub.ccTip');
    }
    if (state.readBtn) {
      var readText = state.loading ? _t('sub.reading') : _t('sub.read');
      var readLabel = state.readBtn.querySelector ? state.readBtn.querySelector('.biliopt-sub-read-label') : null;
      if (readLabel) readLabel.textContent = readText; else state.readBtn.textContent = readText;
      state.readBtn.classList.toggle('on', state.merged.length > 0 && state.mode !== 'off');
      state.readBtn.title = _t('sub.readTip');
    }
  }

  function refreshLocale() {
    syncModeLabels();
    updateButtonsUi();
    if (state.overlay) {
      if (state.source === 'danmaku') setTags(_t('sub.tag.aiDanmaku'), _t('sub.tag.orig'));
      else if (state.lang === 'non-zh') {
        setTags(state.source === 'asr' ? _t('sub.tag.aiAsr') : (state.source === 'file' ? _t('sub.tag.aiFile') : _t('sub.tag.ai')), _t('sub.tag.orig'));
      } else {
        setTags(state.source === 'asr' ? _t('sub.tag.voice') : _t('sub.tag.ai'), state.source === 'asr' ? _t('sub.tag.voice') : (state.source === 'file' ? _t('sub.tag.file') : _t('sub.tag.sub')));
      }
    }
    var d = deps();
    var v = d.video && d.video();
    if (v) render(v.currentTime || 0);
    notifyStatus();
  }

  function applyMode(mode, persist) {
    state.mode = MODES.indexOf(mode) >= 0 ? mode : 'off';
    var d = deps();
    if (persist && d.persistMode) d.persistMode(state.mode);
    updateButtonsUi();
    ensureOverlay();
    if (state.mode === 'off') {
      stopLoop(); stopAsr();
      if (state.overlay) state.overlay.style.display = 'none';
      notifyStatus();
      return;
    }
    if (!state.merged.length && !state.loading && !asr.running) {
      bootstrap();
    }
    if (state.overlay) state.overlay.style.display = '';
    notifyStatus();
    var v = d.video && d.video();
    state.useRVFC = !!(v && v.requestVideoFrameCallback);
    stopLoop();
    schedule();
  }

  var btnTimer = 0, btnObserver = null, btnTries = 0;

  // 「读视频」放到视频操作栏，和点赞 / 投币 / 收藏 / 分享同一排（不再悬浮在播放器上）
  function makeReadToolbarNode() {
    var wrap = document.createElement('div');
    wrap.className = 'toolbar-left-item-wrap biliopt-sub-read-wrap';
    var item = document.createElement('div');
    item.className = 'video-toolbar-left-item biliopt-sub-read-tool';
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', '0');
    item.setAttribute('title', _t('sub.readTip'));
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS ? document.createElementNS(NS, 'svg') : document.createElement('svg');
    svg.setAttribute('width', '36');
    svg.setAttribute('height', '36');
    svg.setAttribute('viewBox', '0 0 36 36');
    svg.setAttribute('class', 'video-toolbar-item-icon biliopt-sub-read-icon');
    var path = document.createElementNS ? document.createElementNS(NS, 'path') : document.createElement('path');
    path.setAttribute('fill', 'currentColor');
    path.setAttribute('d', 'M7 8h22a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V11a3 3 0 0 1 3-3zm2 6v2h18v-2H9zm0 4v2h12v-2H9zm0 4v2h8v-2H9z');
    svg.appendChild(path);
    var label = document.createElement('span');
    label.className = 'video-toolbar-item-text biliopt-sub-read-label';
    label.textContent = state.loading ? _t('sub.reading') : _t('sub.read');
    item.appendChild(svg);
    item.appendChild(label);
    wrap.appendChild(item);
    item.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      manualRead();
    });
    item.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); manualRead(); }
    });
    return { wrap: wrap, item: item };
  }

  // CC 双语字幕开关也放到操作栏（读视频右侧），不再做悬浮胶囊
  function makeCcToolbarNode() {
    var wrap = document.createElement('div');
    wrap.className = 'toolbar-left-item-wrap biliopt-sub-cc-wrap';
    var item = document.createElement('div');
    item.className = 'video-toolbar-left-item biliopt-sub-cc-tool';
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', '0');
    item.setAttribute('title', _t('sub.ccTipShort'));
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS ? document.createElementNS(NS, 'svg') : document.createElement('svg');
    svg.setAttribute('width', '36');
    svg.setAttribute('height', '36');
    svg.setAttribute('viewBox', '0 0 36 36');
    svg.setAttribute('class', 'video-toolbar-item-icon biliopt-sub-cc-icon');
    var rect = document.createElementNS ? document.createElementNS(NS, 'rect') : document.createElement('rect');
    rect.setAttribute('x', '5'); rect.setAttribute('y', '10'); rect.setAttribute('width', '26'); rect.setAttribute('height', '16');
    rect.setAttribute('rx', '4'); rect.setAttribute('fill', 'none'); rect.setAttribute('stroke', 'currentColor'); rect.setAttribute('stroke-width', '1.8');
    var txt = document.createElementNS ? document.createElementNS(NS, 'text') : document.createElement('text');
    txt.setAttribute('x', '18'); txt.setAttribute('y', '23'); txt.setAttribute('text-anchor', 'middle');
    txt.setAttribute('font-size', '10'); txt.setAttribute('font-weight', '700'); txt.setAttribute('fill', 'currentColor');
    txt.textContent = 'CC';
    svg.appendChild(rect); svg.appendChild(txt);
    var label = document.createElement('span');
    label.className = 'video-toolbar-item-text biliopt-sub-cc-label';
    label.textContent = 'CC ' + modeLabel(state.mode);
    item.appendChild(svg);
    item.appendChild(label);
    wrap.appendChild(item);
    item.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      applyMode(cycleMode(state.mode), true);
    });
    item.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); applyMode(cycleMode(state.mode), true); }
    });
    return { wrap: wrap, item: item };
  }

  function findToolbarBar() {
    return document.querySelector('#arc_toolbar_report')
      || document.querySelector('.video-toolbar-container')
      || document.querySelector('.video-toolbar-v1')
      || document.querySelector('.playlist-video-toolbar')
      || (function () {
        var left = document.querySelector('.video-toolbar-left');
        return left ? (left.parentNode || left) : null;
      })();
  }

  function findShareAnchor(bar) {
    if (!bar || !bar.querySelector) return null;
    var share = bar.querySelector('.video-share-wrap, .video-share');
    if (!share) return null;
    return share.closest ? (share.closest('.toolbar-left-item-wrap') || share) : share;
  }

  function insertCcToolbar() {
    var bar = findToolbarBar();
    if (!bar) return false;
    var old = bar.querySelector('.biliopt-sub-cc-tool');
    if (old) { state.btn = old; updateButtonsUi(); return true; }
    var readWrap = bar.querySelector('.biliopt-sub-read-wrap');
    var anchor = readWrap || findShareAnchor(bar);
    var node = makeCcToolbarNode();
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(node.wrap, anchor.nextSibling);
    } else {
      var host = bar.querySelector('.video-toolbar-left') || bar.querySelector('.toolbar-left') || bar;
      if (!host || !host.appendChild) return false;
      host.appendChild(node.wrap);
    }
    state.btn = node.item;
    updateButtonsUi();
    return true;
  }

  function insertReadToolbar() {
    var bar = findToolbarBar();
    if (!bar) return false;
    var old = bar.querySelector('.biliopt-sub-read-tool');
    if (old) {
      state.readBtn = old;
      updateButtonsUi();
      insertCcToolbar();
      return true;
    }
    var shareWrap = findShareAnchor(bar);
    var node = makeReadToolbarNode();
    if (shareWrap && shareWrap.parentNode) {
      shareWrap.parentNode.insertBefore(node.wrap, shareWrap.nextSibling);
    } else {
      var host = bar.querySelector('.video-toolbar-left') || bar.querySelector('.toolbar-left') || bar;
      if (!host || !host.appendChild) return false;
      host.appendChild(node.wrap);
    }
    state.readBtn = node.item;
    updateButtonsUi();
    insertCcToolbar();
    return true;
  }

  function insertPlayerControlFallback() {
    var ctrl = document.querySelector('.bpx-player-control-bottom-right');
    if (!ctrl || !ctrl.appendChild) return false;
    if (!ctrl.querySelector('.biliopt-sub-read-tool')) {
      var rn = makeReadToolbarNode();
      rn.wrap.classList.add('biliopt-sub-ctrl-fallback');
      ctrl.insertBefore(rn.wrap, ctrl.firstChild || null);
      state.readBtn = rn.item;
    }
    if (!ctrl.querySelector('.biliopt-sub-cc-tool')) {
      var cn = makeCcToolbarNode();
      cn.wrap.classList.add('biliopt-sub-ctrl-fallback');
      ctrl.insertBefore(cn.wrap, ctrl.firstChild || null);
      state.btn = cn.item;
    }
    updateButtonsUi();
    return !!(state.readBtn && state.readBtn.isConnected && state.btn && state.btn.isConnected);
  }

  // 操作栏出现前只重试插入，不再生成任何悬浮按钮
  function insertIntoBar() {
    var oldFloat = document.querySelector('.' + cls('toggle--float'));
    if (oldFloat) oldFloat.remove();
    var oldFloatRead = document.querySelector('.' + cls('read--float'));
    if (oldFloatRead) oldFloatRead.remove();
    var oldBarRead = document.querySelector('.bpx-player-control-bottom-right .' + cls('read'));
    if (oldBarRead) oldBarRead.remove();
    var oldToggles = document.querySelectorAll('.' + cls('toggle'));
    for (var i = 0; i < oldToggles.length; i++) {
      var oldToggle = oldToggles[i];
      if (oldToggle.id !== 'biliopt-sub-toggle' || !oldToggle.closest || !oldToggle.closest('#arc_toolbar_report, .video-toolbar-container, .video-toolbar-v1, .playlist-video-toolbar')) {
        if (oldToggle.parentNode) oldToggle.parentNode.removeChild(oldToggle);
      }
    }
    var okRead = insertReadToolbar();
    var okCc = insertCcToolbar();
    updateButtonsUi();
    return !!(okRead && okCc && state.readBtn && state.readBtn.isConnected && state.btn && state.btn.isConnected);
  }

  function insertFloating() {
    return insertIntoBar();
  }

  function watchControlBar() {
    if (btnObserver) return;
    var rootEl = document.querySelector('.bpx-player-container') || document.body;
    if (!rootEl || !rootEl.nodeType) return;
    btnObserver = new MutationObserver(function () {
      if (!state.btn || !state.btn.isConnected || state.btn.classList.contains(cls('toggle--float'))) {
        insertIntoBar();
      }
      if (!state.readBtn || !state.readBtn.isConnected) insertReadToolbar();
    });
    try {
      btnObserver.observe(rootEl, { childList: true, subtree: true });
    } catch (e) { /* ignore */ }
  }

  function ensureButton() {
    watchControlBar();
    insertReadToolbar();
    insertCcToolbar();
    if (state.btn && state.btn.isConnected && state.readBtn && state.readBtn.isConnected) return state.btn;
    if (btnTimer) return state.btn || null;
    btnTries = 0;
    btnTimer = setInterval(function () {
      btnTries++;
      insertReadToolbar();
      insertCcToolbar();
      if (state.btn && state.btn.isConnected && state.readBtn && state.readBtn.isConnected) {
        clearInterval(btnTimer); btnTimer = 0; btnTries = 0; return;
      }
      if (btnTries >= 10) {
        if (insertPlayerControlFallback()) {
          clearInterval(btnTimer); btnTimer = 0; btnTries = 0; return;
        }
      }
      if (btnTries > 40) { clearInterval(btnTimer); btnTimer = 0; }
    }, 500);
    return state.btn || null;
  }

  function isMusicTitle(title) {
    var s = String(title || '');
    if (!s) return false;
    return /\b(?:mv|mtv|pv|official\s*(?:music\s*)?video|music\s*video|official\s*audio|lyrics?|cover|live|op|ed|ost|amv|mad|feat\.?|ver\.?|tv\s*size|full\s*ver|acoustic|remix|the\s*first\s*take|music\s*clip)\b|歌ってみた|弾いてみた|叩いてみた|ボカロ|アニソン|キャラソン|主題歌|挿入歌|歌枠|歌回|歌杂|生歌|手书|手描き|音MAD|翻唱|原唱|填词|空耳|插曲|主题曲|片头曲|片尾曲|角色歌|歌曲|音乐|音楽|música|musica|合唱|独唱|vocal|ニコカラ|唱见|粤语歌|粵語歌|粤语版|粵語版|粤语老歌|广东歌|廣東歌|港乐|港樂|台语歌|台語歌|闽南语歌|閩南語歌|浪子回头|浪子回頭|爱拼才会赢|愛拚才會贏/i.test(s);
  }

  function currentVideoMeta() {
    var d = deps();
    var meta = (d.videoMeta && d.videoMeta()) || {};
    var title = String(meta.title || '').trim();
    return {
      title: title,
      author: String(meta.author || '').trim(),
      isMusic: isMusicTitle(title)
    };
  }

  // ---------- 翻译与双语装配 ----------
  function translateAll(cues, target, onBatch, sourceLang) {
    var d = deps();
    if (!d.translate) return Promise.resolve([]);
    var texts = cues.map(function (c) { return c.text; });
    var out = new Array(texts.length);
    var batch = 10;
    var memo = Object.create(null);
    var chain = Promise.resolve();
    var meta = currentVideoMeta();
    var trOpts = {
      sourceLang: sourceLang || 'auto',
      contextMode: true,
      videoTitle: meta.title,
      isMusic: meta.isMusic
    };
    for (var i = 0; i < texts.length; i += batch) {
      (function (start) {
        chain = chain.then(function () {
          var slice = texts.slice(start, start + batch);
          var uniqueSlice = [];
          var uniqueMap = Object.create(null);
          for (var u = 0; u < slice.length; u++) {
            var key = String(slice[u] == null ? '' : slice[u]).trim();
            if (!key || /^[\d\s.,!?;:'"()\-~…]+$/.test(key)) continue;
            if (memo[key] != null) continue;
            if (!uniqueMap[key]) {
              uniqueMap[key] = true;
              uniqueSlice.push(slice[u]);
            }
          }
          var hasValue = function (arr) {
            if (!Array.isArray(arr) || !arr.length) return false;
            for (var x = 0; x < arr.length; x++) {
              var v = arr[x] && (arr[x].translated || arr[x]);
              if (v && String(v).trim()) return true;
            }
            return false;
          };
          var p = uniqueSlice.length
            ? Promise.resolve()
              .then(function () { return d.translate(uniqueSlice, target, trOpts); })
              .catch(function () { return []; })
              .then(function (res) {
                if (hasValue(res)) return res;
                // 单批失败或返回空时自动回退纯 Google 再试一次，防止间奏后整批断译
                var retryOpts = Object.assign({}, trOpts, { engine: 'google' });
                return Promise.resolve()
                  .then(function () { return d.translate(uniqueSlice, target, retryOpts); })
                  .catch(function () { return []; });
              })
            : Promise.resolve([]);
          return p.then(function (res) {
            for (var m = 0; m < uniqueSlice.length; m++) {
              var kKey = String(uniqueSlice[m] == null ? '' : uniqueSlice[m]).trim();
              var val = (res && res[m] && (res[m].translated || res[m])) || '';
              if (val) memo[kKey] = val;
            }
            var batchOut = new Array(slice.length);
            for (var k = 0; k < slice.length; k++) {
              var sKey = String(slice[k] == null ? '' : slice[k]).trim();
              var tr = memo[sKey] || '';
              out[start + k] = tr;
              batchOut[k] = tr;
            }
            if (typeof onBatch === 'function') onBatch(start, batchOut);
          }).catch(function () { /* 单批失败保留空 */ });
        });
      })(i);
    }
    return chain.then(function () { return out; });
  }

  function autoBilingualEnabled() {
    var d = deps();
    return d.autoBilingual ? !!d.autoBilingual() : true;
  }

  function chineseTranslateTarget() {
    var d = deps();
    var t = (d.target && d.target()) || 'zh-CN';
    return isChineseTarget(t) ? t : 'zh-CN';
  }

  // 根据 cues 语言决定是否翻译并装配双语
  async function finalizeCues(cues, langHint, sourceKind, existingZhCues, opts) {
    opts = opts || {};
    state.cues = normalizeCues(cues || []);
    if (!state.cues.length) {
      state.merged = [];
      return false;
    }
    state.source = sourceKind || 'cc';
    state.sourceLang = langHint || '';
    var detected = detectCuesLanguage(state.cues, langHint);
    state.lang = detected;

    var d = deps();
    var userTarget = (d.target && d.target()) || 'zh-CN';
    var needZhForNonZh = detected === 'non-zh' && autoBilingualEnabled();
    var needForeignForZh = detected === 'zh' && !isChineseTarget(userTarget);

    if (needZhForNonZh) {
      var zhTarget = chineseTranslateTarget();
      var effLangHint = langHint;
      var yueStatFin = countCantoneseCues(state.cues);
      var nanStatFin = countHokkienCues(state.cues);
      var hintNormFin = String(langHint || '').trim().toLowerCase().replace(/^ai-/, '');
      if (!hintNormFin || hintNormFin === 'auto' || /^zh/.test(hintNormFin)) {
        if (yueStatFin.yueCount > 0) effLangHint = 'yue';
        else if (nanStatFin.nanCount > 0) effLangHint = 'nan';
      }
      var aiTexts = null;
      if (existingZhCues && existingZhCues.length) {
        var aligned = alignTracksByTime(state.cues, existingZhCues);
        var missCount = aligned.filter(function (x) { return !x; }).length;
        if (missCount <= Math.floor(state.cues.length * 0.25)) {
          aiTexts = aligned;
        }
      }
      if (!aiTexts && !opts.skipCache) {
        aiTexts = loadCachedAi(zhTarget);
      }
      if (!aiTexts) {
        var progSeq = (state._progSeq = (state._progSeq || 0) + 1);
        state.translating = true;
        state.statusText = _t('sub.status.translatingBi');
        state.merged = mergeTracks(state.cues, []);
        setTags(sourceKind === 'asr' ? _t('sub.tag.aiAsr') : (sourceKind === 'file' ? _t('sub.tag.aiFile') : _t('sub.tag.ai')), _t('sub.tag.orig'));
        ensureOverlay();
        var vProg = d.video && d.video();
        if (vProg) render(vProg.currentTime || 0);
        notifyStatus();
        var doneCount = 0;
        aiTexts = await translateAll(state.cues, zhTarget, function (start, sliceRes) {
          if (progSeq !== state._progSeq) return;
          doneCount += sliceRes.length;
          for (var k = 0; k < sliceRes.length; k++) {
            if (state.merged[start + k] && sliceRes[k]) {
              state.merged[start + k].ai = sliceRes[k];
            }
          }
          state.statusText = _t('sub.status.translatingBiProg', { done: Math.min(doneCount, state.cues.length), total: state.cues.length });
          var vv = d.video && d.video();
          if (vv) render(vv.currentTime || 0);
          notifyStatus();
        }, effLangHint);
        state.translating = false;
        if (aiTexts && aiTexts.some(Boolean)) saveCachedAi(aiTexts, zhTarget);
      }
      state.merged = mergeTracks(state.cues, aiTexts || []);
      setTags(sourceKind === 'asr' ? _t('sub.tag.aiAsr') : (sourceKind === 'file' ? _t('sub.tag.aiFile') : _t('sub.tag.ai')), _t('sub.tag.orig'));
      // 非中文自动切到双语显示（除非用户明确切了只看原文/只看中译）
      if (state.mode === 'off') {
        state.mode = 'both';
        if (d.persistMode) d.persistMode('both');
      }
    } else if (needForeignForZh) {
      var cachedF = opts.skipCache ? null : loadCachedAi(userTarget);
      if (!cachedF) {
        state.translating = true;
        state.statusText = _t('sub.status.translating');
        notifyStatus();
        cachedF = await translateAll(state.cues, userTarget, null, langHint);
        state.translating = false;
        if (cachedF && cachedF.some(Boolean)) saveCachedAi(cachedF, userTarget);
      }
      state.merged = mergeTracks(state.cues, cachedF || []);
      setTags(_t('sub.tag.tr'), _t('sub.tag.zh'));
    } else {
      state.merged = state.cues.map(function (c) {
        return { from: c.from, to: c.to, human: c.text, ai: '' };
      });
      setTags(sourceKind === 'asr' ? _t('sub.tag.voice') : _t('sub.tag.ai'), sourceKind === 'asr' ? _t('sub.tag.voice') : (sourceKind === 'file' ? _t('sub.tag.file') : _t('sub.tag.sub')));
    }

    state.statusText = '';
    state.error = '';
    updateButtonsUi();
    ensureOverlay();
    var v = d.video && d.video();
    if (v) render(v.currentTime || 0);
    if (state.mode !== 'off') { stopLoop(); schedule(); }
    notifyStatus();
    return true;
  }

  // ---------- 读取 B 站视频（ID 解析 + CC 字幕 + 音轨 ASR + 弹幕兜底） ----------
  async function ensureVideoIds() {
    var d = deps();
    if (d.resolveIds) {
      try {
        var info = await d.resolveIds(state.bvid, state.aid, state.cid);
        if (info) {
          if (info.bvid) state.bvid = info.bvid;
          if (info.aid) state.aid = String(info.aid);
          if (info.cid && Number(info.cid) > 100) state.cid = Number(info.cid);
        }
      } catch (e) { /* ignore */ }
    }
    return { bvid: state.bvid, aid: state.aid, cid: state.cid };
  }

  async function fetchSubtitleJson(url) {
    var u = String(url || '');
    if (!u) return null;
    if (u.indexOf('//') === 0) u = 'https:' + u;
    var d = deps();
    if (d.fetchSubtitleJson) {
      try {
        var res = await d.fetchSubtitleJson(u);
        if (res) return res;
      } catch (e) { /* fallback */ }
    }
    var r = await fetch(u, { credentials: 'omit' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  }

  async function fetchPlayerSubtitles() {
    var d = deps();
    var ids = await ensureVideoIds();
    var params = {};
    if (ids.bvid) params.bvid = ids.bvid;
    else if (ids.aid) params.aid = ids.aid;
    else return [];
    if (ids.cid) params.cid = String(ids.cid);

    var j = null;
    if (d.wbiSigned) {
      try { j = await d.wbiSigned('/x/player/wbi/v2', params); } catch (e) { j = null; }
    }
    if (!j || j.code !== 0) {
      try {
        var qs = new URLSearchParams(params).toString();
        var r = await fetch('https://api.bilibili.com/x/player/v2?' + qs, { credentials: 'include' });
        if (r.ok) j = await r.json();
      } catch (e) { /* ignore */ }
    }
    return (j && j.data && j.data.subtitle && j.data.subtitle.subtitles) || [];
  }

  function fallbackDanmaku() {
    var d = deps();
    if (!d.danmaku || !state.cid) {
      state.error = _t('sub.err.noCcNoDanmakuAsr');
      return Promise.resolve(false);
    }
    state.statusText = _t('sub.status.danmaku');
    notifyStatus();
    return d.danmaku(state.cid).then(function (xml) {
      var list = parseDanmakuXml(xml);
      var cues = buildDanmakuCues(list);
      if (!cues.length) {
        state.error = _t('sub.err.noCcNoDanmaku');
        return false;
      }
      state.cues = cues;
      state.lang = detectCuesLanguage(cues, 'zh');
      state.merged = cues.map(function (c) { return { from: c.from, to: c.to, human: '', ai: c.text }; });
      state.source = 'danmaku';
      setTags(_t('sub.tag.aiDanmaku'), _t('sub.tag.orig'));
      state.error = '';
      state.statusText = '';
      return true;
    });
  }

  async function bootstrap(opts) {
    opts = opts || {};
    var d = deps();
    if (state.loading && !opts.force) return;
    state.loading = true;
    state.error = '';
    state.statusText = _t('sub.status.loadingInfo');
    updateButtonsUi();
    ensureOverlay();
    notifyStatus();

    try {
      // 1. 先尝试读取 B 站 CC 字幕（除非用户指定强制走音轨 ASR）
      if (!opts.preferAsr) {
        var subs = await fetchPlayerSubtitles();
        state.tracks = subs;
        if (subs.length) {
          var officialZh = subs.find(function (t) {
            return t && (t.subtitle_url || t.url) && isZhTrack(t) && !isAiTrack(t);
          });
          if (officialZh && isChineseTarget((d.target && d.target()) || 'zh-CN') && state.mode !== 'both') {
            var zhOnlyJson = await fetchSubtitleJson(officialZh.subtitle_url || officialZh.url);
            var zhOnlyCues = parseSubtitleBody(zhOnlyJson);
            if (zhOnlyCues.length) {
              await finalizeCues(zhOnlyCues, officialZh.lan || officialZh.lang, 'cc', null);
              return;
            }
          }
          var pair = pickTracksPair(subs);
          if (pair.origTrack) {
            var origJson = await fetchSubtitleJson(pair.origTrack.subtitle_url || pair.origTrack.url);
            var origCues = parseSubtitleBody(origJson);
            var zhCues = null;
            if (pair.zhTrack) {
              try {
                var zhJson = await fetchSubtitleJson(pair.zhTrack.subtitle_url || pair.zhTrack.url);
                zhCues = parseSubtitleBody(zhJson);
              } catch (e) { zhCues = null; }
            }
            if (origCues.length) {
              await finalizeCues(origCues, pair.origTrack.lan || pair.origTrack.lang, 'cc', zhCues);
              return;
            }
          }
          var pick = pair.zhTrack || pickTrack(subs, (d.target && d.target()) || 'zh');
          if (pick) {
            var json = await fetchSubtitleJson(pick.subtitle_url || pick.url);
            var cues = parseSubtitleBody(json);
            if (cues.length) {
              await finalizeCues(cues, pick.lan || pick.lang, 'cc', null);
              return;
            }
          }
        }
      }

      // 2. 没有 CC 字幕：若配置允许语音识别（或用户主动「读视频」），直读音轨 ASR
      if (aiSource() === 'asr' || opts.fromManual) {
        state.loading = false;
        updateButtonsUi();
        if (!startAsrViaUrl({ skipCache: !!(opts.force || opts.fromManual) })) startAsr();
        return;
      }

      // 3. 退到弹幕兜底
      await fallbackDanmaku();
    } catch (e) {
      state.error = _t('sub.err.readFailed', { msg: (e && e.message) || e });
    } finally {
      state.loading = false;
      state.statusText = '';
      updateButtonsUi();
      if (!state.merged.length && !asr.running && state.mode !== 'off' && !state.error) {
        state.error = _t('sub.err.noCcHint');
      }
      notifyStatus();
      log('subtitle dual:', state.mode, state.merged.length, state.error);
    }
  }

  // 人工触发读取当前 B 站视频
  function manualRead(opts) {
    opts = opts || {};
    var d = deps();
    stopAsr();
    state.cues = [];
    state.merged = [];
    state.tracks = [];
    state.error = '';
    if (state.mode === 'off') {
      state.mode = 'both';
      if (d.persistMode) d.persistMode('both');
    }
    updateButtonsUi();
    ensureOverlay();
    if (state.overlay) state.overlay.style.display = '';
    var v = d.video && d.video();
    state.useRVFC = !!(v && v.requestVideoFrameCallback);
    stopLoop();
    schedule();
    return bootstrap({ force: true, fromManual: true, preferAsr: !!opts.preferAsr });
  }

  // 人工导入本地字幕文件（.srt / .vtt / .ass / .bcc / .json / .lrc）
  async function loadLocalSubtitle(rawText, filename) {
    var d = deps();
    stopAsr();
    var cues = parseSubtitleText(rawText, filename);
    if (!cues.length) {
      state.error = _t('sub.err.parseFailed');
      ensureOverlay();
      if (state.overlay) state.overlay.style.display = '';
      notifyStatus();
      return false;
    }
    if (state.mode === 'off') {
      state.mode = 'both';
      if (d.persistMode) d.persistMode('both');
    }
    ensureOverlay();
    if (state.overlay) state.overlay.style.display = '';
    await finalizeCues(cues, '', 'file', null);
    var v = d.video && d.video();
    state.useRVFC = !!(v && v.requestVideoFrameCallback);
    stopLoop();
    schedule();
    return true;
  }

  function resetVideoState() {
    stopLoop();
    stopAsr();
    if (btnTimer) { clearInterval(btnTimer); btnTimer = 0; }
    state.cues = [];
    state.merged = [];
    state.tracks = [];
    state.error = '';
    state.statusText = '';
    state.loading = false;
    state.translating = false;
    state.lang = 'zh';
    state.sourceLang = '';
    state.source = 'cc';
    asr.via = '';
    asr.running = false;
    asr.t0 = 0;
    asr.emptySlices = 0;
    asr.seq = (asr.seq || 0) + 1;
  }

  function init(opts) {
    opts = opts || {};
    if (opts.prefix) state.prefix = opts.prefix;
    var nextBvid = opts.bvid || '';
    var nextAid = opts.aid ? String(opts.aid) : '';
    var nextCid = Number(opts.cid) || 0;
    var changed = nextBvid !== state.bvid || nextAid !== state.aid || (nextCid > 100 && state.cid > 100 && nextCid !== state.cid);
    if (changed) resetVideoState();

    state.bvid = nextBvid;
    state.aid = nextAid;
    state.cid = nextCid;
    state.mode = MODES.indexOf(opts.mode) >= 0 ? opts.mode : 'off';
    ensureButton();
    updateButtonsUi();
    if (!state.bvid && !state.aid) return;
    if (state.mode !== 'off') {
      bootstrap().then(function () { applyMode(state.mode, false); });
    }
  }

  // ---------- 语音识别轨（直读视频音轨 / 实时抓流 → 非中文自动双语翻译） ----------
  var ASR_WINDOW = 12;
  var ASR_MIN_BYTES = 1200;
  var asr = { running: false, rec: null, timer: 0, offset: 0, busy: false, posted: 0, ok: 0, via: '', t0: 0, emptySlices: 0, seq: 0 };

  function asrUrl() {
    var d = deps();
    var u = (d.asrUrl && d.asrUrl()) || 'http://127.0.0.1:8091';
    return String(u).replace(/\/+$/, '');
  }

  function aiSource() {
    var d = deps();
    return (d.aiSource && d.aiSource()) || 'asr';
  }

  function shiftSegments(segs, offset) {
    var off = Number(offset) || 0;
    return (segs || []).map(function (s) {
      return {
        from: Number(s.start != null ? s.start : (s.from || 0)) + off,
        to: Number(s.end != null ? s.end : (s.to || 0)) + off,
        text: String(s.text == null ? '' : s.text).trim()
      };
    }).filter(function (c) { return c.text && c.to > c.from; });
  }

  function appendAsrCues(cues, langHint) {
    if (!cues || !cues.length) return state.merged;
    state.cues = normalizeCues((state.cues || []).concat(cues));
    if (langHint) state.sourceLang = langHint;
    var effectiveLang = langHint || state.sourceLang || '';
    var trackIsNonZh = detectCuesLanguage(state.cues, effectiveLang) === 'non-zh';
    // 保留已有翻译，新片段先填原文，非中文异步补翻译（含纯汉字日文句）
    var prevAiMap = {};
    for (var i = 0; i < state.merged.length; i++) {
      var m = state.merged[i];
      if (m && m.human && m.ai) prevAiMap[m.human] = m.ai;
    }
    var needTranslate = [];
    var needSet = Object.create(null);
    state.merged = state.cues.map(function (c) {
      var ai = prevAiMap[c.text] || '';
      var shouldTranslate = autoBilingualEnabled() && !ai && (trackIsNonZh || isChineseText(c.text) === false);
      if (shouldTranslate && !needSet[c.text]) {
        needSet[c.text] = true;
        needTranslate.push(c.text);
      }
      return { from: c.from, to: c.to, human: c.text, ai: ai };
    });
    if (trackIsNonZh || needTranslate.length) {
      state.lang = 'non-zh';
      setTags(_t('sub.tag.aiAsr'), _t('sub.tag.orig'));
    } else {
      state.lang = 'zh';
      setTags(_t('sub.tag.aiZhVoice'), _t('sub.tag.voice'));
    }
    state.source = 'asr';
    var d = deps();
    if (needTranslate.length && d.translate) {
      var meta = currentVideoMeta();
      var effAsrLang = effectiveLang || 'auto';
      var hintNormAsr = String(effAsrLang).trim().toLowerCase().replace(/^ai-/, '');
      if (!hintNormAsr || hintNormAsr === 'auto' || /^zh/.test(hintNormAsr)) {
        if (needTranslate.some(isCantoneseText)) effAsrLang = 'yue';
        else if (needTranslate.some(isHokkienText)) effAsrLang = 'nan';
      }
      var trOpts = {
        sourceLang: effAsrLang,
        contextMode: true,
        videoTitle: meta.title,
        isMusic: meta.isMusic
      };
      d.translate(needTranslate, chineseTranslateTarget(), trOpts).then(function (res) {
        var map = {};
        for (var k = 0; k < needTranslate.length; k++) {
          var tr = (res && res[k] && (res[k].translated || res[k])) || '';
          if (tr && tr !== needTranslate[k]) map[needTranslate[k]] = tr;
        }
        state.merged = state.merged.map(function (row) {
          if (!row.ai && map[row.human]) {
            return { from: row.from, to: row.to, human: row.human, ai: map[row.human] };
          }
          return row;
        });
        var v = d.video && d.video();
        if (v) render(v.currentTime || 0);
        notifyStatus();
      }).catch(function () {});
    }
    return state.merged;
  }

  function syncProbe() {
    try {
      var el = document.documentElement;
      if (!el || !el.dataset) return;
      var p = state.prefix || 'biliopt';
      el.dataset[p + 'SdMode'] = state.mode || 'off';
      el.dataset[p + 'SdCues'] = String((state.merged || []).length);
      el.dataset[p + 'SdLang'] = state.lang || 'zh';
      el.dataset[p + 'SdErr'] = state.error || '';
      el.dataset[p + 'Asr'] = asr.running
        ? ('running posted=' + (asr.posted || 0) + ' ok=' + (asr.ok || 0) + ' via=' + (asr.via || ''))
        : ('stopped' + (asr.via ? (' via=' + asr.via) : ''));
      el.dataset[p + 'SdOverlay'] = state.overlay ? (state.overlay.style.display === 'none' ? 'hidden' : 'shown') : 'none';
    } catch (e) {}
  }

  function blobToBase64(blob) {
    if (!blob) return Promise.resolve('');
    if (typeof blob.arrayBuffer === 'function') {
      return blob.arrayBuffer().then(function (buf) {
        var bytes = new Uint8Array(buf);
        var chunks = [];
        for (var i = 0; i < bytes.length; i += 0x8000) {
          chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)));
        }
        return btoa(chunks.join(''));
      });
    }
    return new Promise(function (resolve, reject) {
      try {
        var fr = new FileReader();
        fr.onload = function () {
          var s = String(fr.result || '');
          var idx = s.indexOf(',');
          resolve(idx >= 0 ? s.slice(idx + 1) : s);
        };
        fr.onerror = function () { reject(fr.error || new Error('FileReader failed')); };
        fr.readAsDataURL(blob);
      } catch (e) { reject(e); }
    });
  }

  function postAsr(blob, offset) {
    asr.busy = true;
    asr.posted++;
    var d = deps();
    var req;
    if (d.asrTranscribeAudio) {
      req = blobToBase64(blob).then(function (b64) {
        return d.asrTranscribeAudio(asrUrl(), b64, (blob && blob.type) || 'audio/webm', 'auto');
      }).then(function (res) {
        if (!res) throw new Error(_t('sub.err.noProxyResp'));
        if (res.networkError) throw new Error(res.error || 'network error');
        if (!res.ok) {
          var errData = res.data || {};
          throw new Error(errData.error || ('HTTP ' + (res.status || 0)));
        }
        return res.data;
      });
    } else {
      var fd = new FormData();
      fd.append('file', blob, 'chunk.webm');
      fd.append('language', 'auto');
      req = fetch(asrUrl() + '/v1/audio/transcriptions', { method: 'POST', body: fd })
        .then(function (r) { return r.json(); });
    }
    return req
      .then(function (j) {
        if (!j || j.error) throw new Error((j && j.error) || 'empty');
        var segs = shiftSegments(j.segments, offset);
        if (!segs.length) {
          asr.emptySlices = (asr.emptySlices || 0) + 1;
          if (asr.emptySlices >= 2 && !(state.cues && state.cues.length)) {
            state.error = _t('sub.err.noSpeech');
          }
          notifyStatus();
          return;
        }
        asr.emptySlices = 0;
        appendAsrCues(segs, j.language || '');
        state.error = '';
        asr.ok = (asr.ok || 0) + 1;
        notifyStatus();
      })
      .catch(function (e) {
        state.error = _t('sub.err.asrFail', { msg: (e && e.message) || e, url: asrUrl() });
        notifyStatus();
      })
      .then(function () { asr.busy = false; });
  }

  function sliceOnce(stream) {
    if (!asr.running) return;
    var d = deps();
    var v = d.video && d.video();
    if (v && v.paused) {
      asr.timer = setTimeout(function () { sliceOnce(stream); }, 600);
      return;
    }
    var mime = (root.MediaRecorder && MediaRecorder.isTypeSupported('audio/webm;codecs=opus'))
      ? 'audio/webm;codecs=opus' : 'audio/webm';
    var rec;
    try {
      rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 });
    } catch (e) {
      state.error = _t('sub.err.mediaRecorder', { msg: (e && e.message) || e });
      asr.running = false;
      return;
    }
    var start = (v && isFinite(v.currentTime)) ? v.currentTime : asr.offset;
    asr.offset = start;
    var chunks = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = function () {
      var blob = new Blob(chunks, { type: mime });
      asr.offset = start + ASR_WINDOW;
      if (blob.size > ASR_MIN_BYTES) postAsr(blob, start);
      if (asr.running) setTimeout(function () { sliceOnce(stream); }, 80);
    };
    asr.rec = rec;
    rec.start();
    asr.timer = setTimeout(function () { try { rec.stop(); } catch (e) { /* ignore */ } }, ASR_WINDOW * 1000);
  }

  var asrCtx = null, asrDest = null;

  function asrTapTracks(v, cb) {
    var tries = 0;
    (function attempt() {
      tries++;
      var stream = null;
      try { stream = v.captureStream ? v.captureStream() : null; } catch (e) { stream = null; }
      var tracks = stream && stream.getAudioTracks ? stream.getAudioTracks() : [];
      if (tracks.length) return cb(new MediaStream(tracks), 'captureStream');
      try {
        var AC = root.AudioContext || root.webkitAudioContext;
        if (AC) {
          if (!asrCtx) asrCtx = new AC();
          if (asrCtx.state === 'suspended') asrCtx.resume();
          if (!asrCtx.__bilioptSrc) {
            asrCtx.__bilioptSrc = asrCtx.createMediaElementSource(v);
            asrDest = asrCtx.createMediaStreamDestination();
            asrCtx.__bilioptSrc.connect(asrDest);
            asrCtx.__bilioptSrc.connect(asrCtx.destination);
          }
          var t2 = asrDest.stream.getAudioTracks ? asrDest.stream.getAudioTracks() : [];
          if (t2.length) return cb(asrDest.stream, 'webaudio');
        }
      } catch (e) { /* ignore */ }
      if (tries >= 10) {
        state.error = v.muted
          ? _t('sub.err.muted')
          : _t('sub.err.noAudioTrack');
        notifyStatus();
        return cb(null, 'none');
      }
      setTimeout(attempt, 1000);
    })();
  }

  function sleepMs(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function startAsrViaUrl(opts) {
    opts = opts || {};
    var d = deps();
    if ((!d.audioUrl && !d.audioUrls) || (asr.via === 'url' && asr.running)) return false;
    state.statusText = _t('sub.status.directAsr');
    state.error = '';
    state.source = 'asr';
    asr.running = true;
    asr.via = 'url';
    asr.t0 = Date.now();
    var mySeq = (asr.seq = (asr.seq || 0) + 1);
    notifyStatus();
    (async function () {
      try {
        await ensureVideoIds();
        if (!asr.running || mySeq !== asr.seq) return;
        var cached = opts.skipCache ? null : loadAsrCache();
        if (cached && cached.segs && cached.segs.length) {
          asr.running = false; asr.via = 'url'; asr.ok = cached.segs.length; asr.posted = 1;
          var cachedCues = shiftSegments(cached.segs, 0);
          await finalizeCues(cachedCues, cached.language || '', 'asr', null);
          setTags(state.lang === 'non-zh' ? _t('sub.tag.aiDirectCache') : _t('sub.tag.aiZhDirectCache'), _t('sub.tag.orig'));
          log('用缓存的直读字幕：' + cachedCues.length + ' 条');
          return;
        }
        var urls = [];
        if (d.audioUrls) {
          urls = await d.audioUrls(state.bvid, state.cid, state.aid);
        } else if (d.audioUrl) {
          var single = await d.audioUrl(state.bvid, state.cid, state.aid);
          if (single) urls = [single];
        }
        urls = (Array.isArray(urls) ? urls : []).filter(function (u) { return !!String(u || '').trim(); });
        if (!asr.running || mySeq !== asr.seq) return;
        if (!urls.length) {
          asr.running = false;
          state.error = _t('sub.err.noAudioUrl');
          notifyStatus();
          startAsr();
          return;
        }
        var url = urls[0];
        var meta = currentVideoMeta();
        var reqPayload = {
          url: url,
          urls: urls,
          referer: location.origin + '/',
          language: 'auto',
          isMusic: meta.isMusic
        };
        var rspOk = false;
        var rspStatus = 0;
        var j = null;
        var handledByJob = false;

        // 优先走异步任务接口，避免 Service Worker 超时
        if (d.asrStartJob && d.asrPollJob) {
          var startRes = await d.asrStartJob(asrUrl(), reqPayload);
          if (!asr.running || mySeq !== asr.seq) return;
          if (!startRes || startRes.networkError) {
            asr.running = false;
            asr.serverDown = true;
            state.statusText = '';
            state.error = _t('sub.err.asrDown', { url: asrUrl() });
            notifyStatus();
            return;
          }
          if (startRes.status !== 404) {
            if (!startRes.ok || !startRes.data || !startRes.data.job_id) {
              var sErr = (startRes.data && startRes.data.error) || ('HTTP ' + (startRes.status || 0));
              asr.running = false;
              state.error = _t('sub.err.directStartFail', { msg: sErr });
              notifyStatus();
              startAsr();
              return;
            }
            handledByJob = true;
            var jobId = startRes.data.job_id;
            while (asr.running && mySeq === asr.seq) {
              var pollRes = await d.asrPollJob(asrUrl(), jobId);
              if (!asr.running || mySeq !== asr.seq) return;
              if (!pollRes || pollRes.networkError) {
                asr.running = false;
                state.statusText = '';
                state.error = _t('sub.err.pollLost', { url: asrUrl() });
                notifyStatus();
                return;
              }
              var pd = pollRes.data || {};
              var waited = Math.round((Date.now() - asr.t0) / 1000);
              if (!pollRes.ok) {
                asr.running = false;
                state.error = _t('sub.err.pollFail', { msg: pd.error || pollRes.status });
                notifyStatus();
                startAsr();
                return;
              }
              if (pd.status === 'done') {
                rspOk = true;
                rspStatus = 200;
                j = pd;
                break;
              }
              if (pd.status === 'error') {
                asr.running = false;
                state.error = _t('sub.err.directFail', { msg: pd.error || 'unknown' });
                notifyStatus();
                startAsr();
                return;
              }
              state.statusText = pd.status === 'separating'
                ? _t('sub.status.separating', { sec: waited })
                : (pd.status === 'transcribing'
                  ? _t('sub.status.transcribing', { sec: waited })
                  : _t('sub.status.downloading', { sec: waited }));
              var vPoll = d.video && d.video();
              if (vPoll) render(vPoll.currentTime || 0);
              notifyStatus();
              await sleepMs(1500);
            }
            if (!asr.running || mySeq !== asr.seq) return;
          }
        }

        if (!handledByJob) {
          var endpoint = asrUrl() + '/v1/transcribe-url';
          if (d.asrTranscribeUrl) {
            var proxyRes = await d.asrTranscribeUrl(asrUrl(), reqPayload);
            if (!asr.running || mySeq !== asr.seq) return;
            if (!proxyRes || proxyRes.networkError) {
              asr.running = false;
              asr.serverDown = true;
              state.statusText = '';
              state.error = _t('sub.err.asrDown', { url: asrUrl() });
              notifyStatus();
              return;
            }
            rspOk = !!proxyRes.ok;
            rspStatus = proxyRes.status || 0;
            j = proxyRes.data || {};
          } else {
            var rsp = null;
            try {
              rsp = await fetch(endpoint, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(reqPayload)
              });
            } catch (netErr) {
              asr.running = false;
              asr.serverDown = true;
              state.statusText = '';
              state.error = _t('sub.err.asrDown', { url: asrUrl() });
              notifyStatus();
              return;
            }
            rspOk = rsp.ok;
            rspStatus = rsp.status;
            j = await rsp.json();
          }
        }
        if (!rspOk || !j || j.error) {
          asr.running = false;
          state.error = _t('sub.err.directFail', { msg: (j && j.error) || rspStatus });
          notifyStatus();
          startAsr();
          return;
        }
        var segs = (j.segments || []).map(function (x) {
          return { start: +x.start, end: +x.end, text: String(x.text || '').trim() };
        }).filter(function (x) { return x.text; });
        asr.running = false; asr.via = 'url'; asr.ok = segs.length; asr.posted = 1;
        if (!segs.length) {
          state.statusText = '';
          state.error = _t('sub.err.directEmpty');
          notifyStatus();
          return;
        }
        saveAsrCache(segs, j.dur || 0, j.language || '');
        var cues = shiftSegments(segs, 0);
        if (!cues.length) {
          state.statusText = '';
          state.error = _t('sub.err.directEmpty');
          notifyStatus();
          return;
        }
        await finalizeCues(cues, j.language || '', 'asr', null, { skipCache: !!opts.skipCache });
        setTags(state.lang === 'non-zh' ? _t('sub.tag.aiDirect') : _t('sub.tag.aiZhDirect'), _t('sub.tag.orig'));
        log('直读音频完成：' + cues.length + ' 条，语言 ' + (j.language || state.lang) + '，耗时 ' + (j.elapsed || '?') + 's');
      } catch (e) {
        if (mySeq !== asr.seq) return;
        asr.running = false;
        state.error = _t('sub.err.directErr', { msg: (e && e.message) || e });
        notifyStatus();
        startAsr();
      }
    })();
    return true;
  }

  function startAsr() {
    if (asr.running && asr.via !== 'url') return;
    asr.t0 = Date.now();
    var d = deps();
    var v = d.video && d.video();
    if (!v) { state.error = _t('sub.err.noVideo'); notifyStatus(); return; }
    if (!v.captureStream && !(root.AudioContext || root.webkitAudioContext)) {
      state.error = _t('sub.err.noCapture'); notifyStatus(); return;
    }
    state.statusText = _t('sub.status.capturing');
    if (!state.error) state.error = '';
    notifyStatus();
    asrTapTracks(v, function (stream, via) {
      if (!stream) return;
      state.cues = []; state.merged = []; state.source = 'asr';
      asr.running = true;
      asr.offset = (v && isFinite(v.currentTime)) ? v.currentTime : 0;
      asr.emptySlices = 0;
      asr.posted = 0; asr.ok = 0; asr.via = via;
      sliceOnce(stream);
      ensureOverlay();
      setTags(via === 'webaudio' ? _t('sub.tag.aiZhVoiceBypass') : _t('sub.tag.aiZhVoice'), _t('sub.tag.orig'));
      notifyStatus();
      log('asr 开始切片，端点', asrUrl(), '取音轨方式', via, '起始偏移', asr.offset);
    });
  }

  function stopAsr() {
    asr.running = false;
    asr.seq = (asr.seq || 0) + 1;
    if (asr.timer) { clearTimeout(asr.timer); asr.timer = 0; }
    try { if (asr.rec && asr.rec.state !== 'inactive') asr.rec.stop(); } catch (e) { /* ignore */ }
    asr.rec = null;
  }

  var api = {
    MODES: MODES, MODE_LABEL: MODE_LABEL, cycleMode: cycleMode, refreshLocale: refreshLocale,
    isChineseText: isChineseText, isCantoneseText: isCantoneseText, isHokkienText: isHokkienText, detectCuesLanguage: detectCuesLanguage, isMusicTitle: isMusicTitle,
    parseSubtitleBody: parseSubtitleBody, parseSubtitleText: parseSubtitleText,
    normalizeCues: normalizeCues, pickTrack: pickTrack, pickTracksPair: pickTracksPair,
    alignTracksByTime: alignTracksByTime, activeCueAt: activeCueAt, mergeTracks: mergeTracks,
    parseDanmakuXml: parseDanmakuXml, buildDanmakuCues: buildDanmakuCues,
    init: init, applyMode: applyMode, manualRead: manualRead, loadLocalSubtitle: loadLocalSubtitle, finalizeCues: finalizeCues,
    resetVideoState: resetVideoState, ensureReadToolbar: insertReadToolbar,
    state: state, bootstrap: bootstrap,
    shiftSegments: shiftSegments, appendAsrCues: appendAsrCues, startAsr: startAsr, stopAsr: stopAsr,
    asrState: asr, ASR_WINDOW: ASR_WINDOW,
    _esc: esc, _fmt: fmt
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BiliOptSubtitleDual = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
