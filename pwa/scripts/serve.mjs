#!/usr/bin/env node
// Durable local host for the installed PWA, with device API proxies.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(HERE, '..', 'dist');
const PORT = Number(process.env.MIFIPANEL_PORT || 4173);
const TARGET = new URL(process.env.OPENUI_TARGET || 'http://192.168.0.1:9090');
const DATAD = process.env.DATAD_TARGET ? new URL(process.env.DATAD_TARGET) : null;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
};

function proxy(req, res, target) {
  const transport = target.protocol === 'https:' ? https : http;
  const upstream = transport.request(
    {
      hostname: target.hostname,
      port: target.port,
      path: target.pathname + target.search,
      method: req.method,
      headers: { ...req.headers, host: target.host },
    },
    (upRes) => {
      res.writeHead(upRes.statusCode || 502, upRes.headers);
      upRes.pipe(res);
    },
  );
  upstream.on('error', (err) => {
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: `upstream unreachable: ${err.message}` }));
  });
  req.pipe(upstream);
}

http
  .createServer((req, res) => {
    if (req.url.startsWith('/api/')) return proxy(req, res, new URL(req.url, TARGET));
    if (DATAD && (req.method === 'GET' && req.url === '/datad/state'
        || req.method === 'POST' && req.url === '/datad/auth/login')) {
      return proxy(req, res, new URL(req.url.slice('/datad'.length), DATAD));
    }

    let file;
    try {
      const url = new URL(req.url, 'http://localhost');
      file = path.resolve(DIST, `.${decodeURIComponent(url.pathname)}`);
    } catch {
      res.writeHead(400).end('bad request');
      return;
    }
    const relative = path.relative(DIST, file);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    if (relative === '' || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(DIST, 'index.html');
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404).end('not found');
        return;
      }
      res.writeHead(200, {
        'content-type': MIME[path.extname(file)] || 'application/octet-stream',
        'cache-control': file.endsWith('index.html') ? 'no-store' : 'public, max-age=3600',
      });
      res.end(data);
    });
  })
  .listen(PORT, '127.0.0.1', () => {
    console.log(`MiFiPanel on http://localhost:${PORT} -> ${TARGET.origin}`);
  });
