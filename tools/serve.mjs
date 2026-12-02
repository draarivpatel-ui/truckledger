// Tiny static server for local use: node tools/serve.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon' };

function fileForTarget(target, dir) {
  const rawPath = String(target || '/').split('?')[0].split('#')[0];
  if (!rawPath.startsWith('/') || rawPath.includes('\\') || /[\u0000-\u001f\u007f]/.test(rawPath)) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const parts = decoded.split('/').filter((seg) => seg !== '');
  if (parts.some((seg) => seg === '.' || seg === '..' || seg.startsWith('.'))) return null;
  const file = path.resolve(dir, ...(parts.length ? parts : ['index.html']));
  return file.startsWith(dir + path.sep) ? file : null;
}

export function createServer(dir = root) {
  const base = path.resolve(dir);
  return http.createServer((req, res) => {
    try {
      const file = fileForTarget(req.url, base);
      if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
        return;
      }
      res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    } catch {
      res.writeHead(500, { 'content-type': 'text/plain' }).end('internal server error');
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] || 8737);
  createServer().listen(port, '127.0.0.1', () => console.log(`TruckLedger on http://127.0.0.1:${port}/`));
}
