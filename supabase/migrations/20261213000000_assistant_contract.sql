-- The Assistant's contract with the user, kept by the server, not by the model (lib/ai/contract.ts):
--   assistant_proposals: each plan the Assistant proposed, its compute budget, and the user's answer.
--     An approval is bound to one row; GPU runs the Assistant starts are checked against its budget.
--   assistant_requirements: what the user asked for, quoted word for word, one row per deliverable or
--     constraint. Work isn't "done" while a hard one is open: the server checks them (the finalize gate).
-- The Assistant has no tool that writes these tables; the server writes them as the user (RLS).

create table if not exists public.assistant_proposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  note_id uuid not null references public.notes (id) on delete cascade,
  plan text not null default '' check (char_length(plan) <= 20000),
  gpu_minutes integer not null default 0 check (gpu_minutes between 0 and 1440),
  run_max_minutes integer not null default 45 check (run_max_minutes between 1 and 55),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'superseded', 'done', 'escalated')),
  sendbacks integer not null default 0 check (sendbacks between 0 and 20),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  closed_at timestamptz
);
create index if not exists assistant_proposals_note_idx on public.assistant_proposals (note_id, created_at desc);

create table if not exists public.assistant_requirements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  note_id uuid not null references public.notes (id) on delete cascade,
  proposal_id uuid references public.assistant_proposals (id) on delete set null,
  quote text not null check (char_length(quote) between 1 and 2000),
  what text not null check (char_length(what) between 1 and 500),
  kind text not null default 'deliverable' check (kind in ('deliverable', 'constraint')),
  check_kind text not null default 'other' check (check_kind in ('figure', 'report', 'answer', 'other')),
  min_count integer not null default 1 check (min_count between 1 and 50),
  hard boolean not null default true,
  status text not null default 'open' check (status in ('open', 'met', 'unmet', 'dropped')),
  evidence text check (char_length(evidence) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists assistant_requirements_note_idx on public.assistant_requirements (note_id, created_at);

alter table public.assistant_proposals enable row level security;
alter table public.assistant_requirements enable row level security;

do $$
declare t text;
begin
  foreach t in array array['assistant_proposals', 'assistant_requirements'] loop
    execute format('drop policy if exists "%1$s owner select" on public.%1$I', t);
    execute format('drop policy if exists "%1$s owner insert" on public.%1$I', t);
    execute format('drop policy if exists "%1$s owner update" on public.%1$I', t);
    execute format('drop policy if exists "%1$s owner delete" on public.%1$I', t);
    execute format('create policy "%1$s owner select" on public.%1$I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy "%1$s owner insert" on public.%1$I for insert to authenticated with check (user_id = (select auth.uid()) and exists (select 1 from public.notes n where n.id = note_id and n.user_id = (select auth.uid())))', t);
    execute format('create policy "%1$s owner update" on public.%1$I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy "%1$s owner delete" on public.%1$I for delete to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- GPU minutes the note's cells have used since a time (an approval): runs still going count up to now.
-- As the caller (RLS on server_runs and cells), so only their own runs are counted.
create or replace function public.note_gpu_minutes(p_note uuid, p_since timestamptz)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(extract(epoch from (coalesce(r.finished_at, now()) - coalesce(r.started_at, now()))) / 60.0), 0)::numeric
  from public.server_runs r
  join public.cells c on c.id = r.cell_id
  where c.note_id = p_note
    and r.meta ->> 'gpu' is not null
    and r.started_at >= p_since;
$$;
revoke all on function public.note_gpu_minutes(uuid, timestamptz) from public, anon;
grant execute on function public.note_gpu_minutes(uuid, timestamptz) to authenticated;
