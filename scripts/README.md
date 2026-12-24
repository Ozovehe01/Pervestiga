# Scripts

- `migrate.mjs` — apply `supabase/migrations/*.sql` through the Supabase Management API (`npm run db:migrate`).
- `rls_check.py` — proves a second account can't read or modify the first account's rows, or change the unused `plan` column.
- `output-fixtures.py` — runs sample programs through `public/workers/pv_capture.py` and writes `tests/fixtures/outputs/` (the outputs contract the web tests and the Android chart renderer read). `pip install -r scripts/output-fixtures.txt` first; CI checks the committed fixtures are current.
- `write-fixtures.mjs` — writes `tests/fixtures/markdown_format.json` and `live_markdown.json` (the note editor rules the Android app copies) from the hand-written cases in `tests/fixtures/*.ts`: `node --experimental-strip-types scripts/write-fixtures.mjs`. `tests/fixtures-json.test.ts` fails if they drift.
- `make-mark.py` — draws the mark and the name (the paths in `src/lib/ui/brand.ts`), and `make-icons.mjs` the icons from them (`npm run icons`).
- `relief/train.py` — trains the network whose edge is the front page's picture and writes its run to `public/relief.bin`; `relief/still.mjs` makes the still picture and the one a link shows from it (`npm run relief`).
