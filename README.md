<img src="src/app/icon.svg" width="72" alt="The Pervestiga mark">

# Pervestiga

A research notebook for your code: https://pervestiga.vercel.app

*Pervestiga* is Latin for "investigate thoroughly", from *per* (through) and *vestigium* (a footprint, a trace). The mark is a P whose stem walks off in two square footsteps, the traces an inquiry follows, with a dot in its bowl for the finding.

Each note holds what you meant to try, the code you ran, what it printed and drew, and whether it worked. Notes link to each other, so a line of work (attempt 1, attempt 2, the fix that finally worked) stays in one place instead of being spread across scripts and chat logs. Each note has an Assistant that does the work in it and can draw on your other notes.

There's also an [Android app](https://pervestiga.vercel.app/android) ([code](https://github.com/Ozovehe01/pervestiga-android)) that uses the same account.

## What it does

- Notes have a Markdown body with LaTeX math and any number of code cells. Each cell can have a note before the run (what you expect) and after it (what happened). You mark a note Successful or Failed yourself; nothing else changes that.
- Python and R run in the browser (Pyodide and WebR). Packages load on demand, and most of PyPI works.
- Code a browser can't run goes to the server on Modal: Python with TensorFlow, PyTorch, JAX and most of PyPI, plus R, Julia, Octave (for MATLAB code), C, C++ and Fortran. A GPU is picked automatically when the code needs one, up to 20 GPU runs a day per account.
- **Where it runs**, in a cell's menu, picks the machine and the time limit and says what it costs first. A server run is watched: one whose loss stays NaN or infinite is stopped, and the cell warns about a climbing loss, an idle GPU or no output.
- **What it prints is laid out**: tables as tables, each value beside its name, long logs and library messages folded. "As printed" shows the exact text (`src/lib/run/printed.ts`).
- Python cells can run on your own Hugging Face account, paid to Hugging Face, once you allow it. You agree to the most a run can cost before it starts, it uses none of your GPU runs here, and the Assistant can't start one.
- Code written for a GPU (PyTorch `.cuda()`, CuPy) still runs where there's no GPU; it's moved to the CPU.
- Figures, tables, animations and interactive charts (Plotly, Altair, Bokeh) are saved with the run. Each opens on its own page and downloads: figures and charts as PNG, JPG, WebP, SVG or PDF, tables as CSV, animations as MP4 or GIF, and interactive charts as HTML.
- Experiment tracking: a cell that ends with `log(accuracy=acc, lr=lr)` adds its run to the note's Runs table and chart, so runs with different settings sit side by side.
- Attempts: New attempt copies a note to try one change, and the note shows the family as a tree, each attempt with its change and its score against its parent.
- Every run keeps the exact code it ran, to compare with the code now or put back.
- The Data library keeps your datasets (50 MB a file, 250 MB in all). Add a file by upload or by its address, or search Hugging Face, Zenodo, OpenML, Harvard Dataverse and figshare at once. A cell opens a library file by name (`pd.read_csv("iris.csv")`) in the browser, on the phone and on the server, and `save_data("file.h5")` keeps a file a cell downloaded or made.
- Hugging Face can be connected (Data → Sources) for gated and private models and datasets. Letting Pervestiga start runs on your account there is a separate permission.
- Models: anything a server run saves under `/lab` is kept between runs. The Models page lists the models there (LoRA adapters, transformers, sentence-transformers, GGUF, ONNX, scikit-learn, PyTorch, Keras), searches Hugging Face and gets a model into the lab, tries a text-generation model with a prompt on a GPU, gives the code that loads one, downloads it over a 30-minute private link, and pushes it to a repo on your Hugging Face account (private by default, with a model card). Runs can last up to 6 hours (`# timeout: 6h`), on a T4, L4, A10G, A100, L40S, A100-80GB or H100 (`# gpu:` picks one).
- While a server cell trains, it draws the numbers it logs (or a Hugging Face Trainer's losses) live, with the progress bar's count, the time left and the GPU's use.
- Figures collects every figure across your notes in one place, and a note's Contents lists its headings and cells to jump to.
- Export a whole note as a Jupyter notebook, a single web page or Markdown.
- Fix proposes a corrected program after an error, as a diff you accept or reject.
- The Assistant answers questions about a note and can do the work in it: write and run cells until they work, find and fetch real datasets (never stand-ins), find, get, try, download and push models, and write in the note. Type or speak. It shows each step as it goes; write to it while it works to change its course, and Undo puts everything back. Leave the page and it keeps going on the server for up to about an hour.
- The Assistant has a computer: a Linux machine in the cloud, one per account, with a folder for each note. It writes files, installs tools, runs tests and reads what they print, and its answer shows each command and what it printed (`src/lib/ai/agent-machine.ts`, `src/lib/server/machine.ts`). The Android app adds a second one inside the phone, for the folders you connect there.
- **Terminal**, under a note's cells, opens the same machine to type in yourself: any command, installs of any kind (a tool that isn't there installs itself the first time), Python and Node prompts, whole-screen programs, colours, Tab and history, in as many tabs as you open. A program that signs in through the browser (Codex, Wrangler) gets its page opened and a place to paste the address the browser ends on (`src/components/notes/terminal-dock.tsx`, `src/lib/ai/terminal.ts`).
- That machine grows to 16 CPUs and 64 GB, with no daily limit on CPU work, and keeps what is installed on it. `gpu A100 2h python train.py` runs a command on one with a GPU, counted against the day's GPU runs; `on test1 npm test` runs it on a separate clean machine. The Assistant can use both, a GPU only with the user's yes (`src/lib/server/machine.ts`, `src/lib/server/machine-gpu.ts`, `src/lib/server/pv_machine.py`).
- A cell runs Python. As in Jupyter, a marked line is for the shell: `%pip install …`, `!git clone …`, or a whole `%%bash` cell. It runs on the server, and what it installs is the note's, in its terminal and its other cells. A command without the mark isn't run; the cell offers to run it in the Terminal (`src/lib/run/shell-lines.ts`, `public/workers/pv_capture.py`).
- GitHub: tap **GitHub** in the Assistant's ⋮ menu, sign in on GitHub and choose which repositories Pervestiga may open, then pick one to work on or save what was made. git on the machine never holds your key: it goes through `/api/git`, which adds the key and lets the Assistant's pushes through only to repositories you said yes to (`src/lib/server/github.ts`).
- What you type in the terminal is not guarded: `git push` goes wherever your GitHub account may, and `gh auth login` there uses that sign-in instead. Each note keeps its own terminal sign-ins. Codex starts with internet access and is told that a note's folder begins without a repository; your own `~/.codex/config.toml` comes first (`src/lib/server/pv_shell.sh`).
- It finds papers in OpenAlex, arXiv and Europe PMC, and cites them with links.
- The Referee, a second AI, looks up the standard for serious work and reviews the result against it before the Assistant can finish.
- It works from the note's context graph: a short card for the note and each cell (what it's for, how it last ran, what it printed and showed), built from the saved note. A vision model looks at the figures, charts and animations a run made and its description is kept with that run.
- Notes connect: the Assistant finds your other notes by words or by meaning (pgvector), reads their graphs, and asks their own agents, which answer read-only and can pass a question on once. It proposes changes to other notes; they're applied only when you tap Apply.
- Projects, sub-notes, `[[links]]` between notes, and New attempt to start again from an earlier note. The Research Map shows how they connect.
- Share a note with people by username, or with a link anyone can open. Invitations wait on the person's home; the Android app also alerts them on the phone.
- Delete shows Undo for a few seconds, and deleted notes wait in Recently deleted for 30 days. Deleting one for good removes its saved figures and tables too. Notes can be pinned, and the list is grouped by date.
- Notes, Figures, Data, Models and Map sit in a sidebar on a computer and in a tab bar on a phone.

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

Next.js 15, React 19, TypeScript and Tailwind CSS v4 on Vercel; pushes to main deploy. Supabase holds the data (Postgres with Row Level Security on every table), sign-in and run outputs. Server runs happen in Modal sandboxes, or as Hugging Face Jobs on the user's own account, and AI requests go to Claude through the Anthropic SDK from the server (`ANTHROPIC_API_KEY`), never from the browser. The Assistant keeps one conversation per request: Claude's own turns, thinking included, go back unchanged with each step's tool results, so it keeps its reasoning and reads the earlier part from the prompt cache. Search by meaning uses the gte-small model inside a Supabase Edge Function (`supabase/functions/note-search`) and pgvector; deploy it with `supabase functions deploy note-search`. [ARCHITECTURE.md](ARCHITECTURE.md) has the folder layout and how to swap the database, sandbox or model provider.

The Android app shares this app's rules through JSON fixtures in `tests/fixtures/`, and its CI fails if the two drift apart.

## Credits

Built with AI coding assistance from Claude Code, Anthropic's coding agent. The author designed the product, directed the work, reviewed it, and tested it.

In the product, Fix and the Assistant use Claude (Anthropic). Voice uses the browser's own speech recognition.

Fonts: Newsreader, Inter and JetBrains Mono, under the SIL Open Font License. Libraries are listed in `package.json`, including Next.js, React, CodeMirror, Supabase JS, Ruff, d3-force, KaTeX, SWR and zod. Pyodide, WebR, Plotly.js, Vega and BokehJS load when needed. Each is under its own license.

## Limits

- Server runs cost money on Modal, so GPU runs are capped at 20 a day per account, and at most 3 runs go at once. A GPU run counts one for each hour it may take (`# timeout:`).
- One save to GitHub from the cloud can send about 4 MB, the most a request to Vercel can carry. The Android app's own Linux has no such limit.
- The Models lab is limited per hour: 60 refreshes, 10 download links, 20 gets (each up to 15 GB, within 5 minutes) and 20 pushes to Hugging Face. Trying a model counts as a GPU run.
- Python in the browser can only use what Pyodide supports. TensorFlow, PyTorch, JAX and similar libraries go to the server automatically.
- AI is limited per account to 100 requests a day (each Assistant step, Fix or look at a figure is one) and 1,000 credits a month (one credit is one US cent of what Claude charged). Asking other notes is capped at 12 requests per request.
- Voice doesn't work in Firefox, which has no speech recognition.
- Confirmation emails go through Gmail, so about 500 can go out a day.

## License

All rights reserved. See [LICENSE](LICENSE). The code is published for viewing only; using or copying it needs written permission.
