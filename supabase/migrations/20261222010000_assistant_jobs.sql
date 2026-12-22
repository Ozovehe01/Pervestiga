-- The Assistant keeps going after the page is left. While it works on a note, where it stands (its
-- last step, the conversation, what Undo needs) is kept here after every step; when the page goes,
-- the server claims the row and carries on from there, and the page that comes back watches it or
-- claims it back. One row a note, gone once the request has ended (its turn is in assistant_turns).
-- `holder` names whoever is doing the work: a claim changes it in the same update that checks it,
-- so two never work on one request. Nothing here signs anyone in: the user's token is never stored.
create table if not exists public.assistant_jobs (
  note_id    uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  holder     uuid not null,
  driver     text not null default 'page' check (driver in ('page', 'server')),
  status     text not null default 'working' check (status in ('working', 'stopping', 'paused')),
  state      jsonb not null check (octet_length(state::text) <= 4194304),
  shown      jsonb check (shown is null or octet_length(shown::text) <= 1048576),
  lease      timestamptz,                -- the server says it is still at it until then
  updated_at timestamptz not null default now(),
  foreign key (note_id, user_id) references public.notes(id, user_id) on delete cascade
);
create index if not exists assistant_jobs_user_idx on public.assistant_jobs (user_id, driver);

alter table public.assistant_jobs enable row level security;
drop policy if exists "assistant_jobs owner select" on public.assistant_jobs;
drop policy if exists "assistant_jobs owner insert" on public.assistant_jobs;
drop policy if exists "assistant_jobs owner update" on public.assistant_jobs;
drop policy if exists "assistant_jobs owner delete" on public.assistant_jobs;
create policy "assistant_jobs owner select" on public.assistant_jobs for select to authenticated using (user_id = (select auth.uid()));
create policy "assistant_jobs owner insert" on public.assistant_jobs for insert to authenticated with check (user_id = (select auth.uid()));
create policy "assistant_jobs owner update" on public.assistant_jobs for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "assistant_jobs owner delete" on public.assistant_jobs for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.assistant_jobs from anon, public;
grant select, insert, update, delete on public.assistant_jobs to authenticated;
