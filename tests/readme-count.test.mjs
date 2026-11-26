// TAP count verifier: runs every other test file in a child process, reads only the final
// trailing TAP summary block and checks README.md states the exact total (that suite plus this
// verifier).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const self = path.basename(fileURLToPath(import.meta.url));

function finalTapSummary(stdout) {
  const lines = stdout.replace(/\r\n/g, '\n').trimEnd().split('\n');
  let start = lines.length;
  while (start > 0 && /^# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) /.test(lines[start - 1])) start -= 1;
  const keys = new Map();
  for (const line of lines.slice(start)) {
    const m = line.match(/^# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) (\d+(?:\.\d+)?)$/);
    if (m) keys.set(m[1], Number(m[2]));
  }
  return keys;
}

test('README states the exact unit test count from a real TAP run', { skip: process.env.TRUCKLEDGER_COUNTING === '1' }, () => {
  const others = fs.readdirSync(path.join(root, 'tests')).filter((f) => f.endsWith('.test.mjs') && f !== self).sort().map((f) => path.join('tests', f));
  // A child of the test runner inherits NODE_TEST_CONTEXT and would report to the parent
  // instead of printing TAP, so drop it.
  const childEnv = { ...process.env, TRUCKLEDGER_COUNTING: '1' };
  delete childEnv.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap', ...others], { cwd: root, encoding: 'utf8', env: childEnv, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(run.status, 0, `the counted suite exits 0 (status ${run.status}, signal ${run.signal || 'none'})`);
  const summary = finalTapSummary(run.stdout);
  for (const k of ['tests', 'pass', 'fail']) assert.ok(summary.has(k), `final TAP summary has ${k}`);
  const tests = summary.get('tests');
  assert.ok(tests > 0);
  assert.equal(summary.get('fail'), 0);
  assert.equal(summary.get('pass'), tests);
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const stated = Number((readme.match(/\|\s*Unit tests\s*\|\s*(\d+)\s*\|/) || [])[1]);
  assert.equal(stated, tests + 1, `README says ${stated}, TAP counted ${tests} plus this verifier`);
  const files = Number((readme.match(/\|\s*Unit test files\s*\|\s*(\d+)\s*\|/) || [])[1]);
  assert.equal(files, others.length + 1);
});
