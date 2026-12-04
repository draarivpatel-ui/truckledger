// Repository hygiene: offline-only runtime, no dashes, no machine paths, license and citations.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEXT_EXT = new Set(['.mjs', '.js', '.html', '.css', '.md', '.json', '.svg', '.txt', '']);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules' || e.name === '.DS_Store') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (TEXT_EXT.has(path.extname(e.name))) out.push(p);
  }
  return out;
}
const files = walk(root);
const runtime = ['index.html', 'styles.css', 'favicon.svg', ...fs.readdirSync(path.join(root, 'js')).map((f) => `js/${f}`)];
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('no file contains an em dash or en dash', () => {
  const bad = files.filter((f) => /[\u2013\u2014]/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f));
  assert.deepEqual(bad, []);
});

test('no file contains an internal machine path', () => {
  const pattern = new RegExp(['/Us' + 'ers/', '~/' + 'Hub', 'Hub/' + 'work', '/priv' + 'ate/tmp'].map((s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|'));
  const bad = files.filter((f) => pattern.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f));
  assert.deepEqual(bad, []);
});

test('runtime files make no external requests (only the SVG namespace URI and social metadata URLs appear)', () => {
  for (const rel of runtime) {
    const withoutSocialMetadata = rel === 'index.html'
      ? read(rel).replace(/<meta\s+[^>]*(?:og:|twitter:)[^>]*>/g, '')
      : read(rel);
    const src = withoutSocialMetadata.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
    assert.ok(!/https?:\/\//.test(src), `${rel} has a URL`);
    assert.ok(!/@import|url\(\s*['"]?(?!data:)/.test(src) || rel.endsWith('.mjs'), `${rel} loads a resource`);
  }
});

test('the page has a strict CSP, no inline scripts and no inline style attributes', () => {
  const html = read('index.html');
  assert.match(html, /Content-Security-Policy[^>]+default-src 'self'; script-src 'self'; style-src 'self'/);
  assert.ok(!/<script(?![^>]*\bsrc=)/.test(html));
  for (const rel of runtime) assert.ok(!/\sstyle="/.test(read(rel)), `${rel} has an inline style attribute`);
  assert.ok(!/print-sheet[^>]*aria-hidden/.test(html), 'print sheet is never aria-hidden');
});

test('the MIT license names the 2026 copyright holder', () => {
  const lic = read('LICENSE');
  assert.match(lic, /^MIT License/);
  assert.match(lic, /Copyright \(c\) 2026 Aariv Patel/);
});

test('the README cites every FDA Food Code 2022 section and the EPA WARM factors it uses', () => {
  const readme = read('README.md');
  for (const s of ['3-501.16', '3-501.14', '3-401.11', '3-403.11', '5-401.11', '5-202.12', '3-501.19', 'WARM Version 16', '3.66', '0.76', '15.10']) assert.ok(readme.includes(s), s);
  assert.ok(/not legal advice/i.test(readme));
});

test('package.json runs the suite serially and has no dependencies', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts.test, 'node --test --test-concurrency=1');
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(pkg.license, 'MIT');
});
