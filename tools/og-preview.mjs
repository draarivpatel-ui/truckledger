// Renders the social preview card (docs/og-preview.png, 1200 x 630) with headless Chrome.
// Node stdlib only. Usage: node scripts/og-preview.mjs
// Env: CHROME_PATH points at a Chrome or Chromium binary when it is not in the default location.
// On macOS, keep the render off the foreground:
//   taskpolicy -c background nice -n 15 node scripts/og-preview.mjs
//
// The card markup below is served on 127.0.0.1, captured at 2x device scale and box filtered
// down to 1200 x 630, so the PNG depends only on this file, the installed fonts and the Chrome
// build. A throwaway Chrome profile in one temp folder is removed on exit, together with the
// local server, whether the run succeeds or fails.

import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { inflateSync, deflateSync } from 'node:zlib';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUTPUT = join(ROOT, 'docs', 'og-preview.png');
const WIDTH = 1200;
const HEIGHT = 630;
const SCALE = 2;

const CARD = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>TruckLedger preview card</title>
<style>
  html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
  body { background: #f4ecdd; }
  svg { display: block; width: 1200px; height: 630px; }
</style>
</head>
<body>
<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="TruckLedger social preview">
  <rect width="1200" height="630" fill="#f4ecdd"/>
  <path d="M0 0H1200V24H0Z" fill="#1f1a14"/>
  <g font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif">
    <text x="72" y="151" font-size="78" font-weight="850" letter-spacing="-3" fill="#1f1a14">Truck<tspan fill="#a83a0c">Ledger</tspan></text>
    <g>
      <rect x="72" y="210" width="166" height="96" rx="14" fill="#fffdf8" stroke="#d8c9b0" stroke-width="2"/>
      <text x="94" y="247" font-size="16" fill="#574b3e">daily overhead</text>
      <text x="94" y="286" font-size="32" font-weight="850" fill="#1f1a14">$277.91</text>
      <rect x="254" y="210" width="166" height="96" rx="14" fill="#fffdf8" stroke="#d8c9b0" stroke-width="2"/>
      <text x="276" y="247" font-size="16" fill="#574b3e">break even</text>
      <text x="276" y="286" font-size="34" font-weight="850" fill="#1b5e34">36 <tspan font-size="18">orders</tspan></text>
      <rect x="436" y="210" width="142" height="96" rx="14" fill="#fffdf8" stroke="#d8c9b0" stroke-width="2"/>
      <text x="458" y="247" font-size="16" fill="#574b3e">safety fixes</text>
      <text x="458" y="286" font-size="36" font-weight="850" fill="#9f2219">1</text>
    </g>
    <g font-size="20" font-weight="750">
      <rect x="72" y="352" width="158" height="48" rx="8" fill="#fffdf8" stroke="#d8c9b0" stroke-width="1.7"/>
      <text x="151" y="383" text-anchor="middle" fill="#1f1a14">Menu economics</text>
      <rect x="246" y="352" width="112" height="48" rx="8" fill="#fffdf8" stroke="#d8c9b0" stroke-width="1.7"/>
      <text x="302" y="383" text-anchor="middle" fill="#1f1a14">Prep waste</text>
      <rect x="374" y="352" width="106" height="48" rx="8" fill="#fffdf8" stroke="#d8c9b0" stroke-width="1.7"/>
      <text x="427" y="383" text-anchor="middle" fill="#1f1a14">FDA safety</text>
      <rect x="496" y="352" width="82" height="48" rx="8" fill="#fffdf8" stroke="#d8c9b0" stroke-width="1.7"/>
      <text x="537" y="383" text-anchor="middle" fill="#1f1a14">EN/ES</text>
    </g>
  </g>
  <g>
    <rect x="680" y="64" width="448" height="440" rx="22" fill="#fffdf8" stroke="#d8c9b0" stroke-width="2"/>
    <path d="M704 106H964V224H704Z" fill="#fbe6d8" stroke="#1f1a14" stroke-width="4" stroke-linejoin="round"/>
    <path d="M964 142H1030L1080 190V224H964Z" fill="#a83a0c" stroke="#1f1a14" stroke-width="4" stroke-linejoin="round"/>
    <rect x="728" y="130" width="92" height="54" rx="5" fill="#fffdf8" stroke="#1f1a14" stroke-width="3"/>
    <path d="M742 148H806M742 162H794M742 176H800" stroke="#a83a0c" stroke-width="5" stroke-linecap="round"/>
    <rect x="982" y="154" width="48" height="38" rx="4" fill="#f4ecdd" stroke="#1f1a14" stroke-width="3"/>
    <circle cx="770" cy="235" r="27" fill="#1f1a14"/>
    <circle cx="770" cy="235" r="11" fill="#f4ecdd"/>
    <circle cx="1018" cy="235" r="27" fill="#1f1a14"/>
    <circle cx="1018" cy="235" r="11" fill="#f4ecdd"/>
    <path d="M700 262H1084" stroke="#1f1a14" stroke-width="5" stroke-linecap="round"/>
    <g transform="translate(720 292)">
      <rect width="368" height="154" rx="12" fill="#f4ecdd" stroke="#d8c9b0" stroke-width="2"/>
      <rect x="18" y="18" width="154" height="54" rx="7" fill="#e6f2e9" stroke="#1b5e34" stroke-width="2"/>
      <rect x="194" y="18" width="154" height="54" rx="7" fill="#e7eef8" stroke="#24518f" stroke-width="2"/>
      <rect x="18" y="88" width="154" height="54" rx="7" fill="#f8efdb" stroke="#6e4a00" stroke-width="2"/>
      <rect x="194" y="88" width="154" height="54" rx="7" fill="#f8e6e3" stroke="#8a2a22" stroke-width="2"/>
      <g font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif" font-size="16" font-weight="800">
        <text x="95" y="51" text-anchor="middle" fill="#1b5e34">Stars</text>
        <text x="271" y="51" text-anchor="middle" fill="#24518f">Puzzles</text>
        <text x="95" y="121" text-anchor="middle" fill="#6e4a00">Plowhorses</text>
        <text x="271" y="121" text-anchor="middle" fill="#8a2a22">Dogs</text>
      </g>
    </g>
  </g>
  <g font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif">
    <rect x="72" y="528" width="48" height="48" rx="10" fill="#a83a0c"/>
    <path d="M82 540H104V558H82Z" fill="#fffdf8"/>
    <path d="M104 545H110L115 550V558H104Z" fill="#1f1a14"/>
    <circle cx="89" cy="561" r="4" fill="#1f1a14"/>
    <circle cx="109" cy="561" r="4" fill="#1f1a14"/>
    <text x="136" y="561" font-size="30" font-weight="850" fill="#1f1a14">TruckLedger</text>
    <text x="1128" y="560" text-anchor="end" font-family="ui-monospace, 'SF Mono', Menlo, Consolas, monospace" font-size="20" fill="#574b3e">aariv.xyz/truckledger</text>
  </g>
</svg>
</body>
</html>`;

/* ---------- PNG codec (8 bit RGB and RGBA, no interlacing) ---------- */

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function decodePng(buf) {
  if (!buf.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG file');
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat = [];
  for (let offset = 8; offset + 12 <= buf.length;) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    if (crc32(buf.subarray(offset + 4, offset + 8 + length)) !== buf.readUInt32BE(offset + 8 + length)) {
      throw new Error(`corrupt ${type} chunk`);
    }
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const depth = data[8];
      const colorType = data[9];
      if (depth !== 8 || (colorType !== 2 && colorType !== 6)) throw new Error(`unsupported PNG format: depth ${depth}, type ${colorType}`);
      if (data[10] !== 0 || data[11] !== 0 || data[12] !== 0) throw new Error('unsupported PNG compression, filter or interlace');
      channels = colorType === 2 ? 3 : 4;
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(height * stride);
  let pos = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[pos];
    pos += 1;
    const row = pixels.subarray(y * stride, (y + 1) * stride);
    const prior = y ? pixels.subarray((y - 1) * stride, y * stride) : null;
    raw.copy(row, 0, pos, pos + stride);
    pos += stride;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? row[x - channels] : 0;
      const up = prior ? prior[x] : 0;
      const corner = prior && x >= channels ? prior[x - channels] : 0;
      if (filter === 1) row[x] = (row[x] + left) & 0xff;
      else if (filter === 2) row[x] = (row[x] + up) & 0xff;
      else if (filter === 3) row[x] = (row[x] + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) row[x] = (row[x] + paeth(left, up, corner)) & 0xff;
      else if (filter !== 0) throw new Error(`unsupported PNG filter ${filter}`);
    }
  }
  return { width, height, channels, pixels };
}

function encodePng({ width, height, channels, pixels }) {
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = channels === 3 ? 2 : 6;
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* Averages each SCALE x SCALE block. Colors are weighted by alpha so transparent edges stay clean. */
function downsample(image) {
  const { channels, pixels } = image;
  const width = image.width / SCALE;
  const height = image.height / SCALE;
  const opaque = channels === 3 || !pixels.some((v, i) => i % 4 === 3 && v !== 255);
  const outChannels = opaque ? 3 : 4;
  const out = Buffer.alloc(width * height * outChannels);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let dy = 0; dy < SCALE; dy += 1) {
        for (let dx = 0; dx < SCALE; dx += 1) {
          const i = ((y * SCALE + dy) * image.width + x * SCALE + dx) * channels;
          const alpha = channels === 4 ? pixels[i + 3] : 255;
          r += pixels[i] * alpha;
          g += pixels[i + 1] * alpha;
          b += pixels[i + 2] * alpha;
          a += alpha;
        }
      }
      const o = (y * width + x) * outChannels;
      out[o] = Math.round(r / a);
      out[o + 1] = Math.round(g / a);
      out[o + 2] = Math.round(b / a);
      if (outChannels === 4) out[o + 3] = Math.round(a / (SCALE * SCALE));
    }
  }
  return { width, height, channels: outChannels, pixels: out };
}

/* ---------- Capture ---------- */

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error('Chrome not found; set CHROME_PATH to a Chrome or Chromium binary');
  return found;
}

function serveCard(html) {
  const body = Buffer.from(html, 'utf8');
  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-length': body.length });
    res.end(body);
  });
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolvePromise({ server, url: `http://127.0.0.1:${server.address().port}/` }));
  });
}

function capture(url, workDir) {
  const shot = join(workDir, 'capture.png');
  const args = [
    '--headless=new',
    `--user-data-dir=${join(workDir, 'profile')}`,
    `--screenshot=${shot}`,
    `--window-size=${WIDTH},${HEIGHT}`,
    `--force-device-scale-factor=${SCALE}`,
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-sync',
    '--disable-background-networking',
    '--disable-component-update',
    '--metrics-recording-only',
    '--mute-audio',
    '--lang=en-US',
    '--virtual-time-budget=2000',
    '--run-all-compositor-stages-before-draw',
    url,
  ];
  return new Promise((resolvePromise, reject) => {
    const chrome = spawn(findChrome(), args, { stdio: 'ignore' });
    const timer = setTimeout(() => {
      chrome.kill('SIGKILL');
      reject(new Error('Chrome capture timed out'));
    }, 60000);
    chrome.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    chrome.once('exit', (code) => {
      clearTimeout(timer);
      if (code === 0 && existsSync(shot)) resolvePromise(readFileSync(shot));
      else reject(new Error(`Chrome capture failed (exit ${code})`));
    });
  });
}

async function main() {
  const workDir = mkdtempSync(join(tmpdir(), 'og-preview-'));
  let handle = null;
  try {
    handle = await serveCard(CARD);
    const shot = await capture(handle.url, workDir);
    const image = decodePng(shot);
    if (image.width !== WIDTH * SCALE || image.height !== HEIGHT * SCALE) {
      throw new Error(`captured ${image.width}x${image.height}, expected ${WIDTH * SCALE}x${HEIGHT * SCALE}`);
    }
    const png = encodePng(downsample(image));
    mkdirSync(dirname(OUTPUT), { recursive: true });
    writeFileSync(OUTPUT, png);
    console.log(`${OUTPUT} ${WIDTH}x${HEIGHT} ${png.length} bytes sha256 ${createHash('sha256').update(png).digest('hex')}`);
  } finally {
    if (handle) {
      handle.server.closeAllConnections();
      await new Promise((done) => handle.server.close(done));
    }
    rmSync(workDir, { recursive: true, force: true });
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => process.exit(130));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
