// Local preview: node server.mjs  ->  http://127.0.0.1:8783
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import live from './api/live.js';

const ROOT = path.resolve(import.meta.dirname, 'public'), PORT = 8783;
// the same security headers as production (vercel.json), so a page that breaks them is caught here first
const HEAD = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'vercel.json'), 'utf8')).headers[0].headers.filter((h) => h.key !== 'Strict-Transport-Security');
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };

http.createServer((req, res) => {
  let p;
  for (const h of HEAD) res.setHeader(h.key, h.value);
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.statusCode = 400; return res.end(); }
  if (p === '/api/live') return live(req, res);
  const f = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.statusCode = 404; return res.end('not found'); }
  res.setHeader('Content-Type', TYPE[path.extname(f)] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-cache');
  fs.createReadStream(f).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log('http://127.0.0.1:' + PORT));
