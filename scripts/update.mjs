#!/usr/bin/env node
/*
 * 索尼最新发布 · 数据同步脚本（供 GitHub Actions 定时执行）
 * 抓取索尼官网公告 / 固件列表接口，合并进 data.json，并为新增或改动条目抓取详情正文。
 * 仅使用 Node 内置模块，无第三方依赖。
 *
 * 用法：node scripts/update.mjs
 */
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_FILE = path.join(ROOT, 'data.json');
const KEEP_FILE = path.join(ROOT, 'last-run.txt');

const BASE = 'https://service.sony.com.cn';
const API_ANN = BASE + '/casch/outAnnouncement?method=findAll&currentNo=0&pageSize=2000&path=&enName=';
const API_FIRM = BASE + '/casch/outDownload?method=findPage&currentNo=0&pageSize=2000&downloadType=SONY_CASCH_DOWNLOAD_FIRM&path=&enName=';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

/* ---------------- 通用工具 ---------------- */
function pad(n) { return n < 10 ? '0' + n : '' + n; }
function fmtNow() {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function fmtDate(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

/* ---------------- 抓取 ---------------- */
function request(url, opts, redirects) {
  opts = opts || {};
  redirects = redirects || 0;
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { reject(e); return; }
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || undefined,
      path: u.pathname + u.search,
      method: opts.method || 'GET',
      headers: Object.assign({
        'User-Agent': UA,
        'Referer': BASE + '/index.html',
        'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        'Accept-Encoding': 'gzip, deflate'
      }, opts.headers || {})
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
        res.resume();
        let next;
        try { next = new URL(res.headers.location, url).toString(); } catch (e) { reject(e); return; }
        resolve(request(next, opts, redirects + 1));
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let buf = Buffer.concat(chunks);
        const enc = String(res.headers['content-encoding'] || '').toLowerCase();
        try {
          if (enc === 'gzip') buf = zlib.gunzipSync(buf);
          else if (enc === 'deflate') buf = zlib.inflateSync(buf);
          else if (enc === 'br' && zlib.brotliDecompressSync) buf = zlib.brotliDecompressSync(buf);
        } catch (e) { /* 忽略解压异常，按原文返回 */ }
        resolve({ status: res.statusCode, headers: res.headers, text: buf.toString('utf8') });
      });
    });
    req.setTimeout(opts.timeout || 20000, () => { req.destroy(new Error('请求超时')); });
    req.on('error', reject);
    req.end();
  });
}

async function getJson(url) {
  const r = await request(url, { timeout: 25000 });
  if (r.status !== 200) throw new Error('接口返回 HTTP ' + r.status);
  return JSON.parse(r.text);
}

/* ---------------- 文本处理 ---------------- */
const ENT = {
  '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'",
  '&ldquo;': '“', '&rdquo;': '”', '&lsquo;': '‘', '&rsquo;': '’', '&hellip;': '…', '&mdash;': '—',
  '&ndash;': '–', '&middot;': '·', '&times;': '×', '&copy;': '©', '&reg;': '®', '&trade;': '™', '&deg;': '°'
};
function decodeEnt(s) {
  return String(s || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, g) => {
    if (g[0] === '#') {
      const code = (g[1] === 'x' || g[1] === 'X') ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      if (isNaN(code) || code < 0 || code > 0x10ffff) return m;
      try { return String.fromCodePoint(code); } catch (e) { return m; }
    }
    return Object.prototype.hasOwnProperty.call(ENT, m) ? ENT[m] : m;
  });
}
function clean(t) {
  if (!t) return '';
  t = String(t).replace(/\u00a0/g, ' ').replace(/\u3000/g, ' ');
  t = t.replace(/[ \t\r\f\v]+/g, ' ').trim();
  t = t.replace(/([\u4e00-\u9fff]) +(?=[\u4e00-\u9fff])/g, '$1');
  t = t.replace(/\s*([，。；：、！？（）【】《》“”‘’])\s*/g, '$1');
  t = t.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
  t = t.replace(/\s+([,.;:])/g, '$1');
  t = t.replace(/(\d)\s+\./g, '$1.');
  return t.trim();
}
function stripTags(html) {
  return clean(decodeEnt(String(html || '').replace(/<[^>]+>/g, ' ')));
}
function trimText(t, n) {
  if (!t || t.length <= n) return t || '';
  let cut = t.slice(0, n);
  const pos = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('；'), cut.lastIndexOf('\n'));
  if (pos > n * 0.5) cut = cut.slice(0, pos + 1);
  return cut.replace(/[，、；,;\s]+$/, '') + '…';
}

// 把一段 HTML 转成按段落切分的纯文本行
function htmlToBlocks(html) {
  let s = String(html || '');
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<li\b[^>]*>/gi, '\n');
  s = s.replace(/<\/(p|li|h1|h2|h3|h4|h5|tr|div|section|ul|ol|table|dl|dd|dt)>/gi, '\n');
  s = s.replace(/<[^>]+>/g, ' ');
  s = decodeEnt(s);
  const out = [];
  s.split(/\n+/).forEach((line) => {
    const t = clean(line);
    if (t && (!out.length || out[out.length - 1] !== t)) out.push(t);
  });
  return out;
}

// 找出所有 class 含 cls 的元素，返回其内部 HTML 数组（按标签层级配对，支持嵌套）
function findBlocks(html, cls) {
  const out = [];
  const tagRe = /<([a-zA-Z][a-zA-Z0-9]*)\b[^>]*\bclass\s*=\s*"([^"]*)"[^>]*>/g;
  let m;
  let from = 0;
  while ((m = tagRe.exec(html))) {
    if (m.index < from) continue;
    if (m[2].split(/\s+/).indexOf(cls) < 0) continue;
    const tag = m[1].toLowerCase();
    const start = m.index + m[0].length;
    const openRe = new RegExp('<(/?)' + tag + '\\b[^>]*>', 'gi');
    openRe.lastIndex = start;
    let depth = 1, mm, end = html.length;
    while ((mm = openRe.exec(html))) {
      if (mm[1] === '/') {
        depth--;
        if (depth === 0) { end = mm.index; from = openRe.lastIndex; break; }
      } else if (!/\/>\s*$/.test(mm[0])) {
        depth++;
      }
    }
    out.push(html.slice(start, end));
    if (from <= m.index) from = end;
    tagRe.lastIndex = from;
  }
  return out;
}

/* ---------------- 列表接口 → 条目 ---------------- */
function catsOf(x) {
  const seen = {}, out = [];
  ['productModelPaths', 'seriesPaths'].forEach((k) => {
    (x[k] || []).forEach((p) => {
      const parts = String(p).split('/').filter(Boolean);
      const i = parts.indexOf('category');
      if (i < 0 || parts.length < i + 3) return;
      const key = parts[i + 1] + '|' + parts[i + 2];
      if (!seen[key]) { seen[key] = 1; out.push(key); }
    });
  });
  return out.length ? out : ['other|未分类'];
}

function fromApi(ann, firm) {
  const out = [];
  (ann || []).forEach((x) => {
    out.push({
      id: 'ann:' + x.id, kind: 'ann', title: x.title,
      time: x.manualTime || ((x.createTime || (x.updateTime || '').slice(0, 10) || '') + ' 00:00'),
      url: x.url, models: x.modelName || [], cats: catsOf(x), content: ''
    });
  });
  (firm || []).forEach((x) => {
    const notes = [];
    (x.downloadHistory || []).forEach((h) => {
      (h.levelTwo || []).forEach((l) => {
        const s = String(l.levelTwo || '').replace(/^[-•·l\s]+/, '').trim();
        if (s) notes.push(s);
      });
    });
    const it = {
      id: 'firm:' + x.id, kind: 'firm', title: x.title,
      time: x.manualTime || ((x.createTime || (x.updateTime || '').slice(0, 10) || '') + ' 00:00'),
      url: x.url, models: x.modelName || [], cats: catsOf(x), content: notes.join('；')
    };
    const m = String(x.title || '').match(/(?:Version|Ver\.?|版本)\s*([0-9][0-9A-Za-z._]*)/i);
    if (m) it.ver = m[1];
    if (x.jumpLink) it.ext = x.jumpLink;
    out.push(it);
  });
  return out;
}

/* ---------------- 详情页解析 ---------------- */
function parseDetail(kind, html, it) {
  const res = { models: null, content: '' };
  const mbox = findBlocks(html, 'models-item')[0];
  if (mbox) {
    const ms = [];
    const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
    let lm;
    while ((lm = liRe.exec(mbox))) {
      const t = stripTags(lm[1]);
      if (t) ms.push(t);
    }
    if (ms.length) res.models = ms;
  }
  const box = findBlocks(html, 'detail-info-freetext')[0];
  if (!box) return res;
  let txt = '';
  if (kind === 'firm') {
    const ctxs = findBlocks(box, 'collapsible-context');
    let target = null;
    for (let i = 0; i < ctxs.length; i++) {
      const t = stripTags(findBlocks(ctxs[i], 'collapsible-title')[0] || '');
      if (/关于升级|升级内容/.test(t)) {
        target = findBlocks(ctxs[i], 'collapsible-text')[0] || '';
        break;
      }
    }
    txt = htmlToBlocks(target || box).join('\n');
    txt = trimText(txt, 1100);
  } else {
    txt = htmlToBlocks(box).join('\n');
    const title = it.title || '';
    if (title && txt.indexOf(title) === 0) txt = txt.slice(title.length).replace(/^[\n：: ]+/, '');
    txt = trimText(txt, 1700);
  }
  // 有些页面正文里夹带未渲染的 Vue 模板或注释，这类结果直接丢弃，避免污染正文
  if (/\{\{|v-for=|v-if=|v-model=|-->|<!--/.test(txt)) txt = '';
  if (txt && txt.length >= 20) res.content = txt;
  return res;
}

/* ---------------- 并发池 ---------------- */
async function pool(list, limit, worker) {
  let cursor = 0;
  const runners = [];
  for (let i = 0; i < limit; i++) {
    runners.push((async () => {
      while (cursor < list.length) {
        const idx = cursor++;
        try { await worker(list[idx], idx); } catch (e) { /* 单条失败不影响整体 */ }
      }
    })());
  }
  await Promise.all(runners);
}

/* ---------------- 主流程 ---------------- */
function sig(items) {
  return (items || []).map((x) => [
    x.id, x.title || '', x.time || '', x.ver || '', x.url || '',
    (x.content || '').length, (x.models || []).length, (x.cats || []).join(','), x.ext || ''
  ].join('|')).join('\n');
}

async function main() {
  const t0 = Date.now();
  const cur = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  if (!cur || !Array.isArray(cur.items)) throw new Error('data.json 格式异常');

  const [annRes, firmRes] = await Promise.all([getJson(API_ANN), getJson(API_FIRM)]);
  const ann = (annRes && annRes.returnData && annRes.returnData.Data) || [];
  const firm = (firmRes && firmRes.returnData && firmRes.returnData.Data) || [];
  if (!ann.length && !firm.length) throw new Error('官网接口返回为空，请稍后再试');

  const remote = fromApi(ann, firm);
  const map = new Map();
  cur.items.forEach((it) => map.set(it.id, it));
  const addedIds = new Set();
  const refetchIds = new Set();

  remote.forEach((r) => {
    const o = map.get(r.id);
    if (!o) {
      const copy = Object.assign({}, r);
      addedIds.add(copy.id);
      map.set(copy.id, copy);
      return;
    }
    const m = Object.assign({}, o, r);
    // 标题或版本号变了，说明官网改过这条，正文需要重新抓；否则保留已有的详情正文
    const changed = (r.title !== o.title) || !!(r.ver && o.ver && r.ver !== o.ver);
    if (changed) {
      m.content = r.content || '';
      refetchIds.add(r.id);
    } else if (o.content && o.content.length) {
      m.content = o.content;
    } else if (r.content) {
      m.content = r.content;
    }
    // 型号列表：接口的 modelName 常比详情页（.models-item）少或含多余项，已有条目保留本地列表
    if (o.models && o.models.length) m.models = o.models;
    else m.models = r.models || o.models || [];
    const rc = r.cats || [];
    if (!rc.length || (rc.length === 1 && rc[0] === 'other|未分类' && o.cats && o.cats.length)) {
      m.cats = o.cats || rc || ['other|未分类'];
    } else if (o.cats && o.cats.length === rc.length && rc.every((c) => o.cats.indexOf(c) >= 0)) {
      m.cats = o.cats;
    } else {
      m.cats = rc;
    }
    if (o.ver && !r.ver) m.ver = o.ver;
    if (o.ext && !r.ext) m.ext = o.ext;
    map.set(r.id, m);
  });

  // 需要抓详情的条目：本次新增 + 标题/版本改动 + 近 60 天仍缺正文的
  const sinceStr = fmtDate(new Date(Date.now() - 60 * 86400000)) + ' 00:00';
  const need = [];
  map.forEach((it) => {
    if (addedIds.has(it.id) || refetchIds.has(it.id)) { need.push(it); return; }
    if (!it.content && (it.time || '') >= sinceStr) need.push(it);
  });
  need.sort((a, b) => (b.time || '').localeCompare(a.time || ''));
  const targets = need.slice(0, 80);

  let detailOk = 0;
  await pool(targets, 6, async (it) => {
    const r = await request(it.url, { timeout: 15000 });
    if (r.status !== 200) return;
    const d = parseDetail(it.kind, r.text, it);
    if (d.models && d.models.length) it.models = d.models;
    if (d.content) { it.content = d.content; detailOk++; }
  });

  const merged = Array.from(map.values()).sort((a, b) => (b.time || '').localeCompare(a.time || ''));
  const added = [];
  addedIds.forEach((id) => { const it = map.get(id); if (it) added.push(it); });
  added.sort((a, b) => (b.time || '').localeCompare(a.time || ''));

  const changed = sig(merged) !== sig(cur.items);
  const cost = ((Date.now() - t0) / 1000).toFixed(1);

  if (changed) {
    const updatedAt = fmtNow();
    const out = { updatedAt: updatedAt, source: BASE + '/index.html', items: merged };
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(out), 'utf8');
    fs.renameSync(tmp, DATA_FILE);
    console.log('[update] ' + updatedAt + ' total=' + merged.length + ' added=' + added.length +
      ' detail=' + targets.length + '/' + detailOk + ' cost=' + cost + 's');
    for (const a of added) console.log('  + ' + a.id + ' [' + a.kind + '] ' + a.title.slice(0, 60));
  } else {
    console.log('[update] 无变化 total=' + merged.length + ' detail=' + targets.length + '/' + detailOk + ' cost=' + cost + 's');
  }

  // 保活：即使长时间没有新发布，也定期更新 last-run.txt，避免 GitHub 因 60 天无提交停用定时任务
  const today = fmtDate(new Date());
  let last = '';
  try { last = fs.readFileSync(KEEP_FILE, 'utf8').trim(); } catch (e) { last = ''; }
  const lastMs = Date.parse(last);
  if (!last || isNaN(lastMs) || (Date.parse(today) - lastMs) > 25 * 86400000) {
    fs.writeFileSync(KEEP_FILE, today + '\n', 'utf8');
    console.log('[update] last-run.txt -> ' + today);
  }
}

main().catch((e) => {
  console.error('[update] 失败：' + (e && e.message ? e.message : e));
  process.exit(1);
});
