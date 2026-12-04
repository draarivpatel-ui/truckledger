// Real headless-Chrome screenshots for the README and the social preview card. No dependencies:
// it starts the static server, drives Chrome over the DevTools protocol with a brand-new empty
// profile, and writes PNGs into docs/.
//
//   node tools/shots.mjs        (CHROME_PATH optional)
//
// Chrome is closed with Browser.close and the temporary profile folder is deleted afterwards.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { createServer } from './serve.mjs';
import { presetState, serializeHash } from '../js/state.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const outDir = path.join(root, 'docs');
const tmpRoot = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'truckledger-shots-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];

class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); }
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
          if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
          else p.resolve(msg.result);
        } else if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text);
        else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(msg.params.type)) errors.push(msg.params.type);
        else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(msg.params.entry.text);
      };
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

async function main() {
  let server = null;
  let chrome = null;
  let cdp = null;
  const written = [];
  try {
    fs.mkdirSync(outDir, { recursive: true });
    server = createServer(root);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const port = await freePort();
    chrome = spawn(chromePath, [
      '--headless=new', '--mute-audio', '--no-first-run', '--no-default-browser-check',
      `--user-data-dir=${path.join(tmpRoot, 'chrome-profile')}`, `--remote-debugging-port=${port}`,
      '--disable-component-update', '--disable-sync', '--disable-background-networking',
      '--disable-extensions', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank'
    ], { stdio: ['ignore', 'ignore', 'ignore'] });
    let wsUrl = null;
    for (let i = 0; i < 150 && !wsUrl; i += 1) {
      try { wsUrl = (await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json())).find((x) => x.type === 'page')?.webSocketDebuggerUrl; } catch { /* Chrome is still starting */ }
      if (!wsUrl) await sleep(200);
    }
    if (!wsUrl) throw new Error('Chrome did not expose a page target');
    cdp = new CDP(wsUrl);
    await cdp.connect();
    await Promise.all(['Page.enable', 'Runtime.enable', 'Network.enable', 'Log.enable'].map((m) => cdp.send(m)));

    const viewport = (width, height, mobile = false) => cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    const load = async (hash = '') => {
      await cdp.send('Page.navigate', { url: `${origin}/?shots=1${hash}` });
      for (let i = 0; i < 100; i += 1) { if (await cdp.eval(`document.documentElement.classList.contains('is-ready')`)) break; await sleep(100); }
      await cdp.eval('document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0)');
      await sleep(400);
    };
    const shot = async (name, width, height) => {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } });
      const file = path.join(outDir, name);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      written.push(path.relative(root, file));
      console.log(`wrote docs/${name} (${width}x${height})`);
    };
    const waitFor = async (expression, limitMs) => {
      for (let i = 0; i < limitMs / 100; i += 1) { if (await cdp.eval(expression)) return true; await sleep(100); }
      return false;
    };
    const menuHash = serializeHash(presetState('taco'));

    // 1. Social preview card: exactly 1200x630, the page as a judge first sees it.
    await viewport(1200, 630);
    await load(menuHash);
    await shot('og-preview.png', 1200, 630);

    // 2. Desktop overview.
    await viewport(1440, 900);
    await load(menuHash);
    await shot('screenshot-overview.png', 1440, 900);

    // 3. The judge demo in flight, on its safety step: five proof lines and the edited reading.
    await viewport(1440, 900);
    await cdp.eval(`document.getElementById('btn-demo').click()`);
    if (!(await waitFor(`document.querySelectorAll('#demo-log li').length >= 5`, 30000))) throw new Error('the demo never reached step 5');
    await sleep(900);
    await shot('screenshot-demo.png', 1440, 900);
    await waitFor(`document.documentElement.dataset.demo === 'done'`, 15000);

    // 4. Phone layout.
    await viewport(390, 844, true);
    await load(menuHash);
    await shot('screenshot-mobile.png', 390, 844);
  } finally {
    try { if (cdp) await cdp.send('Browser.close'); } catch { /* Chrome is already gone */ }
    if (chrome) chrome.kill('SIGTERM');
    if (server) server.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  if (errors.length) {
    console.error(`browser errors during capture:\n${errors.join('\n')}`);
    process.exit(1);
  }
  console.log(`${written.length} screenshots written, zero browser errors.`);
}

main();
