import http from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';
const option = (name, fallback) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : fallback; };
const root = path.resolve(option('--root', 'Builds/Web')), port = Number(option('--port', '8080'));
const types = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
const server = http.createServer((request, response) => {
  let file;
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    file = path.resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname));
    if (file !== root && !file.startsWith(root + path.sep)) throw new Error('Outside web root');
    if (!statSync(file).isFile()) throw new Error('Not a file');
  } catch { response.writeHead(404); response.end('Not found'); return; }
  const gzip = file.endsWith('.gz'), extension = path.extname(gzip ? file.slice(0, -3) : file);
  const size = statSync(file).size;
  const headers = { 'Content-Type': types[extension] ?? 'application/octet-stream', ...(gzip ? { 'Content-Encoding': 'gzip' } : {}), 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' };
  let start = 0, end = size - 1, status = 200;
  if (request.headers.range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
    if (match && (match[1] || match[2])) {
      start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
      end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    } else start = size;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) {
      response.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }); response.end(); return;
    }
    status = 206; headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  response.writeHead(status, { ...headers, 'Content-Length': Math.max(0, end - start + 1) });
  if (request.method === 'HEAD' || size === 0) { response.end(); return; }
  createReadStream(file, { start, end }).pipe(response);
}).listen(port, '127.0.0.1', () => console.log(`Unity Web: http://127.0.0.1:${server.address().port} (${root})`));
