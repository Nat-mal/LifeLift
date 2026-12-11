# Life Lift

Small AI helpers for everyday life. People describe their routine, link a calendar or upload a photo or doc, and Life Lift suggests three simple ways AI could take something off their plate.

## Run it on your computer

You need [Node.js](https://nodejs.org) 20.12 or newer. There is nothing to install.

1. Copy `.env.example` to `.env`, then paste your OpenAI API key after `OPENAI_API_KEY=`.
2. Run `npm start`.
3. Open http://localhost:3000.

Without a key, the site still runs and shows example suggestions.

## Settings (`.env`)

| Setting | What it does | Default |
| --- | --- | --- |
| `OPENAI_API_KEY` | Your OpenAI API key. Never commit it. | blank |
| `OPENAI_MODEL` | Which OpenAI model writes the suggestions | `gpt-6.2-astra` |
| `LIMIT_PER_HOUR` | Lifts each visitor can request per hour | `15` |
| `PORT` | Port the server listens on | `3000` |

## GitHub Pages

Every push to `main` publishes `public/` to GitHub Pages (`.github/workflows/pages.yml`). Pages can't run `server.js`, so on Pages each visitor adds their own OpenAI key (+ menu, "Your OpenAI key"). The key is kept in that visitor's browser and requests go straight to OpenAI, billed to them. Without a key, visitors see example suggestions.

To turn it on once: repo **Settings → Pages → Source: GitHub Actions** (needs admin access).

## Share it online with your own key

Deploy this repo to any host that runs Node (Render, Railway, Fly.io and similar):

- **Start command:** `npm start`
- **Environment variables:** add `OPENAI_API_KEY` in the host's settings (not in the code).

The host gives you a public address to share. Every visitor's request is billed to your OpenAI account, so also set a monthly spending limit in the OpenAI dashboard.

## How it works

- `public/index.html` and `public/app.js` are the website.
- "Set it up" on an idea asks the AI for a setup guide made from what the person shared: steps to check off, ready-to-paste messages with their details filled in, and links to the apps involved (`mode: "setup"` in `public/lift-ai.js`).
- `server.js` serves the site and handles `POST /api/lift`. It sends what the person shared to the OpenAI Responses API and asks for structured JSON (what we noticed, plus three options with steps), so the key never reaches the browser.
- People add their own files from the sidebar ("Add files"), the + menu, or by dragging them onto the page. Photos are shrunk in the browser and sent to the AI. Text files are read as text. PDFs and Word (.docx) files have their text read in the browser (PDF.js and Mammoth load from cdnjs the first time one is added); scanned PDFs and other formats are passed by name only. An .ics file becomes the calendar.

## Calendars

People upload their calendar as an .ics file (+ menu, "Upload your calendar", or drag it onto the page). Life Lift reads the next 7 days in the browser, including daily and weekly repeats, and uses them for the week chart and the AI.

- **Google Calendar:** on a computer, Settings → Import & export → Export. Upload the .zip it downloads as it is: Life Lift reads every calendar inside.
- **Apple Calendar (Mac):** File → Export → Export…
- **Outlook:** File → Save Calendar, or Calendar → Share → Publish and download the ICS link.

## Not built yet

- **Signing in to Google Calendar directly.** Calendars come in as uploaded .ics files for now.
- **Saving past lifts across devices.** Past lifts are kept in each visitor's own browser.
