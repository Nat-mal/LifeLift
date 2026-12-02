// Life Lift AI: builds the OpenAI request and reads the answer.
// Shared by server.js (Node) and the browser (GitHub Pages, where each visitor uses their own key).
(function (root) {
  var DEFAULT_MODEL = 'gpt-6.2-astra';
  var DEFAULT_BASE_URL = 'https://api.openai.com/v1';

  // What the AI must send back. The page renders exactly these fields.
  var LIFT_SCHEMA = {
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

  var SYSTEM_PROMPT = 'You are Life Lift, a warm, calm guide for people who have never used AI.\n' +
    'Read what the person shares about their life (text, calendar, files, photos) and suggest exactly three\n' +
    'simple, realistic ways AI tools could take something off their plate.\n' +
    'Rules:\n' +
    '- Write for a beginner: plain everyday words, no tech jargon, no hype.\n' +
    '- Make each option specific to their situation; reuse details they gave.\n' +
    '- Order options from easiest to try to most involved.\n' +
    '- Suggest only things today\'s common AI assistants and apps can actually do.\n' +
    '- Never give medical, legal or financial advice; for those topics suggest organizing or preparing questions instead.\n' +
    '- Steps must be small first actions they could do today.';

  function AIError(status, code, message) {
    var e = new Error(message); e.name = 'AIError'; e.status = status; e.code = code; return e;
  }

  function buildUserContent(o) {
    var parts = [];
    var text = 'About me:\n' + o.prompt;
    if (o.calendar.length) {
      text += '\n\nMy calendar this week:\n' + o.calendar.map(function (e) { return '- ' + e.day + ' ' + e.start + '–' + e.end + ': ' + e.title; }).join('\n');
    }
    var named = o.files.filter(function (f) { return f && f.name; });
    if (named.length) {
      text += '\n\nFiles I shared: ' + named.map(function (f) { return f.name; }).join(', ');
      named.filter(function (f) { return f.text; }).forEach(function (f) {
        text += '\n\n--- ' + f.name + ' ---\n' + String(f.text).slice(0, 8000);
      });
    }
    if (o.previous) {
      text += '\n\nYou previously suggested:\n' + o.previous.options.map(function (p, i) { return (i + 1) + '. ' + p.title; }).join('\n');
    }
    if (o.followUps.length) {
      text += '\n\nMy follow-up requests (newest last):\n' + o.followUps.map(function (f) { return '- ' + f; }).join('\n');
      text += '\nUpdate the three options to reflect these requests.';
    }
    parts.push({ type: 'input_text', text: text });
    named.filter(function (f) { return typeof f.image === 'string' && f.image.indexOf('data:image/') === 0; })
      .slice(0, 4)
      .forEach(function (f) { parts.push({ type: 'input_image', image_url: f.image }); });
    return parts;
  }

  // body: { prompt, calendar, files, followUps, previous } as sent by the page.
  function buildRequest(body, model) {
    var prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 4000) : '';
    if (!prompt) throw AIError(400, 'empty', 'Tell us a little about your day first.');
    return {
      model: model || DEFAULT_MODEL,
      input: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user', content: buildUserContent({
            prompt: prompt,
            calendar: Array.isArray(body.calendar) ? body.calendar.slice(0, 60) : [],
            files: Array.isArray(body.files) ? body.files.slice(0, 10) : [],
            followUps: Array.isArray(body.followUps) ? body.followUps.slice(-6).map(function (s) { return String(s).slice(0, 1000); }) : [],
            previous: body.previous && Array.isArray(body.previous.options) ? body.previous : null
          })
        }
      ],
      text: { format: { type: 'json_schema', name: 'life_lift', strict: true, schema: LIFT_SCHEMA } }
    };
  }

  // opts: { apiKey, model, baseUrl, keyHint }. keyHint says where the key lives, for error messages.
  function ask(body, opts) {
    var model = (opts.model || '').trim() || DEFAULT_MODEL;
    var keyHint = opts.keyHint || 'your key';
    var url = (opts.baseUrl || DEFAULT_BASE_URL).replace(/\/$/, '') + '/responses';
    var payload;
    try { payload = buildRequest(body, model); } catch (e) { return Promise.reject(e); }

    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + opts.apiKey },
      body: JSON.stringify(payload),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(60000) : undefined
    }).catch(function (err) {
      if (typeof console !== 'undefined') console.error('[openai] network', err && err.message);
      throw AIError(502, 'network', 'Couldn’t reach the AI. Check your internet connection and try again.');
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var msg = (data && data.error && data.error.message) || '';
          if (typeof console !== 'undefined') console.error('[openai]', res.status, msg);
          if (res.status === 401) throw AIError(401, 'auth', 'The OpenAI API key was rejected. Check ' + keyHint + '.');
          if (res.status === 429) throw AIError(429, 'busy', 'The AI is busy or out of credit right now. Try again in a minute.');
          if (res.status === 404 || (res.status === 400 && /model/i.test(msg)))
            throw AIError(502, 'model', 'The model “' + model + '” isn’t available on this key.');
          throw AIError(502, 'openai', 'Something went wrong reaching the AI. Please try again.');
        }
        if (data.status === 'incomplete') throw AIError(502, 'incomplete', 'The AI stopped early. Please try again.');
        var contents = [];
        (data.output || []).forEach(function (o) { contents = contents.concat(o.content || []); });
        if (contents.some(function (c) { return c.type === 'refusal'; }))
          throw AIError(422, 'refusal', 'The AI couldn’t help with that one. Try describing it a different way.');
        var text = data.output_text || contents.filter(function (c) { return c.type === 'output_text'; }).map(function (c) { return c.text; }).join('');
        try { return JSON.parse(text); }
        catch (e) { throw AIError(502, 'parse', 'The AI sent back something unexpected. Please try again.'); }
      });
    });
  }

  root.LifeLiftAI = { DEFAULT_MODEL: DEFAULT_MODEL, ask: ask, buildRequest: buildRequest, isAIError: function (e) { return e && e.name === 'AIError'; } };
})(typeof globalThis !== 'undefined' ? globalThis : this);
