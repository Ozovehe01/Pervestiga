# Architecture

This repository is Pervestiga's website and the server its app uses: a Next.js app (App Router) with a database and auth (Supabase), a sandbox for runs (Modal) and AI (Claude, through the Anthropic SDK). The notebook itself is the app ([Android](https://github.com/Ozovehe01/pervestiga-android)); the browser version's last commit is `867dd56`.

## Layers

```
src/app/          routes: the pages, and the API the app calls. Thin: read input, call lib, render or answer.
src/components/   React UI of the pages. Talks to lib only, never to a provider.
src/lib/          everything else, by domain (below). Pure logic where possible, so it's testable.
src/config/       constants: name, limits, the app's download address.
public/workers/   the capture module every Python runner shares, and the import names it needs.
supabase/         the database: migrations (schema, RLS, functions) applied in order.
scripts/          build and fixture scripts (scripts/README.md).
tests/            vitest (TypeScript), unittest (Python), PGlite (SQL).
```

| `src/lib/…` | What it holds |
|---|---|
| `notes/` | The domain model: schemas (zod), outcome, links, cell notes, the graph the Assistant reads |
| `data/` | From the browser: everything an account has, to download. The user's other notes, for the Assistant |
| `account/` | Sign-in from the browser (`auth.ts`), usernames |
| `editor/` | The note's Markdown: parsing and formatting |
| `code/` | Code cells: languages, detection, folding, highlighting |
| `run/` | Running code: what a run is, outputs (figures, tables, charts, animations), printed text, CPU/GPU choice |
| `ai/` | Fix and the Assistant (the agent): prompts, budgets, parsing, the step loop, its checks (no faked results, done only when its cells run), the plan and Undo (pure; the call itself is `server/llm.ts`) |
| `lab/` | The Models lab: saved-model rules, the code that loads or tries one |
| `share/` | Read-only share links (`/s/<token>`) |
| `files/` | Downloads: save, zip, note export, PDF |
| `ui/` | Hooks and helpers for components: formatting, plain-language errors, brand |
| `web/` | Web plumbing: env, safe redirects, CSP reports |
| `server/` | Server-only: sessions, the signed-in account, run admission, sandbox and model access |

`components/` mirrors it: `ui/` (primitives), `app/` (the tour, the reading pages, errors), `notes/`, `code/`, `outputs/` and `share/` (a shared note), `account/`.

## Providers and how to move off one

Each provider sits behind a few modules; `tests/boundaries.test.ts` fails if anything else reaches it.

| Provider | Only these files touch it | To replace it |
|---|---|---|
| Database + auth (Supabase) | `lib/data/*`, `lib/account/auth.ts`, `lib/server/account.ts`, `lib/server/session.ts`, `lib/server/shared-note.ts`, `middleware.ts` | Rewrite those modules against the new provider and port `supabase/migrations` (plain Postgres: tables, row-level security, SQL functions) |
| AI (Claude via `@anthropic-ai/sdk`, `ANTHROPIC_API_KEY`) | `lib/server/llm.ts` only: `askModel` (text and tool calls, the agent's live conversation), `askVision` (the seer), the allowance (`ai_check`, `ai_spent` with each answer's cost in credits) | Another provider: the same two functions, turning the chat and tool shapes into its own |
| The user's Hugging Face (OAuth with a Client ID Metadata Document, PKCE) | `lib/server/huggingface.ts` (talks to Hugging Face), `lib/server/hf-grant.ts` (stored grant, renewal, HF_TOKEN for runs), `/.well-known/oauth-cimd`, `/api/hf/*` | Another data host with OAuth: the same authorize URL, code exchange and refresh |
| Runs on the user's own account (Hugging Face Jobs) | `lib/server/hf-jobs.ts` (asks for, follows and stops a job; reached only through `sandbox.ts`), `own-account.ts` (prices, the most a run costs, what it needs), `pv_own.py` (installs the packages, then `pv_job.py`) | Another host that runs a container: the same four calls, chosen in `sandbox.ts` by the run id's prefix |
| Search by meaning (gte-small in a Supabase Edge Function, pgvector) | `supabase/functions/note-search` (embeds and matches), `supabase/migrations/20261120030000_note_embeddings.sql`, called only by `lib/data/other-notes.ts` and the app | Any embedding model: a function that answers `{ query \| note }` with `[{ id, similarity }]`; re-embed every note (one model per index) |
| Server runs (Modal) | `lib/server/modal.ts`, behind `lib/server/sandbox.ts` | A new `modal.ts` with the same five functions: run and wait, start in background, live status, is running, stop |
| What the Assistant says while it works | `lib/server/llm.ts` asks for its notes between calls (`notes`), `lib/ai/agent-answer.ts` puts them in order with what it did (`toldInOrder`, `didLine`) | Any model: notes as text or as note blocks both become `message` |
| Writing to the Assistant while it works | `lib/ai/steer.ts` (its words and what can be cut short), read by `runAgent` between calls; the app and `lib/server/agent-away.ts` each hold what is waiting | Any queue with `waiting` and `take` |
| The Assistant's cloud computer (Modal) | `lib/server/machine.ts` finds or starts one per account, `pv_machine.py` runs inside it (shell, files, undo), `lib/ai/agent-machine.ts` (the Assistant's tools and rules), `/api/machine` | Another host that keeps a container and its files: start it in `modal.ts`; the program inside stays the same |
| The user's GitHub | `lib/server/github.ts` (stored grant, the repositories they said yes to), `/api/git` (adds the key to git's requests outside the computer, and lets a push through only to those), `lib/ai/github.ts` (the commands that save and open), `/api/github/*` | Another git host over HTTPS: the same gate with its address and sign-in |
| Hosting (Vercel) | `next.config.ts` (output tracing), `scripts/modal-image.mjs --on-vercel` (postbuild) | Any Node host that runs `next build && next start` |

## Rules that keep it readable

- Server-only code lives in `lib/server/` and imports nothing from components.
- Limits and plan rules are enforced on the server and in the database (RLS, SQL functions); the UI only shows them.
- Text shown to users comes from `lib/ui/user-message.ts` (errors) or the component itself; provider messages never reach the screen.
- Files the Android app copies or loads keep their paths, even those nothing here uses: `public/workers/pv_capture.py`, `tests/fixtures/`, and the modules named in its `scripts/web-fixtures.mjs` and `scripts/web-engines.mjs`. The tests' example note (`sample-note.ts`, `sample-run.json` and `sample-outputs/<cell>/`, in that folder) has two cells, each cell's outputs in its own folder.
