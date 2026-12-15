import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { attachGame } from './game.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

const MOUNTS = [
  ['/vendor/addons/', 'node_modules/three/examples/jsm'],
  ['/vendor/', 'node_modules/three/build'],
  ['/', 'public'],
];

export function startServer(port, options) {
  const server = http.createServer(async (req, res) => {
    try {
      let url = decodeURIComponent(req.url.split('?')[0]);
      if (url === '/') url = '/index.html';
      const [prefix, dir] = MOUNTS.find(([m]) => url.startsWith(m));
      const base = path.join(root, dir);
      const file = path.join(base, url.slice(prefix.length));
      const vendor = prefix !== '/';
      if (!file.startsWith(base + path.sep)) throw new Error('outside root');
      const body = await readFile(file);
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': vendor ? 'public, max-age=86400' : 'no-cache',
      });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  const wss = new WebSocketServer({ server, maxPayload: 2048 });
  const stop = attachGame(wss, options);
  return new Promise((resolve) => {
    server.listen(port, () => resolve({
      port: server.address().port,
      close: () => { stop(); wss.clients.forEach((c) => c.terminate()); server.close(); },
    }));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { port } = await startServer(Number(process.env.PORT) || 3000);
  console.log(`Poker Party running on http://localhost:${port}`);
}
