import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve('docs'), types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const port = Number(process.env.PORT) || 4173;
http.createServer((q, r) => {
  const file = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return r.writeHead(404).end('Not found');
  r.writeHead(200, { 'content-type': (types[path.extname(file)] ?? 'application/octet-stream') + '; charset=utf-8' }); fs.createReadStream(file).pipe(r);
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
