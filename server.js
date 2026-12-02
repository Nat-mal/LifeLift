// Life Lift server: serves the website and talks to OpenAI so the API key never reaches the browser.
// No dependencies: uses Node's built-in http server, fetch and .env loader (Node 20.12+).
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
if (existsSync(path.join(__dirname, '.env'))) process.loadEnvFile(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT) || 3000;
const MODEL = (process.env.OPENAI_MODEL || '').trim() || 'gpt-6.2-astra';
const API_KEY = (process.env.OPENAI_API_KEY || '').trim();
const OPENAI_URL = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '') + '/responses';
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

// What the AI must send back. The page renders exactly these fields.
const LIFT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['noticed', 'heading', 'subheading', 'options'],
  properties: {
    noticed: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'body'],
      properties: {
        title: { type: 'string', description: 'One short sentence naming the main pain point, under 60 characters.' },
        body: { type: 'string', description: 'One or two plain sentences explaining why, using details the person gave.' }
      }
    },
    heading: { type: 'string', description: 'Title for the options list, like "Three ways to lighten those evenings".' },
    subheading: { type: 'string', description: 'One short encouraging line.' },
    options: {
      type: 'array',
      minItems: 3,
      maxItems: 3,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'body', 'tools', 'steps'],
        properties: {
          title: { type: 'string', description: 'Short, concrete idea, under 55 characters.' },
          body: { type: 'string', description: 'What the AI does and what the person gets, 1–2 sentences, no jargon.' },
          tools: { type: 'string', description: 'Everyday tools it works with, e.g. "Google Calendar, text messages".' },
          steps: {
            type: 'array', minItems: 3, maxItems: 3,
            items: { type: 'string', description: 'A first step a beginner can do in a minute, under 45 characters.' }
          }
        }
      }
    }
  }
};

const SYSTEM_PROMPT = `You are Life Lift, a warm, calm guide for people who have never used AI.
Read what the person shares about their life (text, calendar, files, photos) and suggest exactly three
simple, realistic ways AI tools could take something off their plate.
Rules:
- Write for a beginner: plain everyday words, no tech jargon, no hype.
- Make each option specific to their situation; reuse details they gave.
- Order options from easiest to try to most involved.
- Suggest only things today's common AI assistants and apps can actually do.
- Never give medical, legal or financial advice; for those topics suggest organizing or preparing questions instead.
- Steps must be small first actions they could do today.`;

function buildUserContent({ prompt, calendar, files, followUps, previous }) {
  const parts = [];
  let text = `About me:\n${prompt}`;

  if (calendar && calendar.length) {
    text += `\n\nMy calendar this week:\n` + calendar.map(e => `- ${e.day} ${e.start}–${e.end}: ${e.title}`).join('\n');
  }
  const named = (files || []).filter(f => f && f.name);
  if (named.length) {
    text += `\n\nFiles I shared: ${named.map(f => f.name).join(', ')}`;
    named.filter(f => f.text).forEach(f => {
      text += `\n\n--- ${f.name} ---\n${String(f.text).slice(0, 8000)}`;
    });
  }
  if (previous) {
    text += `\n\nYou previously suggested:\n${previous.options.map((o, i) => `${i + 1}. ${o.title}`).join('\n')}`;
  }
  if (followUps && followUps.length) {
    text += `\n\nMy follow-up requests (newest last):\n` + followUps.map(f => `- ${f}`).join('\n');
    text += `\nUpdate the three options to reflect these requests.`;
  }
  parts.push({ type: 'input_text', text });

  named.filter(f => typeof f.image === 'string' && f.image.startsWith('data:image/'))
    .slice(0, 4)
    .forEach(f => parts.push({ type: 'input_image', image_url: f.image }));

  return parts;
}


// ---------- OpenAI call (REST, Responses API) ----------
class AIError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }

async function askOpenAI(body) {
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 4000) : '';
  if (!prompt) throw new AIError(400, 'empty', 'Tell us a little about your day first.');

  const payload = {
    model: MODEL,
    input: [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user', content: buildUserContent({
          prompt,
          calendar: Array.isArray(body.calendar) ? body.calendar.slice(0, 60) : [],
          files: Array.isArray(body.files) ? body.files.slice(0, 10) : [],
          followUps: Array.isArray(body.followUps) ? body.followUps.slice(-6).map(s => String(s).slice(0, 1000)) : [],
          previous: body.previous && Array.isArray(body.previous.options) ? body.previous : null
        })
      }
    ],
    text: { format: { type: 'json_schema', name: 'life_lift', strict: true, schema: LIFT_SCHEMA } }
  };

  let res;
  try {
    res = await fetch(OPENAI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(60_000)
    });
  } catch (err) {
    console.error('[openai] network', err.message);
    throw new AIError(502, 'network', 'Couldn’t reach the AI. Check your internet connection and try again.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[openai]', res.status, data?.error?.message);
    if (res.status === 401) throw new AIError(401, 'auth', 'The OpenAI API key was rejected. Check the key in .env.');
    if (res.status === 429) throw new AIError(429, 'busy', 'The AI is busy or out of credit right now. Try again in a minute.');
    if (res.status === 404 || res.status === 400 && /model/i.test(data?.error?.message || ''))
      throw new AIError(502, 'model', `The model “${MODEL}” isn’t available on this key. Set OPENAI_MODEL in .env.`);
    throw new AIError(502, 'openai', 'Something went wrong reaching the AI. Please try again.');
  }
  if (data.status === 'incomplete') throw new AIError(502, 'incomplete', 'The AI stopped early. Please try again.');

  const contents = (data.output || []).flatMap(o => o.content || []);
  if (contents.some(c => c.type === 'refusal'))
    throw new AIError(422, 'refusal', 'The AI couldn’t help with that one. Try describing it a different way.');
  const text = data.output_text || contents.filter(c => c.type === 'output_text').map(c => c.text).join('');
  try { return JSON.parse(text); }
  catch { throw new AIError(502, 'parse', 'The AI sent back something unexpected. Please try again.'); }
}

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
      if (err instanceof AIError) return sendJSON(res, err.status, { error: err.code, message: err.message });
      console.error(err); return sendJSON(res, 500, { error: 'server', message: 'Something went wrong. Please try again.' });
    }
  }
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res);
  res.writeHead(405).end();
});

server.listen(PORT, () => {
  console.log(`Life Lift running at http://localhost:${PORT}`);
  console.log(API_KEY ? `AI connected (model: ${MODEL})` : 'No OPENAI_API_KEY yet: the site will show example suggestions until you add one to .env.');
});
