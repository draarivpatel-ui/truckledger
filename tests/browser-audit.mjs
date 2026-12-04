// Headless Chrome audit for TruckLedger. Drives the real page over CDP with real pointer and
// keyboard input and fails on any console error, page exception, failed or external request,
// horizontal overflow, small touch target, low contrast, clipped or overlapping SVG text,
// untranslated Spanish text, an occluded focused field, a broken reload round trip, an unsafe CSV,
// a JSON import that should have been refused, or a print sheet that is not exactly one tagged
// US Letter page.
//
//   node tests/browser-audit.mjs        (CHROME_PATH, CDP_TIMEOUT_MS and SHOTS_DIR optional)
//
// Chrome runs with a brand-new empty profile made by mkdtempSync inside the real OS temp dir.
// It is closed with Browser.close and the whole temp dir is deleted in finally and on SIGINT or
// SIGTERM. No browser profile, cookie store or Local State is ever read or copied.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { createServer } from '../tools/serve.mjs';
import { serializeHash, presetState, exportScenario } from '../js/state.mjs';
import { PRESET_IDS, TABS, maxRangeBody } from '../js/presets.mjs';
import { DICT, makeT } from '../js/i18n.mjs';
import { parseCSV, STRICT_NUMBER } from '../js/export.mjs';
import { analyzeAll } from '../js/model.mjs';
import { createDemo } from '../js/demo.mjs';
import { fmtMoney, fmtNum } from '../js/numbers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TIMEOUT = Number(process.env.CDP_TIMEOUT_MS || 60000);
const tmpRoot = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'truckledger-audit-'));
const profileDir = path.join(tmpRoot, 'chrome-profile');
const downloadDir = path.join(tmpRoot, 'downloads');
const fixtureDir = path.join(tmpRoot, 'fixtures');
const shotsDir = process.env.SHOTS_DIR ? path.resolve(process.env.SHOTS_DIR) : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
let failures = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); this.handlers = new Map(); }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.url);
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error('CDP socket failed'));
      this.ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id !== undefined) {
          const p = this.pending.get(msg.id);
          if (!p) return;
          this.pending.delete(msg.id);
          clearTimeout(p.timer);
          if (msg.error) p.reject(new Error(`${p.method}: ${JSON.stringify(msg.error)}`));
          else p.resolve(msg.result);
        } else for (const h of this.handlers.get(msg.method) || []) h(msg.params);
      };
    });
  }
  on(method, fn) { if (!this.handlers.has(method)) this.handlers.set(method, []); this.handlers.get(method).push(fn); }
  once(method) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), TIMEOUT);
      const fn = (params) => { clearTimeout(timer); const list = this.handlers.get(method); list.splice(list.indexOf(fn), 1); resolve(params); };
      this.on(method, fn);
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`timeout ${method}`)); }, TIMEOUT);
      this.pending.set(id, { resolve, reject, timer, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`eval failed: ${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description || ''}`.slice(0, 600));
    return r.result.value;
  }
}

function extractPdfText(buf, label) {
  const safe = label.replace(/[^a-z0-9]+/gi, '-');
  const pdfPath = path.join(fixtureDir, `emitted-${safe}.pdf`);
  fs.writeFileSync(pdfPath, buf);
  const direct = spawnSync('pdftotext', ['-layout', pdfPath, '-'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (!direct.error && direct.status === 0 && direct.stdout.trim()) return direct.stdout;
  const py = "import sys;from pypdf import PdfReader;print(''.join((p.extract_text() or '')+'\\n' for p in PdfReader(sys.argv[1]).pages))";
  const indirect = spawnSync('python3', ['-c', py, pdfPath], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  return !indirect.error && indirect.status === 0 ? indirect.stdout : '';
}

// ---------- in-page probes ----------
const OVERFLOW = `(() => {
  const w = document.documentElement.clientWidth;
  const wide = [...document.querySelectorAll('#screen *')].filter((e) => {
    if (e.closest('svg') || e.closest('[hidden]') || e.classList.contains('sr-only') || e.closest('.skip')) return false;
    for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (/(auto|scroll)/.test(getComputedStyle(a).overflowX)) return false;
    const r = e.getBoundingClientRect();
    return r.width > 0 && (r.right > w + 1 || r.left < -1);
  }).slice(0, 5).map((e) => e.tagName + '#' + e.id + '.' + e.className);
  return { scroll: document.documentElement.scrollWidth, width: w, wide };
})()`;

const SMALL_TARGETS = `(() => {
  const els = [...document.querySelectorAll('#screen button, #screen a[href], #screen select, #screen input, #screen summary, #screen [role="tab"]')];
  const out = [];
  for (const e of els) {
    if (e.closest('[hidden]') || e.classList.contains('sr-only') || e.type === 'file') continue;
    const target = e.type === 'checkbox' ? e.closest('label') : e;
    const r = target.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (r.width < 44 || r.height < 43.5) out.push((e.id || e.className || e.tagName) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  return out;
})()`;

const CONTRAST = `(() => {
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const blend = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });
  const bgOf = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } }
    let base = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = layers.length - 1; i >= 0; i -= 1) base = blend(layers[i], base);
    return base;
  };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bad = [];
  let checked = 0;
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !el.closest('[hidden]') && !el.closest('.sr-only'); };
  for (const el of document.querySelectorAll('#screen *')) {
    if (el.closest('svg') || !visible(el)) continue;
    const direct = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const isField = el.matches('input[type="text"], select');
    if (!direct && !isField) continue;
    const cs = getComputedStyle(el);
    const bg = bgOf(el);
    const r = ratio(blend(parse(cs.color), bg), bg);
    const size = parseFloat(cs.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
    checked += 1;
    if (r < (large ? 3 : 4.5)) bad.push((el.id || el.className || el.tagName) + ' ' + r.toFixed(2));
  }
  for (const tx of document.querySelectorAll('#screen svg.chart text')) {
    if (!visible(tx)) continue;
    const fill = parse(getComputedStyle(tx).fill);
    const svg = tx.closest('svg');
    const bgRect = svg.querySelector('.ch-bg');
    const under = [...svg.querySelectorAll('rect')].filter((r) => r.getAttribute('class') && /^q-/.test(r.getAttribute('class'))).find((r) => { const a = r.getBBox(), b = tx.getBBox(); return b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height; });
    const bg = parse(getComputedStyle(under || bgRect).fill);
    checked += 1;
    const r = ratio(fill, bg);
    if (r < 4.5) bad.push('svg text ' + tx.textContent + ' ' + r.toFixed(2));
  }
  return { checked, bad: bad.slice(0, 8) };
})()`;

const svgProbe = (selector) => `(() => {
  const out = [];
  for (const svg of document.querySelectorAll(${JSON.stringify(selector)})) {
    if (!svg.getClientRects().length) continue;
    const vb = svg.viewBox.baseVal;
    const boxes = [...svg.querySelectorAll('text')].map((tx) => { const b = tx.getBBox(); return { x: b.x, y: b.y, w: b.width, h: b.height, s: tx.textContent }; });
    const zero = boxes.filter((b) => !(b.w > 0 && b.h > 0)).length;
    const clipped = boxes.filter((b) => b.x < vb.x - 0.5 || b.y < vb.y - 0.5 || b.x + b.w > vb.x + vb.width + 0.5 || b.y + b.h > vb.y + vb.height + 0.5).map((b) => b.s);
    const overlaps = [];
    for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i], b = boxes[j];
      if (a.x + 0.5 < b.x + b.w && b.x + 0.5 < a.x + a.w && a.y + 0.5 < b.y + b.h && b.y + 0.5 < a.y + a.h) overlaps.push(a.s + '/' + b.s);
    }
    out.push({ id: svg.id, n: boxes.length, zero, clipped, overlaps: overlaps.slice(0, 4) });
  }
  return out;
})()`;

const ES_LEAKS = (enOnly) => `(() => {
  const en = new Set(${JSON.stringify(enOnly)});
  const leaks = [];
  for (const rootEl of [document.getElementById('screen'), document.getElementById('print-sheet')]) {
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement;
      if (!p || p.closest('[lang="en"]') || p.closest('script')) continue;
      const s = n.textContent.trim();
      if (s && en.has(s)) leaks.push(s);
    }
    for (const el of rootEl.querySelectorAll('[aria-label], [title], [placeholder]')) {
      for (const a of ['aria-label', 'title', 'placeholder']) { const v = el.getAttribute(a); if (v && en.has(v.trim())) leaks.push(a + ':' + v); }
    }
    for (const el of rootEl.querySelectorAll('input[type="text"]')) if (en.has(el.value.trim())) leaks.push('value:' + el.value);
    for (const el of rootEl.querySelectorAll('option')) if (en.has(el.textContent.trim())) leaks.push('option:' + el.textContent);
  }
  return leaks.slice(0, 8);
})()`;

// After each Tab press: the focused element must be on screen, not covered by anything, and show a
// visible focus ring.
const FOCUS_PROBE = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return { ok: false, what: 'body' };
  const r = el.getBoundingClientRect();
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  const onScreen = r.width > 0 && r.height > 0 && r.top >= -1 && r.left >= -1 && r.bottom <= vh + 1 && r.right <= vw + 1;
  const pts = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 3, r.top + 3], [r.right - 3, r.bottom - 3]];
  const covered = pts.some(([x, y]) => { const h = document.elementFromPoint(x, y); return !(h && (h === el || el.contains(h) || h.contains(el) || (h.closest('label') && h.closest('label').contains(el)))); });
  const cs = getComputedStyle(el);
  const ring = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2;
  return { ok: onScreen && !covered && ring, what: el.tagName + '#' + (el.id || el.className), onScreen, covered, ring };
})()`;

async function main() {
  let server = null;
  let chrome = null;
  let chromeDone = Promise.resolve(null);
  let chromeStartupError = null;
  let chromeClosed = false;
  let cdp;
  let interrupted = false;
  const onSignal = (sig) => {
    if (interrupted) return;
    interrupted = true;
    (async () => {
      try {
        if (cdp) await Promise.race([cdp.send('Browser.close'), sleep(1500)]);
        else if (chrome && !chromeClosed) chrome.kill('SIGTERM');
      } catch { if (chrome && !chromeClosed) chrome.kill('SIGTERM'); }
      if (chrome) await Promise.race([chromeDone, sleep(3000)]);
      if (chrome && !chromeClosed) chrome.kill('SIGKILL');
      try { fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* exiting anyway */ }
      process.exit(128 + (sig === 'SIGINT' ? 2 : 15));
    })();
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  const errors = { console: [], exceptions: [], failed: [], external: [], badStatus: [] };
  try {
    for (const d of [profileDir, downloadDir, fixtureDir]) fs.mkdirSync(d, { recursive: true });
    server = createServer(root);
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const port = await freePort();
    chrome = spawn(chromePath, [
      '--headless=new', '--mute-audio', '--no-first-run', '--no-default-browser-check',
      `--user-data-dir=${profileDir}`, `--remote-debugging-port=${port}`,
      '--disable-component-update', '--disable-sync', '--disable-background-networking',
      '--disable-default-apps', '--disable-extensions', '--metrics-recording-only', '--hide-scrollbars',
      '--force-color-profile=srgb', 'about:blank'
    ], { stdio: ['ignore', 'ignore', 'ignore'] });
    chromeDone = new Promise((resolve) => {
      chrome.once('error', (error) => { chromeStartupError = error; resolve({ error }); });
      chrome.once('close', (code, signal) => { chromeClosed = true; resolve({ code, signal }); });
    });
    let wsUrl = null;
    for (let i = 0; i < 150 && !wsUrl; i += 1) {
      if (chromeStartupError) throw new Error(`Chrome failed to start: ${chromeStartupError.message}`);
      if (chromeClosed) throw new Error('Chrome closed before exposing a page target');
      try {
        const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
        wsUrl = list.find((x) => x.type === 'page')?.webSocketDebuggerUrl;
      } catch { /* still starting */ }
      if (!wsUrl) await sleep(200);
    }
    if (!wsUrl) throw new Error('Chrome did not expose a page target');
    cdp = new CDP(wsUrl);
    await cdp.connect();
    await Promise.all(['Page.enable', 'Runtime.enable', 'Network.enable', 'Log.enable', 'DOM.enable'].map((m) => cdp.send(m)));
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir });
    cdp.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error' || p.type === 'assert' || p.type === 'warning') errors.console.push(p.args.map((a) => a.value ?? a.description).join(' ')); });
    cdp.on('Runtime.exceptionThrown', (p) => errors.exceptions.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    cdp.on('Log.entryAdded', (p) => { if (p.entry.level === 'error') errors.console.push(`${p.entry.source}: ${p.entry.text} ${p.entry.url || ''}`); });
    cdp.on('Network.requestWillBeSent', (p) => { const u = p.request.url; if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) errors.external.push(u); });
    cdp.on('Network.loadingFailed', (p) => { if (!p.canceled) errors.failed.push(`${p.errorText} ${p.requestId}`); });
    cdp.on('Network.responseReceived', (p) => { if (p.response.status >= 400) errors.badStatus.push(`${p.response.status} ${p.response.url}`); });

    let navN = 0;
    const waitReady = async () => {
      for (let i = 0; i < 200; i += 1) { if (await cdp.eval(`document.documentElement.classList.contains('is-ready')`)) return; await sleep(100); }
      throw new Error('app never became ready');
    };
    const load = async (hash = '', search = '') => {
      const loaded = cdp.once('Page.loadEventFired');
      navN += 1;
      const q = search ? `${search}&run=${navN}` : `?run=${navN}`;
      await cdp.send('Page.navigate', { url: `${origin}/${q}${hash}` });
      await loaded;
      await waitReady();
    };
    const reload = async () => { const loaded = cdp.once('Page.loadEventFired'); await cdp.send('Page.reload', {}); await loaded; await waitReady(); };
    const viewport = (width, height, mobile = false) => cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    const frame = () => cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 4, height: 4, scale: 1 } });
    const boxOf = (selector) => cdp.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, w: r.width, h: r.height, hit: Boolean(hit && (hit === el || el.contains(hit) || (hit.closest('label') && hit.closest('label') === el.closest('label')))) };
    })()`);
    const mouse = async (type, x, y, extra = {}) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });
    const click = async (selector, label = selector) => {
      const box = await boxOf(selector);
      if (!box) throw new Error(`click target missing: ${label}`);
      if (!box.hit) throw new Error(`click target covered: ${label}`);
      await mouse('mouseMoved', box.x, box.y, { button: 'none' });
      await mouse('mousePressed', box.x, box.y);
      await mouse('mouseReleased', box.x, box.y);
      await sleep(150);
    };
    const key = async (keyName, mods = 0) => {
      const codes = { ArrowRight: 39, ArrowLeft: 37, ArrowUp: 38, ArrowDown: 40, Tab: 9, Enter: 13, Home: 36, End: 35, Backspace: 8, Escape: 27, ' ': 32 };
      const code = { ' ': 'Space', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', Escape: 'Escape' }[keyName] || keyName;
      const base = { key: keyName, code, windowsVirtualKeyCode: codes[keyName] || 0, modifiers: mods };
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
      if (keyName === 'Enter' || keyName === ' ') await cdp.send('Input.dispatchKeyEvent', { type: 'char', ...base, text: keyName === 'Enter' ? '\r' : ' ' });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      await sleep(60);
    };
    const type = async (selector, value) => {
      await click(selector);
      await cdp.eval(`document.querySelector(${JSON.stringify(selector)}).select()`);
      await cdp.send('Input.insertText', { text: value });
      await sleep(150);
    };
    const shot = async (name) => {
      if (!shotsDir) return;
      const m = await cdp.send('Page.getLayoutMetrics');
      const h = Math.min(6000, Math.ceil(m.cssContentSize.height));
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: m.cssLayoutViewport.clientWidth, height: h, scale: 1 } });
      fs.mkdirSync(shotsDir, { recursive: true });
      fs.writeFileSync(path.join(shotsDir, `${name}.png`), Buffer.from(data, 'base64'));
    };
    const settle = () => sleep(450); // hash writes are debounced by 250 ms
    const text = (sel) => cdp.eval(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
    const attr = (sel, a) => cdp.eval(`document.querySelector(${JSON.stringify(sel)})?.getAttribute(${JSON.stringify(a)}) ?? null`);
    const value = (sel) => cdp.eval(`document.querySelector(${JSON.stringify(sel)})?.value ?? null`);
    const hashOf = (id, mutate) => { const s = presetState(id); if (mutate) mutate(s); return serializeHash(s); };
    const maxHash = (lang) => serializeHash({ lang, tab: 'menu', preset: 'taco', name: `${'W'.repeat(47)}\u{1F69A}`, ...maxRangeBody() });
    const svgCheck = async (label) => {
      const list = await cdp.eval(svgProbe('#screen svg.chart'));
      const ok = list.length >= 1 && list.every((s) => s.n > 0 && s.zero === 0 && s.clipped.length === 0 && s.overlaps.length === 0);
      check(`${label}: chart labels rendered, inside the viewBox, no overlap (getBBox)`, ok, list.map((s) => `${s.id} n=${s.n} zero=${s.zero} clip=${s.clipped.join('|')} ov=${s.overlaps.join('|')}`).join('; ') || 'no chart');
    };
    const enOnly = Object.keys(DICT.en).filter((k) => DICT.en[k] !== DICT.es[k] && !/\{/.test(DICT.en[k]) && DICT.en[k].length > 2).map((k) => DICT.en[k]);

    // ---------- 1. four viewports x EN/ES x four tabs, presets rotating ----------
    const views = [['desktop', 1440, 900, false], ['tablet', 820, 1180, false], ['phone', 390, 844, true], ['small', 320, 568, true]];
    for (const [vname, w, hgt, mobile] of views) {
      await viewport(w, hgt, mobile);
      for (const lang of ['en', 'es']) {
        for (const [ti, tab] of TABS.entries()) {
          const preset = PRESET_IDS[(ti + (lang === 'es' ? 1 : 0)) % PRESET_IDS.length];
          await load(hashOf(preset, (s) => { s.lang = lang; s.tab = tab; }));
          const label = `${vname} ${lang} ${tab} ${preset}`;
          const o = await cdp.eval(OVERFLOW);
          const small = await cdp.eval(SMALL_TARGETS);
          check(`${label}: no horizontal overflow and every touch target at least 44px`, o.scroll <= o.width && o.wide.length === 0 && small.length === 0, `${o.scroll}/${o.width} ${o.wide.join(', ')} ${small.slice(0, 5).join('; ')}`);
          if (lang === 'en') {
            const c = await cdp.eval(CONTRAST);
            check(`${label}: text contrast at least 4.5:1 (${c.checked} elements)`, c.checked > 25 && c.bad.length === 0, c.bad.join('; '));
          } else {
            const leaks = await cdp.eval(ES_LEAKS(enOnly));
            check(`${label}: html lang is es and no English UI string is left`, leaks.length === 0 && (await cdp.eval('document.documentElement.lang')) === 'es', leaks.join(' | '));
          }
          if (tab !== 'safety') await svgCheck(label);
          if (vname !== 'tablet') await shot(`${vname}-${lang}-${tab}`);
        }
      }
    }

    // ---------- 1b. every preset x every chart tab, plus the max-range case ----------
    await viewport(1440, 900);
    for (const preset of PRESET_IDS) {
      for (const tab of ['menu', 'shift', 'waste']) {
        await load(hashOf(preset, (s) => { s.tab = tab; }));
        await svgCheck(`preset ${preset} ${tab}`);
      }
    }
    for (const tab of ['menu', 'shift', 'waste']) {
      await load(maxHash('es').replace('&tab=menu&', `&tab=${tab}&`));
      await svgCheck(`max-range es ${tab}`);
      const o = await cdp.eval(OVERFLOW);
      check(`max-range es ${tab}: no horizontal overflow with full lists and 48-character names`, o.scroll <= o.width && o.wide.length === 0, o.wide.join(', '));
      const bad = await cdp.eval(`/Infinity|NaN|undefined/.test(document.getElementById('screen').textContent)`);
      check(`max-range es ${tab}: no Infinity, NaN or undefined anywhere on screen`, !bad);
    }

    // ---------- 2. Spanish keyboard Tab walk at 320x568 ----------
    await viewport(320, 568, true);
    await load(hashOf('taco', (s) => { s.lang = 'es'; s.tab = 'safety'; }));
    await cdp.eval('document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0)');
    const tabbableCount = await cdp.eval(`(() => {
      const sel = 'a[href], button, input, select, textarea, summary, [tabindex]';
      return [...document.querySelectorAll(sel)].filter((el) => {
        if (el.disabled || el.hidden || el.closest('[hidden]') || el.tabIndex < 0) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
      }).length;
    })()`);
    const tabFails = [];
    let tabSteps = 0;
    for (let i = 0; i < tabbableCount; i += 1) {
      await key('Tab');
      const f = await cdp.eval(FOCUS_PROBE);
      tabSteps += 1;
      if (!f.ok) tabFails.push(`${i}:${f.what}${f.covered ? ' covered' : ''}${f.onScreen ? '' : ' offscreen'}${f.ring ? '' : ' no-ring'}`);
    }
    check(`320x568 Spanish: ${tabSteps} of ${tabbableCount} Tab stops are each on screen, uncovered and show a focus ring`, tabSteps === tabbableCount && tabbableCount >= 50 && tabFails.length === 0, tabFails.slice(0, 5).join('; '));
    await viewport(1440, 900);

    // ---------- 2b. language switcher focus ring at 390px ----------
    await viewport(390, 844, true);
    await load(hashOf('taco'));
    await cdp.eval('document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0)');
    for (let i = 0; i < 3; i += 1) await key('Tab');
    const langFocus = await cdp.eval(FOCUS_PROBE);
    const langParent = await cdp.eval(`(() => { const b=document.querySelector('.seg-btn[data-lang="en"]'); const cs=getComputedStyle(b.parentElement); return { active: document.activeElement === b, overflow: cs.overflow + '/' + cs.overflowX + '/' + cs.overflowY }; })()`);
    check('390px keyboard focus on EN is unclipped: parent overflow is visible and the blue ring is complete', langFocus.ok && langFocus.ring && langParent.active && !langParent.overflow.includes('hidden'), JSON.stringify({ langFocus, langParent }));
    await viewport(1440, 900);

    // ---------- 3. skip link keeps the saved hash ----------
    const skipHash = hashOf('bbq', (s) => { s.tab = 'waste'; s.name = 'Skip test'; });
    await load(skipHash);
    await cdp.eval('document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0)');
    await key('Tab');
    check('first Tab focuses the skip link', await cdp.eval(`document.activeElement && document.activeElement.classList.contains('skip')`));
    await key('Enter');
    await settle();
    check('skip link moves focus to main and keeps the #v=1 URL hash byte for byte', (await cdp.eval('document.activeElement && document.activeElement.id')) === 'main' && (await cdp.eval('location.hash')) === skipHash);

    // ---------- 4. tabs, language and preset with real input ----------
    await load(hashOf('taco'));
    await click('#tab-shift', 'shift tab');
    check('clicking the Shift tab shows its panel and selects the tab', (await cdp.eval('document.getElementById("panel-shift").hidden')) === false && (await attr('#tab-shift', 'aria-selected')) === 'true' && (await cdp.eval('document.getElementById("panel-menu").hidden')));
    await key('ArrowRight');
    check('ArrowRight on the tab list moves to Prep and waste and focuses it', (await attr('#tab-waste', 'aria-selected')) === 'true' && (await cdp.eval('document.activeElement.id')) === 'tab-waste');
    await key('End');
    check('End moves to the FDA safety tab', (await attr('#tab-safety', 'aria-selected')) === 'true');
    await click('.seg-btn[data-lang="es"]', 'ES button');
    check('clicking ES switches the page to Spanish', (await cdp.eval('document.documentElement.lang')) === 'es' && (await text('#tab-safety')) === DICT.es['tab.safety'] && (await attr('.seg-btn[data-lang="es"]', 'aria-pressed')) === 'true');
    check('the non-dismissible FDA disclaimer is shown in Spanish on the safety tab and in the footer', (await text('#panel-safety .notice')) === DICT.es.disclaimer && (await text('.foot .disclaimer')) === DICT.es.disclaimer);
    await click('.seg-btn[data-lang="en"]', 'EN button');
    await cdp.eval(`(() => { const s = document.getElementById('preset-select'); s.focus(); s.value = 'grilled'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(150);
    check('choosing the grilled cheese preset loads its menu and keeps the open tab', (await value('#f-menu-items-0-label')) === DICT.en['it.classicMelt'] && (await attr('#tab-safety', 'aria-selected')) === 'true');
    check('grilled cheese safety flags the 30/30 gal tanks, the 131 F mac well and the stage-1 soup cooling', (await text('[data-calc="tank"]')).startsWith(DICT.en['st.fail']) && (await text('[data-calc="hold-2"]')).startsWith(DICT.en['st.fail']) && (await text('[data-calc="cool-0"]')).includes(DICT.en['cool.v.stage1']));

    // ---------- 5. menu editing with real typing ----------
    await load(hashOf('taco'));
    await type('#f-menu-items-2-price', '10.5');
    await settle();
    const exp = (() => { const s = presetState('taco'); s.menu.items[2].price = 10.5; return analyzeAll(s); })();
    check('typing a new price updates the item contribution margin exactly', (await text('[data-calc="item-2"]')).includes(fmtMoney(exp.menu.rows[2].cm)), fmtMoney(exp.menu.rows[2].cm));
    check('typing a new price updates the break-even KPI exactly', (await cdp.eval(`[...document.querySelectorAll('.kpi')][1].querySelector('.kpi-value').textContent`)) === fmtNum(exp.shift.breakEven, 0));
    check('a user edit switches the badge to user-entered data', (await text('#source-badge')) === DICT.en['badge.user']);
    for (const bad of ['1e7', '0x10', 'Infinity', '12abc']) {
      await type('#f-menu-items-2-price', bad);
      const st = await cdp.eval('window.TruckLedger.state.menu.items[2].price');
      check(`typing ${bad} marks the field invalid, shows a reason and keeps the last good value`, (await attr('#f-menu-items-2-price', 'aria-invalid')) === 'true' && (await text('#f-menu-items-2-price-err')) === DICT.en['err.number'] && st === 10.5);
    }
    await type('#f-menu-items-2-price', '10.75');
    check('a valid value clears the error', (await attr('#f-menu-items-2-price', 'aria-invalid')) === null && (await cdp.eval('document.getElementById("f-menu-items-2-price-err").hidden')));
    await type('#f-menu-cardPct', '100');
    check('a 100% card fee shows n/a break-even, never Infinity or $0.00', (await cdp.eval(`[...document.querySelectorAll('.kpi')][1].querySelector('.kpi-value').textContent`)) === 'n/a');

    // ---------- 6. add and remove rows; deleting never mixes languages ----------
    await load(hashOf('taco', (s) => { s.lang = 'es'; }));
    const before = await cdp.eval('document.querySelectorAll("#panel-menu .tickets > .ticket").length');
    await click('[data-action="add"][data-list="menu.items"]', 'add item');
    check('Add menu item adds a ticket and focuses its first field', (await cdp.eval('document.querySelectorAll("#panel-menu .tickets > .ticket").length')) === before + 1 && (await cdp.eval('document.activeElement.id')) === `f-menu-items-${before}-label`);
    await click('[data-action="rm"][data-list="menu.items"][data-i="0"]', 'remove item 1');
    await settle();
    const leaksAfter = await cdp.eval(ES_LEAKS(enOnly));
    check('removing the first item in Spanish leaves every other row in Spanish', leaksAfter.length === 0 && (await value('#f-menu-items-0-label')) === DICT.es['it.baconTaco'], leaksAfter.join('|'));
    await reload();
    check('after reload the removed row stays gone and names are still Spanish', (await value('#f-menu-items-0-label')) === DICT.es['it.baconTaco'] && (await cdp.eval(ES_LEAKS(enOnly))).length === 0);

    // ---------- 6b. ingredient editing inside an open list, 320x568 Spanish ----------
    await viewport(320, 568, true);
    await load(hashOf('taco', (s) => { s.lang = 'es'; }));
    await click('[data-ing="0"] > summary', 'ingredients summary');
    check('320x568 Spanish: clicking the ingredients summary opens the list', await cdp.eval('document.querySelector(\'[data-ing="0"]\').open'));
    const io = await cdp.eval(OVERFLOW);
    const ismall = await cdp.eval(SMALL_TARGETS);
    const ileaks = await cdp.eval(ES_LEAKS(enOnly));
    check('320x568 Spanish open ingredient list: no overflow, 44px targets, no English left', io.scroll <= io.width && io.wide.length === 0 && ismall.length === 0 && ileaks.length === 0, `${io.wide.join(',')} ${ismall.slice(0, 4).join(';')} ${ileaks.join('|')}`);
    await type('#f-menu-items-0-ingredients-0-cost', '0.2');
    const ingExp = (() => { const s = presetState('taco'); s.menu.items[0].ingredients[0].cost = 0.2; return analyzeAll(s); })();
    check('typing an ingredient cost updates its cost per serving and the item recipe cost exactly', (await text('[data-calc="ing-0-0"]')).endsWith(fmtMoney(0.2)) && (await text('[data-calc="item-0"]')).includes(fmtMoney(ingExp.menu.rows[0].recipe)), fmtMoney(ingExp.menu.rows[0].recipe));
    await cdp.eval('document.getElementById("f-menu-items-0-ingredients-0-label").focus()');
    const ingFails = [];
    for (let i = 0; i < 14; i += 1) {
      await key('Tab');
      const f = await cdp.eval(FOCUS_PROBE);
      if (!f.ok) ingFails.push(`${i}:${f.what}${f.covered ? ' covered' : ''}${f.onScreen ? '' : ' offscreen'}${f.ring ? '' : ' no-ring'}`);
    }
    check('320x568 Spanish: 14 Tab stops through the ingredient rows are on screen, uncovered and ringed', ingFails.length === 0, ingFails.slice(0, 4).join('; '));
    await viewport(1440, 900);

    // ---------- 6c. FDA boundaries typed into the real fields ----------
    await load(hashOf('taco', (s) => { s.tab = 'safety'; }));
    const pillIs = async (sel, word) => (await text(sel)).trim().startsWith(word);
    const flips = [
      ['#f-safety-holding-0-temp', '[data-calc="hold-0"]', '41.1', '41', 'cold holding 41.1 F fails, 41 F passes'],
      ['#f-safety-holding-1-temp', '[data-calc="hold-1"]', '134.9', '135', 'hot holding 134.9 F fails, 135 F passes'],
      ['#f-safety-grey', '[data-calc="tank"]', '45.99', '46', 'a 40 gal fresh tank with 45.99 gal waste fails, 46 gal passes'],
      ['#f-safety-cooling-0-m70', '[data-calc="cool-0"]', '121', '120', 'cooling 70 F at 121 min fails stage 1, 120 min passes'],
      ['#f-safety-cook-0-temp', '[data-calc="cook-0"]', '144.9', '145', 'whole-muscle pork at 144.9 F fails, 145 F passes'],
      ['#f-safety-handwash', '[data-calc="handwash"]', '84.9', '85', 'handwash water 84.9 F fails, 85 F passes (FDA 2022)']
    ];
    for (const [field, pillSel, bad, good, label] of flips) {
      await type(field, bad);
      const failed = await pillIs(pillSel, DICT.en['st.fail']);
      const stage = field.includes('cooling') ? (await text(pillSel)).includes(DICT.en['cool.v.stage1']) : true;
      await type(field, good);
      const passed = await pillIs(pillSel, DICT.en['st.pass']);
      check(`typed boundary: ${label}`, failed && stage && passed, await text(pillSel));
    }

    // ---------- 6d. unmeasured, reheating and invalid safety readings ----------
    await load(hashOf('taco', (s) => { s.tab = 'safety'; }));
    await click('[data-action="add"][data-list="safety.holding"]', 'add holding reading');
    await click('[data-action="add"][data-list="safety.cooling"]', 'add cooling log');
    await click('[data-action="add"][data-list="safety.cook"]', 'add cook check');
    const newBlank = await cdp.eval(`({
      hold: document.getElementById('f-safety-holding-4-temp')?.value,
      cool70: document.getElementById('f-safety-cooling-1-m70')?.value,
      cool41: document.getElementById('f-safety-cooling-1-m41')?.value,
      cookTemp: document.getElementById('f-safety-cook-3-temp')?.value,
      cookSec: document.getElementById('f-safety-cook-3-holdSec')?.value,
      cookMin: document.getElementById('f-safety-cook-3-reheatMin')?.value
    })`);
    const newPending = [(await text('[data-calc="hold-4"]')), (await text('[data-calc="cool-1"]')), (await text('[data-calc="cook-3"]'))].every((x) => x.trim().startsWith(DICT.en['st.pending']));
    check('new holding, cooling and cook rows start blank and pending, never pre-filled as passing', Object.values(newBlank).every((v) => v === '') && newPending, JSON.stringify(newBlank));

    await type('#f-safety-cook-2-temp', '165');
    await type('#f-safety-cook-2-holdSec', '15');
    await type('#f-safety-cook-2-reheatMin', '120');
    const reheatReady = (await text('[data-calc="cook-2"]')).trim().startsWith(DICT.en['st.pass']);
    await type('#f-safety-cook-2-holdSec', '14');
    const shortHoldFails = (await text('[data-calc="cook-2"]')).trim().startsWith(DICT.en['st.fail']);
    await type('#f-safety-cook-2-holdSec', '15');
    await type('#f-safety-cook-2-reheatMin', '121');
    const longReheatFails = (await text('[data-calc="cook-2"]')).trim().startsWith(DICT.en['st.fail']);
    await type('#f-safety-cook-2-reheatMin', '120');
    await type('#f-safety-cook-2-temp', '164.9');
    const coolReheatFails = (await text('[data-calc="cook-2"]')).trim().startsWith(DICT.en['st.fail']);
    await type('#f-safety-cook-2-temp', '165');
    const reheatPasses = (await text('[data-calc="cook-2"]')).trim().startsWith(DICT.en['st.pass']);
    check('reheating requires 165 F, 15 seconds and no more than 120 minutes in the live UI', reheatReady && shortHoldFails && longReheatFails && coolReheatFails && reheatPasses);

    await type('#f-safety-cook-2-temp', '164.99');
    const invalidState = await cdp.eval('window.TruckLedger.state.safety.cook[2].temp');
    const invalidPill = await text('[data-calc="cook-2"]');
    check('invalid 164.99 immediately clears the green Pass badge and makes the row pending', (await attr('#f-safety-cook-2-temp', 'aria-invalid')) === 'true' && invalidState === null && invalidPill.trim().startsWith(DICT.en['st.pending']) && !invalidPill.trim().startsWith(DICT.en['st.pass']), invalidPill);
    await type('#f-safety-cook-2-temp', ' 165');
    check('a leading space is invalid in the UI exactly as in the hash parser, and keeps the reading pending', (await attr('#f-safety-cook-2-temp', 'aria-invalid')) === 'true' && (await cdp.eval('window.TruckLedger.state.safety.cook[2].temp')) === null && (await text('[data-calc="cook-2"]')).trim().startsWith(DICT.en['st.pending']));

    // ---------- 7. URL reload round trip and emoji name ----------
    await load(hashOf('coffee'));
    const truck = `${'x'.repeat(47)}\u{1F69A}`;
    await type('#f-name', truck);
    await settle();
    const hashBefore = await cdp.eval('location.hash');
    await reload();
    check('reload keeps the URL hash identical', (await cdp.eval('location.hash')) === hashBefore);
    check('reload restores the 48-character emoji truck name intact', (await value('#f-name')) === truck);
    await type('#f-name', `${'y'.repeat(48)}\u{1F69A}`);
    const cut = await value('#f-name');
    await settle();
    check('a name over 48 code points is cut by code point, never splitting the emoji', cut === 'y'.repeat(48) && !/[\ud800-\udfff]/.test(cut));
    const encoded = await cdp.eval('location.hash');
    check('the hash starts with #v=1 and numbers are plain decimals (no exponent notation)', encoded.startsWith('#v=1&') && !/=-?\d+(\.\d+)?e[-+]?\d/i.test(encoded), encoded.slice(0, 120));

    // ---------- 8. stress test shortfall on the taco preset ----------
    await load(hashOf('taco', (s) => { s.tab = 'shift'; }));
    const ta = analyzeAll(presetState('taco'));
    check('taco stress test flags the shift-1 cash shortfall even though the week ends ahead', (await text('#stress-alert')) === makeT('en')('stress.short', { n: 1, v: fmtMoney(ta.stress.minCash), m: ta.stress.minShift + 1 }) && ta.stress.endCash > 0);
    await type('#f-shift-startCash', '5000');
    check('raising starting cash clears the shortfall', (await text('#stress-alert')).startsWith(DICT.en['stress.ok'].split('{')[0].trim().slice(0, 20)));

    // ---------- 9. downloads ----------
    const waitFile = async (ext, beforeSet) => {
      for (let i = 0; i < 100; i += 1) {
        const f = fs.readdirSync(downloadDir).find((x) => !beforeSet.has(x) && x.endsWith(ext));
        if (f) { await sleep(250); return path.join(downloadDir, f); }
        await sleep(100);
      }
      return null;
    };
    const grab = async (selector, ext) => { const b = new Set(fs.readdirSync(downloadDir)); await click(selector); return waitFile(ext, b); };
    const hostile = hashOf('bbq', (s) => { s.lang = 'es'; s.menu.items[0].key = ''; s.menu.items[0].label = '​=HYPERLINK("http://x.example")'; s.menu.items[1].key = ''; s.menu.items[1].label = '@SUM(A1)\u{1F525}'; });
    await load(hostile);
    const csvPath = await grab('#btn-csv', '.csv');
    const csvText = csvPath ? fs.readFileSync(csvPath, 'utf8') : '';
    const rows = parseCSV(csvText);
    const cells = rows.flat();
    const hl = cells.find((c) => c.v.includes('HYPERLINK'));
    const at = cells.find((c) => c.v.includes('@SUM'));
    check('CSV downloads with a BOM and neutralizes the zero-width =HYPERLINK and @SUM item names', csvText.startsWith('﻿') && hl && hl.v.startsWith("'") && at && at.v.startsWith("'") && at.v.endsWith('\u{1F525}'));
    check('CSV writes bare cells only for strict plain numbers', cells.every((c) => c.q || c.v === '' || STRICT_NUMBER.test(c.v)));
    const beRow = rows.find((r) => r[0]?.v === DICT.es['kpi.breakEven']);
    const screenBE = await cdp.eval(`[...document.querySelectorAll('.kpi')][1].querySelector('.kpi-value').textContent`);
    check('CSV break-even orders equal the number on screen', beRow && beRow[1].v === screenBE.replace(/,/g, ''), `${beRow?.[1]?.v} vs ${screenBE}`);
    const ohRow = rows.find((r) => r[0]?.v === DICT.es['kpi.overhead']);
    const screenOH = await cdp.eval(`[...document.querySelectorAll('.kpi')][0].querySelector('.kpi-value').textContent`);
    check('CSV daily overhead equals the money on screen', ohRow && `$${Number(ohRow[1].v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` === screenOH, `${ohRow?.[1]?.v} vs ${screenOH}`);
    check('Spanish CSV labels the data as user-entered, not synthetic', csvText.includes(DICT.es['foot.user']) && !csvText.includes(DICT.es['foot.synthetic']));
    const jsonPath = await grab('#btn-json', '.json');
    let parsed = null;
    try { parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8')); } catch { parsed = null; }
    check('scenario JSON downloads and parses with the edited names', parsed && parsed.format === 'truckledger-scenario' && parsed.state.menu.items[1].label === '@SUM(A1)\u{1F525}');

    await load(hashOf('taco'));
    await click('#btn-json', 'JSON export for language status');
    const statusEn = await text('#status');
    await click('.seg-btn[data-lang="es"]', 'ES after JSON export');
    const statusEs = await text('#status');
    await click('.seg-btn[data-lang="en"]', 'EN after JSON export');
    const statusBack = await text('#status');
    check('export status is stored as an i18n key and retranslates on EN/ES toggle', statusEn === DICT.en['status.json'] && statusEs === DICT.es['status.json'] && statusBack === DICT.en['status.json'], `${statusEn} / ${statusEs}`);

    // ---------- 10. JSON import: hostile then valid ----------
    await load(hashOf('coffee', (s) => { s.lang = 'es'; }));
    const { root: docRoot } = await cdp.send('DOM.getDocument', { depth: 1 });
    const setFile = async (file) => {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: docRoot.nodeId, selector: '#import-file' });
      await cdp.send('DOM.setFileInputFiles', { nodeId, files: [file] });
      await sleep(500);
    };
    const evil = path.join(fixtureDir, 'evil.json');
    fs.writeFileSync(evil, '{"format":"truckledger-scenario","version":1,"state":{"__proto__":{"polluted":1}}}');
    await setFile(evil);
    const st1 = await text('#status');
    check('hostile __proto__ JSON import is refused with a Spanish reason', st1.startsWith('Importación rechazada') && st1.includes('__proto__'), st1);
    check('no prototype pollution reached the page', await cdp.eval('({}).polluted === undefined'));
    const inf = path.join(fixtureDir, 'inf.json');
    fs.writeFileSync(inf, exportScenario(presetState('coffee')).replace('"cardPct": 2.6', '"cardPct": 1e400'));
    await setFile(inf);
    check('a JSON number that overflows to Infinity is refused', (await text('#status')).includes(DICT.es['imp.type']));
    const good = path.join(fixtureDir, 'good.json');
    const gs = presetState('bbq', 'en');
    gs.name = `${'z'.repeat(47)}\u{1F69A}`;
    gs.tab = 'waste';
    fs.writeFileSync(good, exportScenario(gs));
    await setFile(good);
    await settle();
    check('valid JSON import switches preset, tab, language and keeps the emoji name', (await text('#status')) === DICT.en['imp.done'] && (await cdp.eval('document.documentElement.lang')) === 'en' && (await value('#f-name')) === gs.name && (await attr('#tab-waste', 'aria-selected')) === 'true');
    check('imported data is labelled user-entered', (await text('#source-badge')) === DICT.en['badge.user']);

    // ---------- 11. self-test ----------
    await click('#btn-selftest', 'Self-test button');
    await frame();
    check('the Self-test button opens the dialog with every check passing', (await cdp.eval('document.getElementById("selftest-dialog").open')) && (await cdp.eval('document.documentElement.dataset.selftest')) === 'pass', await text('#st-summary'));
    await click('#st-close', 'dialog Close');
    await frame();
    check('the Close button closes the self-test dialog', (await cdp.eval('document.getElementById("selftest-dialog").open')) === false);
    await load('', '?selftest=1');
    await frame();
    check('?selftest=1 runs every in-page check and they all pass', (await cdp.eval('document.documentElement.dataset.selftest')) === 'pass' && (await cdp.eval('document.getElementById("selftest-dialog").open')), await text('#st-summary'));

    // ---------- 12. print: 4 presets x EN/ES + max-range EN/ES = 10 tagged one-page PDFs ----------
    check('print sheet is hidden on screen without aria-hidden', (await attr('#print-sheet', 'aria-hidden')) === null && (await cdp.eval(`getComputedStyle(document.getElementById('print-sheet')).display`)) === 'none');
    const pdfPages = {};
    const printCases = [...PRESET_IDS.flatMap((id) => ['en', 'es'].map((lang) => [`${id} ${lang}`, hashOf(id, (s) => { s.lang = lang; }), lang, true])), ['max-range en', maxHash('en'), 'en', false], ['max-range es', maxHash('es'), 'es', false]];
    for (const [label, hash, lang, synthetic] of printCases) {
      await viewport(1440, 900);
      await load(hash);
      await viewport(749, 989); // Letter minus 0.35 in margins at 96 px per inch
      await cdp.send('Emulation.setEmulatedMedia', { media: 'print' });
      await sleep(200);
      const fit = await cdp.eval(`(() => {
        const sheet = document.getElementById('print-sheet');
        const r = sheet.getBoundingClientRect();
        const svg = sheet.querySelector('svg');
        return { h: sheet.scrollHeight, w: sheet.scrollWidth, cw: r.width, screenHidden: getComputedStyle(document.getElementById('screen')).display === 'none', svgTitle: svg && svg.querySelector('title') ? svg.querySelector('title').textContent.length : 0, ids: [...document.querySelectorAll('[id]')].map((e) => e.id).filter((id, i, a) => a.indexOf(id) !== i), hidden: sheet.closest('[aria-hidden="true"]') !== null || sheet.querySelector('[aria-hidden="true"]') !== null };
      })()`);
      check(`print ${label}: sheet fits one Letter page area, screen UI hidden, unique ids, titled chart, no aria-hidden`, fit.h <= 989 && fit.w <= fit.cw + 1 && fit.screenHidden && fit.svgTitle > 10 && fit.ids.length === 0 && !fit.hidden, `${fit.h}px, dup ids ${fit.ids.join(',')}`);
      const sheetText = await text('#print-sheet');
      const T = makeT(lang);
      check(`print ${label}: footer says ${synthetic ? 'synthetic illustrative preset' : 'user-entered data'} and shows the disclaimer`, sheetText.includes(T(synthetic ? 'foot.synthetic' : 'foot.user')) && !sheetText.includes(T(synthetic ? 'foot.user' : 'foot.synthetic')) && sheetText.includes(T('disclaimer')));
      const dense = await cdp.eval(`document.getElementById('print-sheet').classList.contains('dense')`);
      check(`print ${label}: ${synthetic ? 'preset sheet prints every word (no clamping)' : 'max-range sheet uses dense clamping'}`, dense === !synthetic);
      if (!synthetic) check(`print ${label}: worst-case content is on the sheet (48-character names, n/a cells)`, sheetText.includes(`${'W'.repeat(47)}\u{1F69A}`) && sheetText.includes(`${'A'.repeat(47)}\u{1F69A}`) && sheetText.includes(T('na')) && !/Infinity|NaN/.test(sheetText));
      const plist = await cdp.eval(svgProbe('#print-sheet svg.chart'));
      check(`print ${label}: chart labels inside and apart (getBBox)`, plist.length === 1 && plist.every((s) => s.n > 0 && s.zero === 0 && s.clipped.length === 0 && s.overlaps.length === 0), plist.map((s) => s.clipped.concat(s.overlaps).join('|')).join(''));
      if (lang === 'es') {
        const leaks = await cdp.eval(ES_LEAKS(enOnly));
        check(`print ${label}: no English text on the Spanish sheet`, leaks.length === 0, leaks.join(' | '));
      }
      const safetyProbes = synthetic ? [] : await cdp.eval(`[...document.querySelectorAll('#print-sheet .ps-check')].map((li) => ({
        pending: li.classList.contains('ps-pending'), fail: li.classList.contains('ps-fail'),
        code: li.querySelector('.ps-code')?.textContent || '', name: li.querySelector('.ps-name')?.textContent || '',
        reading: li.querySelector('.ps-reading')?.textContent || '', token: li.querySelector('.ps-token')?.textContent || ''
      }))`);
      await cdp.send('Emulation.setEmulatedMedia', { media: '' });
      const pdf = await cdp.send('Page.printToPDF', { paperWidth: 8.5, paperHeight: 11, preferCSSPageSize: true, printBackground: true, generateTaggedPDF: true });
      const buf = Buffer.from(pdf.data, 'base64');
      if (shotsDir) fs.writeFileSync(path.join(shotsDir, `print-${label.replace(/ /g, '-')}.pdf`), buf);
      const pdfText = buf.toString('latin1');
      const pages = (pdfText.match(/\/Type\s*\/Page(?!s)/g) || []).length;
      pdfPages[label] = pages;
      check(`print ${label}: PDF is exactly 1 tagged US Letter page`, pages === 1 && pdfText.includes('/StructTreeRoot') && /\/MediaBox\s*\[\s*0 0 612 792\s*\]/.test(pdfText), `${pages} pages`);
      if (!synthetic) {
        const emitted = extractPdfText(buf, label);
        const lines = emitted.split(/[\r\n\f]+/);
        const compact = (x) => String(x).normalize('NFKC').replace(/\s+/g, '');
        const whole = compact(emitted);
        const missing = [];
        for (const row of safetyProbes.filter((r) => r.fail || r.pending)) {
          const pieces = [row.code, row.name, row.reading, row.token].map(compact).filter(Boolean);
          if (!pieces.every((piece) => whole.includes(piece))) missing.push(`${row.code}:${row.reading}`);
        }
        const bare = lines.filter((line) => /^\s*(Fix|Corregir)\s*[.…]*\s*$/.test(line));
        check(`print ${label}: emitted PDF text keeps every failed safety item name, reading and status`, emitted.trim().length > 500 && missing.length === 0 && bare.length === 0, `missing ${missing.slice(0, 6).join('|')} bare ${bare.length} chars ${emitted.length}`);
      }
    }
    const onePage = Object.values(pdfPages).filter((n) => n === 1).length;
    check(`${onePage}/${printCases.length} print PDFs are one tagged US Letter page`, onePage === printCases.length && printCases.length === 10);
    await viewport(1440, 900);
    await sleep(300);

    // ---------- 13. judge demo: one click, six engine-backed steps, then a full restore ----------
    const demoStart = presetState('taco');
    demoStart.tab = 'shift';
    const demoHash = serializeHash(demoStart);
    const say = (step, lang = 'en') => step.text.map((p) => makeT(lang)(p.key, p.vars)).join(' ');
    const demoReplay = (lang) => { const d = createDemo(demoStart); const out = []; while (!d.done) out.push(d.step(makeT(lang))); return out; };
    const expected = demoReplay('en');
    const cardTexts = () => cdp.eval(`[...document.querySelectorAll('#demo-log li')].map((li) => ({ name: li.querySelector('.demo-name').textContent, text: li.querySelector('.demo-text').textContent }))`);
    const waitFor = async (expression, limitMs) => {
      for (let i = 0; i < limitMs / 100; i += 1) { if (await cdp.eval(expression)) return true; await sleep(100); }
      return false;
    };
    const fold = async (label, w, hgt, mobile) => {
      await viewport(w, hgt, mobile);
      await load(demoHash);
      const f = await cdp.eval(`(() => { const b = (s) => document.querySelector(s).getBoundingClientRect().bottom; return { problem: b('#hero-problem'), button: b('#btn-demo'), kpis: document.querySelector('#kpis').getBoundingClientRect().top, h: innerHeight }; })()`);
      check(`${label}: the problem statement, the demo button and the shift summary are above the fold`, f.problem <= f.h && f.button <= f.h && f.kpis <= f.h, `${Math.round(f.problem)}/${Math.round(f.button)}/${Math.round(f.kpis)} of ${f.h}`);
    };
    await fold('1440x900', 1440, 900, false);
    await fold('390x844', 390, 844, true);
    await viewport(1440, 900);
    await load(demoHash);
    check('the demo button is type=button and the proof card is aria-live=polite, hidden until a run starts', (await attr('#btn-demo', 'type')) === 'button' && (await attr('#demo-card', 'aria-live')) === 'polite' && (await cdp.eval('document.getElementById("demo-card").hidden')) && (await cdp.eval('document.documentElement.dataset.demo')) === 'idle');
    const demoT0 = Date.now();
    await click('#btn-demo', 'Run 30s Judge Demo');
    const firstLine = await cardTexts();
    check('one click starts the demo at once: the card opens with step 1 and the sentence the engine computes in Node', firstLine.length === 1 && firstLine[0].text === say(expected[0]) && firstLine[0].name === expected[0].name && (await text('#btn-demo')) === DICT.en['btn.demoStop'] && (await cdp.eval('document.documentElement.dataset.demo')) === 'running', JSON.stringify(firstLine[0]));
    await waitFor(`document.querySelectorAll('#demo-log li').length >= 2`, 8000);
    const d2 = createDemo(demoStart);
    d2.step(makeT('en'));
    d2.step(makeT('en'));
    const mid = analyzeAll(d2.state);
    const shown = { price: await value('#f-menu-items-0-price'), tab: await cdp.eval('document.querySelector("[role=tab][aria-selected=true]").id'), be: await cdp.eval(`[...document.querySelectorAll('.kpi')][1].querySelector('.kpi-value').textContent`) };
    check('step 2 edits the real price field, switches to the menu tab and moves the break-even tile to the engine value', shown.price === '3.75' && shown.tab === 'tab-menu' && shown.be === fmtNum(mid.shift.breakEven, 0), JSON.stringify(shown));
    const finished = await waitFor(`document.documentElement.dataset.demo === 'done'`, 45000);
    const demoElapsed = Date.now() - demoT0;
    const lines = await cardTexts();
    check(`the demo runs six steps in about 30 seconds and every line equals the Node replay (${Math.round(demoElapsed / 1000)} s)`, finished && lines.length === 6 && lines.every((l, i) => l.name === expected[i].name && l.text === say(expected[i])) && demoElapsed >= 24000 && demoElapsed <= 40000, lines.map((l, i) => (l.text === say(expected[i]) ? 'ok' : `line ${i + 1} differs`)).join(', '));
    await settle();
    check('after the demo the URL hash and the open tab are back byte for byte and the button offers a new run', (await cdp.eval('location.hash')) === demoHash && (await attr('#tab-shift', 'aria-selected')) === 'true' && (await text('#btn-demo')) === DICT.en['btn.demo']);
    const cardLayout = async (label, w, hgt, mobile) => {
      await viewport(w, hgt, mobile);
      const o = await cdp.eval(OVERFLOW);
      const small = await cdp.eval(SMALL_TARGETS);
      const c = await cdp.eval(CONTRAST);
      check(`${label}: the open proof card has no overflow, 44px targets and 4.5:1 contrast`, o.scroll <= o.width && o.wide.length === 0 && small.length === 0 && c.bad.length === 0, `${o.wide.join(',')} ${small.slice(0, 3).join('; ')} ${c.bad.join('; ')}`);
    };
    await cardLayout('1440x900', 1440, 900, false);
    await cardLayout('320x568', 320, 568, true);
    await click('.seg-btn[data-lang="es"]', 'ES after the demo');
    const esLines = await cardTexts();
    check('switching to Spanish retranslates the finished proof card', esLines.length === 6 && esLines.every((l, i) => l.text === say(demoReplay('es')[i], 'es')), esLines.map((l, i) => (l.text === say(demoReplay('es')[i], 'es') ? 'ok' : `line ${i + 1} differs`)).join(', '));
    await viewport(1440, 900);
    const esHash = hashOf('taco', (s) => { s.lang = 'es'; });
    await load(esHash);
    await click('#btn-demo', 'Run demo in Spanish');
    await sleep(400);
    const esLeaks = await cdp.eval(ES_LEAKS(enOnly));
    const esFirst = await cardTexts();
    check('the Spanish demo shows step 1 in Spanish and leaves no English text', esLeaks.length === 0 && esFirst.length === 1 && esFirst[0].text === say(demoReplay('es')[0], 'es'), `${esLeaks.join(' | ')} ${esFirst[0]?.text}`);
    await click('#btn-demo', 'Stop demo');
    await settle();
    check('Stop ends the run, restores the hash and says so in Spanish', (await cdp.eval('location.hash')) === esHash && (await cdp.eval('document.documentElement.dataset.demo')) === 'done' && (await cardTexts()).at(-1).name === DICT.es['demo.stopped.name'], JSON.stringify((await cardTexts()).at(-1)));
    check('zero console errors or warnings', errors.console.length === 0, errors.console.slice(0, 3).join(' | '));
    check('zero page exceptions', errors.exceptions.length === 0, errors.exceptions.slice(0, 3).join(' | '));
    check('zero failed requests and zero HTTP error responses', errors.failed.length === 0 && errors.badStatus.length === 0, [...errors.failed, ...errors.badStatus].slice(0, 3).join(' | '));
    check('zero external requests', errors.external.length === 0, errors.external.slice(0, 3).join(' | '));
    console.log(`PDF pages: ${Object.entries(pdfPages).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  } catch (error) {
    check('audit ran to completion', false, String(error && error.stack || error).slice(0, 500));
  } finally {
    try {
      if (cdp) { try { await cdp.send('Browser.close'); } catch { if (chrome) chrome.kill('SIGTERM'); } } else if (chrome) chrome.kill('SIGTERM');
      if (chrome) { const timer = setTimeout(() => chrome.kill('SIGKILL'), 8000); await chromeDone; clearTimeout(timer); }
      if (server) try { server.close(); } catch { /* already closed */ }
    } finally {
      let cleanupError = null;
      try { fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (error) { cleanupError = error; }
      check('Chrome closed with Browser.close and the temp profile dir is deleted', !fs.existsSync(tmpRoot) && chromeClosed, cleanupError ? String(cleanupError).slice(0, 160) : '');
    }
  }
  const total = results.length + 1;
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const m = readme.match(/\|\s*Browser audit checks\s*\|\s*(\d+)\s*\|/);
  check('README states the exact browser audit check count', m && Number(m[1]) === total, m ? `README ${m[1]} vs ${total}` : 'no count in README');
  const passed = results.filter((r) => r.ok).length;
  console.log(`\nbrowser audit: ${passed}/${results.length} checks passed`);
  process.exit(failures ? 1 : 0);
}

main();
