/**
 * Server statis pengembangan lokal (bukan bagian aplikasi SONORA).
 * Jalankan dari folder proyek:  node tools/dev-server.mjs
 * Lalu buka http://127.0.0.1:8000/
 * Ubah port dengan variabel PORT, contoh (PowerShell): $env:PORT=8080; node tools/dev-server.mjs
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.PORT) || 8000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const requested = decodeURIComponent(url.pathname).replace(/^\//, '');
    const relative = requested === '' ? 'index.html' : normalize(requested);
    if (relative === '..' || relative.startsWith(`..${sep}`)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 — file tidak ditemukan');
      return;
    }
    const filePath = join(root, relative);
    const body = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 — file tidak ditemukan');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`SONORA berjalan di http://127.0.0.1:${port}/  (Ctrl+C untuk berhenti)`);
});
