// Server: receives a page outline, asks the AI designer for a redesign spec,
// and serves the landing site. The spec refers to block ids that are only valid
// for that page load, so caching happens in the extension (as selectors), not here.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import provider from './providers/index.js';
import { SYSTEM_PROMPT, VISION_NOTE, SCHEMA, userMessage } from '../shared/design-prompt.js';

const PORT = Number(process.env.PORT || 8787);
const DIR = path.dirname(fileURLToPath(import.meta.url));
const MAX_OUTLINE = 7000; // characters; small models on CPU can't process more in reasonable time

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 8e6) reject(new Error('Request too large')); // screenshots are a few hundred KB
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

// Static files for the landing site (../site). Only known file types, no path traversal.
const SITE_DIR = path.join(DIR, '..', 'site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.css': 'text/css', '.js': 'text/javascript' };

function serveStatic(req, res) {
  const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(SITE_DIR, pathname === '/' ? 'index.html' : pathname);
  const type = TYPES[path.extname(file)];
  if (!file.startsWith(SITE_DIR + path.sep) || !type || !fs.existsSync(file)) return false;
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(file).pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/health') {
      return send(res, 200, { ok: true, provider: provider.name });
    }
    if (req.method === 'GET' && serveStatic(req, res)) return;
    if (req.method !== 'POST' || req.url !== '/redesign') {
      return send(res, 404, { error: 'Not found' });
    }

    const { url, outline, image } = JSON.parse(await readBody(req));
    if (!url || !outline) return send(res, 400, { error: 'url and outline are required' });

    const host = new URL(url).hostname;
    const hasImage = typeof image === 'string' && image.length > 100;
    console.log(`[AI] ${host}: the designer is thinking${hasImage ? ' (with a screenshot)' : ''}...`);
    const started = Date.now();
    const spec = await provider.generate({
      system: SYSTEM_PROMPT,
      visionNote: VISION_NOTE, // added by the provider only if a vision model really sees the image
      user: userMessage(url, String(outline).slice(0, MAX_OUTLINE)),
      schema: SCHEMA,
      image: hasImage ? image : null,
    });
    if (!spec || typeof spec !== 'object') throw new Error('The model did not return JSON');
    const seconds = (Date.now() - started) / 1000;
    console.log(`[AI] ${host}: done in ${seconds.toFixed(1)} s: ${spec.siteType}, ${spec.font}/${spec.width}/${spec.baseSize}px`);
    send(res, 200, { spec, seconds });
  } catch (err) {
    console.error(err);
    send(res, 500, { error: err.message });
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use: the server is probably already running in another window.`);
    console.error(`Stop it (Ctrl+C in that window) or start it on another port: PORT=8788 npm start`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, () => {
  console.log(`Rewebber server: http://localhost:${PORT}  (AI: ${provider.name})`);
});
