// Local development server for SmartSlide Gesture Presentation System.
// Uses the exact same Auth/Profile/Admin core as Vercel Serverless Functions (lib/authCore.mjs).
//   node server.mjs [port]      ->  http://localhost:5173
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApiRequest, loadUsers } from '../lib/authCore.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.argv[2] || process.env.PORT || 5173);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

// Seed default ADMIN on startup
loadUsers().catch(() => {});

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      return await handleApiRequest(req, res);
    }

    if (url.pathname.startsWith('/data/') || url.pathname.startsWith('/lib/') || url.pathname.startsWith('/api/')) {
      res.writeHead(403).end('forbidden');
      return;
    }

    // Map /vendor/* directly to node_modules in local dev so npm start works without rebuilding
    let relPath = decodeURIComponent(url.pathname);
    if (relPath === '/vendor/jszip.min.js') {
      relPath = '/node_modules/jszip/dist/jszip.min.js';
    } else if (relPath.startsWith('/vendor/mediapipe/')) {
      relPath = '/node_modules/@mediapipe/tasks-vision/' + relPath.slice('/vendor/mediapipe/'.length);
    } else if (relPath.startsWith('/vendor/ort/')) {
      relPath = '/node_modules/onnxruntime-web/dist/' + relPath.slice('/vendor/ort/'.length);
    }

    let filePath = normalize(join(ROOT, relPath));
    if (!filePath.startsWith(ROOT)) { res.writeHead(403).end('forbidden'); return; }
    if ((await stat(filePath).catch(() => null))?.isDirectory()) filePath = join(filePath, 'index.html');
    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
  }
}).listen(PORT, () => console.log(`SmartSlide running at http://localhost:${PORT}`));
