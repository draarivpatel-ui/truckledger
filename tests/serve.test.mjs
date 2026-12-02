import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createServer } from '../tools/serve.mjs';

function request(port, reqPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: reqPath, method: 'GET' }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('static server parses the raw target and never serves decoded traversal or hidden files', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'truckledger-serve-'));
  try {
    const publicDir = path.join(tmp, 'public');
    fs.mkdirSync(publicDir);
    fs.writeFileSync(path.join(publicDir, 'index.html'), 'public index');
    fs.writeFileSync(path.join(publicDir, '.secret'), 'hidden');
    fs.writeFileSync(path.join(tmp, 'outside.txt'), 'outside');
    const server = createServer(publicDir);
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    try {
      const port = server.address().port;
      assert.equal((await request(port, '/')).body, 'public index');
      for (const p of ['/../outside.txt', '/..%2foutside.txt', '/%2e%2e%2foutside.txt', '/.%2foutside.txt', '/.secret', '/%zz']) {
        const r = await request(port, p);
        assert.equal(r.status, 404, p);
        assert.notEqual(r.body, 'outside', p);
      }
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
