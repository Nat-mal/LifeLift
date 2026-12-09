// Life Lift server: serves the website and talks to OpenAI so the API key never reaches the browser.
// No dependencies: uses Node's built-in http server, fetch and .env loader (Node 20.12+).
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './public/lift-ai.js'; // defines globalThis.LifeLiftAI

const __dirname = path.dirname(fileURLToPath(import.meta.url));
if (existsSync(path.join(__dirname, '.env'))) process.loadEnvFile(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT) || 3000;
const MODEL = (process.env.OPENAI_MODEL || '').trim() || globalThis.LifeLiftAI.DEFAULT_MODEL;
const API_KEY = (process.env.OPENAI_API_KEY || '').trim();
const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 12 * 1024 * 1024; // room for a few photos sent as data URLs
// Usage limit per visitor, so a shared link can't run up your OpenAI bill.
const LIMIT_PER_HOUR = Number(process.env.LIMIT_PER_HOUR) || 15;
const hits = new Map(); // ip -> timestamps of recent AI requests

function overLimit(ip) {
  const now = Date.now(), hourAgo = now - 3600_000;
  const recent = (hits.get(ip) || []).filter(t => t > hourAgo);
  if (recent.length >= LIMIT_PER_HOUR) { hits.set(ip, recent); return true; }
  recent.push(now); hits.set(ip, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some(t => t > hourAgo)) hits.delete(k);
  return false;
}
function clientIp(req) {
  // Hosting services put the visitor's address in x-forwarded-for.
  const fwd = req.headers['x-forwarded-for'];
  return (typeof fwd === 'string' && fwd.split(',')[0].trim()) || req.socket.remoteAddress || 'unknown';
}

// ---------- OpenAI call (shared with the browser in public/lift-ai.js) ----------
const { ask, isAIError } = globalThis.LifeLiftAI;
class AIError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
const askOpenAI = body => ask(body, { apiKey: API_KEY, model: MODEL, baseUrl: process.env.OPENAI_BASE_URL, keyHint: 'the key in .env' });

// ---------- HTTP server ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json' };

function sendJSON(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(new AIError(413, 'too_big', 'Those files are too large. Try fewer or smaller photos.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new AIError(400, 'bad_json', 'Bad request.')); } });
    req.on('error', reject);
  });
}

async function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403).end(); return; }
  try {
    if (!(await stat(file)).isFile()) throw new Error();
    let data = await readFile(file);
    // index.html is written as page content (the way Claude artifacts expect it); give it a full document shell here.
    if (file === path.join(PUBLIC_DIR, 'index.html')) {
      data = '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"></head><body>' +
        data.toString('utf8') + '</body></html>';
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/status' && req.method === 'GET') {
    return sendJSON(res, 200, { ai: Boolean(API_KEY), model: MODEL });
  }
  if (url.pathname === '/api/lift') {
    if (req.method !== 'POST') return sendJSON(res, 405, { error: 'method' });
    if (!API_KEY) return sendJSON(res, 503, { error: 'no_key', message: 'The AI isn’t connected yet. Add your OpenAI API key to the .env file and restart the server.' });
    if (overLimit(clientIp(req))) return sendJSON(res, 429, { error: 'limit', message: `You’ve reached ${LIMIT_PER_HOUR} lifts this hour. Take a break and come back soon.` });
    try { return sendJSON(res, 200, await askOpenAI(await readBody(req))); }
    catch (err) {
      if (err instanceof AIError || isAIError(err)) return sendJSON(res, err.status, { error: err.code, message: err.message });
      console.error(err); return sendJSON(res, 500, { error: 'server', message: 'Something went wrong. Please try again.' });
    }
  }
  // GOOGLE_CLIENT_ID in .env takes the place of the blank one in public/config.js.
  if (url.pathname === '/config.js' && GOOGLE_CLIENT_ID) {
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    return res.end('window.LIFELIFT_CONFIG = ' + JSON.stringify({ googleClientId: GOOGLE_CLIENT_ID }) + ';\n');
  }
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res);
  res.writeHead(405).end();
});

server.listen(PORT, () => {
  console.log(`Life Lift running at http://localhost:${PORT}`);
  console.log(API_KEY ? `AI connected (model: ${MODEL})` : 'No OPENAI_API_KEY yet: the site will show example suggestions until you add one to .env.');
});
