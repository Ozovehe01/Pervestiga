<img src="src/app/icon.svg" width="72" alt="The Pervestiga mark">

# Pervestiga

A research notebook for your code: https://pervestiga.vercel.app

*Pervestiga* is Latin for "investigate thoroughly", from *per* (through) and *vestigium* (a footprint, a trace). The mark is a P whose stem walks off in two square footsteps, the traces an inquiry follows, with a dot in its bowl for the finding.

Each note holds what you meant to try, the code you ran, what it printed and drew, and whether it worked. Notes link to each other, so a line of work (attempt 1, attempt 2, the fix that finally worked) stays in one place instead of being spread across scripts and chat logs. Each note has an Assistant that does the work in it and can draw on your other notes.

The notebook is an app, for [Android](https://pervestiga.vercel.app/android) ([code](https://github.com/Ozovehe01/pervestiga-android)) and [Windows](https://pervestiga.vercel.app/windows) ([code](https://github.com/Ozovehe01/pervestiga-desktop)). What each one does is described there. This repository is the other two parts:

- **The website**: what Pervestiga is, the downloads, the guide and the policies. It also opens notes people share by link, and has an account page where anyone can download everything they have stored, or delete their account.
- **The server the app uses**, under `/api`: heavy runs and GPUs, the Assistant and Fix, the cloud computer behind the app's Terminal, the user's GitHub and Hugging Face connections, and the Models lab.

The notebook used to run in the browser too. Its last version is commit `867dd56`; its old addresses lead to the account page.

## What the server does

- **Runs** on Modal: Python with TensorFlow, PyTorch, JAX and most of PyPI, plus R, Julia, Octave (for MATLAB code), C, C++ and Fortran. A GPU is picked when the code needs one, up to 20 GPU runs a day per account, and a run can last up to nearly a day (`# timeout: 6h`, `# gpu: A100`). A run is watched: one whose loss stays NaN or infinite is stopped, and the app is told about a climbing loss, an idle GPU or no output.
- **Outputs**: figures, tables, animations and interactive charts are captured as files with the run (`public/workers/pv_capture.py`), and printed text is read into tables and labelled values (`src/lib/run/printed.ts`).
- **Jupyter's commands** in a Python cell: `%pip install …`, `!git clone …`, a whole `%%bash` cell. What they install is the note's, in its terminal and its other cells (`src/lib/run/shell-lines.ts`).
- **Runs on the user's own Hugging Face account**, paid to Hugging Face, once they allow it. They agree to the most a run can cost before it starts, and the Assistant can't start one (`src/lib/server/hf-jobs.ts`, `own-account.ts`).
- **The cloud computer**: a Linux machine, one per account, with a folder for each note, up to 16 CPUs and 64 GB, with no daily limit on CPU work. It keeps what is installed on it. `gpu A100 2h python train.py` runs a command on one with a GPU, counted against the day's GPU runs; `on test1 npm test` runs it on a separate clean machine (`src/lib/server/machine.ts`, `machine-gpu.ts`, `pv_machine.py`).
- **GitHub**: git on that machine never holds the user's key. It goes through `/api/git`, which adds the key and lets the Assistant's pushes through only to repositories the user said yes to. What the user types in the terminal is not guarded (`src/lib/server/github.ts`).
- **The Assistant** writes and runs cells until they work, finds and fetches real datasets (never stand-ins), finds papers and cites them, and keeps going for up to about an hour after the app is closed (`src/lib/ai/`, `src/lib/server/agent-away.ts`). The Referee, a second AI, looks up the standard for serious work and reviews the result before the Assistant can finish.
- **Models**: what a server run saves under `/lab` is kept. The lab lists the models there, gets one from Hugging Face, tries it with a prompt, gives a private download link, and pushes it to the user's Hugging Face.
- **Sharing**: a note is shared with people by username, or with a link anyone can open here, read-only.

Everything Pervestiga provides is free, with no card. Fix and the Assistant run on Claude (Sonnet by default, or Haiku), on Pervestiga's own Anthropic account: 100 AI requests a day and 1,000 credits (US$10 of Claude usage) a month per person. Finding related notes by meaning runs inside Supabase and doesn't count.

## Run it locally

You need Node.js 20+ and a Supabase project.

```bash
cp .env.example .env.local   # set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY
npm ci
npm run dev                  # http://localhost:3000
npm run check                # typecheck, lint and tests
npm run build
```

Environment variables (never commit their values):

| Variable | For |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Everything. Public; data is protected by Row Level Security |
| `ANTHROPIC_API_KEY` | Fix and the Assistant (Claude) |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Google sign-in (optional) |
| `MODAL_TOKEN_ID`, `MODAL_TOKEN_SECRET` | Server runs |
| `RUN_REFUND_KEY` | Giving a GPU run back when the server couldn't start |
| `KEY_ENCRYPTION_SECRET` | Encrypting the keys people connect (Hugging Face, GitHub). 32+ random characters; never change it |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_APP_SLUG` | Connecting GitHub by signing in (optional): a GitHub App whose callback is `<address>/api/github/callback` and whose setup URL is `<address>/api/github/installed`, with write access to contents, workflows, pull requests, issues and administration (to make a repository). The slug is the end of its `github.com/apps/…` address. Without them, people paste a token |
| `APP_ORIGIN` | The app's address when it's on a custom domain (optional) |
| `SUPABASE_PROJECT_REF`, `SUPABASE_ACCESS_TOKEN` | `npm run db:migrate` only |

Apply the database migrations in `supabase/migrations/` with:

```bash
SUPABASE_PROJECT_REF=<ref> SUPABASE_ACCESS_TOKEN=<token> npm run db:migrate
```

Each production build on Vercel also builds the server's Python image on Modal, so the first run after a change doesn't wait for it. To build it by hand: `npm run modal:image`.

## How it's built

Next.js 15, React 19, TypeScript and Tailwind CSS v4 on Vercel; pushes to main deploy. Supabase holds the data (Postgres with Row Level Security on every table), sign-in and run outputs. Server runs happen in Modal sandboxes, or as Hugging Face Jobs on the user's own account, and AI requests go to Claude through the Anthropic SDK from the server (`ANTHROPIC_API_KEY`), never from the app. The Assistant keeps one conversation per request: Claude's own turns, thinking included, go back unchanged with each step's tool results, so it keeps its reasoning and reads the earlier part from the prompt cache. Search by meaning uses the gte-small model inside a Supabase Edge Function (`supabase/functions/note-search`) and pgvector; deploy it with `supabase functions deploy note-search`. [ARCHITECTURE.md](ARCHITECTURE.md) has the folder layout and how to swap the database, sandbox or model provider.

The Android app takes the rules it shares with the server from this repository: JSON fixtures in `tests/fixtures/`, and the modules its `scripts/web-fixtures.mjs` and `scripts/web-engines.mjs` load (some are used by nothing else here, such as `src/lib/run/ruff.ts`, `src/lib/run/legible.ts` and `src/lib/notes/attempts.ts`, and the packages `@astral-sh/ruff-wasm-web` and `d3-force`). Its CI fails if the two drift apart.

## Credits

Built with AI coding assistance from Claude Code, Anthropic's coding agent. The author designed the product, directed the work, reviewed it, and tested it.

In the product, Fix and the Assistant use Claude (Anthropic).

Fonts: Newsreader, Inter and JetBrains Mono, under the SIL Open Font License. Libraries are listed in `package.json`, including Next.js, React, Lezer, Supabase JS, Ruff, d3-force, KaTeX and zod. Plotly.js, Vega and BokehJS load when a shared note has such a chart. Each is under its own license.

## Limits

- Server runs cost money on Modal, so GPU runs are capped at 20 a day per account, and at most 3 runs go at once. A GPU run counts one for each hour it may take (`# timeout:`).
- One save to GitHub from the cloud can send about 4 MB, the most a request to Vercel can carry. The app's own Linux on the phone has no such limit.
- The Models lab is limited per hour: 60 refreshes, 10 download links, 20 gets (each up to 15 GB, within 5 minutes) and 20 pushes to Hugging Face. Trying a model counts as a GPU run.
- AI is limited per account to 100 requests a day (each Assistant step, Fix or look at a figure is one) and 1,000 credits a month (one credit is one US cent of what Claude charged). Asking other notes is capped at 12 requests per request.
- Confirmation emails go through Gmail, so about 500 can go out a day.

## License

All rights reserved. See [LICENSE](LICENSE). The code is published for viewing only; using or copying it needs written permission.
