/*
  Local preview server.

    node tools/serve.mjs            -> http://localhost:8770
    node tools/serve.mjs 9000       -> another port
    node tools/serve.mjs --lan      -> also reachable from a phone on the same Wi-Fi

  The zoom animation is loaded as JavaScript modules, and browsers refuse to
  load modules from a file opened straight off the disk. Opening index.html by
  double-clicking still works, but it shows the still drawings instead of the
  animation. This server is how you see the real thing before you push.

  It only reads files from the site folder. It is not part of the live site.
*/
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const lan = args.includes('--lan');
const port = Number(args.find((arg) => /^\d+$/.test(arg))) || 8770;
const host = lan ? '0.0.0.0' : '127.0.0.1';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

async function resolveFile(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath.split('?')[0].split('#')[0]));
  const target = resolve(join(ROOT, clean));
  if (target !== ROOT && !target.startsWith(ROOT + sep)) return null;
  try {
    const info = await stat(target);
    if (info.isDirectory()) {
      const index = join(target, 'index.html');
      await stat(index);
      return index;
    }
    return target;
  } catch {
    return null;
  }
}

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  let file = null;
  try {
    file = await resolveFile(request.url || '/');
  } catch {
    file = null;
  }

  let status = 200;
  if (!file) {
    status = 404;
    file = join(ROOT, '404.html');
  }

  try {
    const body = await readFile(file);
    response.writeHead(status, {
      'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. The preview may already be running: http://localhost:${port}`);
    console.error(`Or pick another port: node tools/serve.mjs ${port + 1}`);
  } else {
    console.error(error.message);
  }
  process.exit(1);
});

server.listen(port, host, () => {
  console.log(`Preview: http://localhost:${port}`);
  if (lan) {
    const addresses = Object.values(networkInterfaces())
      .flat()
      .filter((item) => item && item.family === 'IPv4' && !item.internal)
      .map((item) => `http://${item.address}:${port}`);
    if (addresses.length) console.log(`On your phone (same Wi-Fi): ${addresses.join('  or  ')}`);
  }
  console.log('Press Ctrl+C to stop.');
});
