-- The exact code of every run, so a result can always be traced to what made it, and put back.
-- One row per different code a cell ran (code_hash is lib/run/last-run.ts codeHash, the same hash
-- its last run and experiment_runs carry), however many times it ran. Written when a run starts,
-- only through keep_run_code(). Each cell keeps its newest 100, at most 4 MB of them, and always the
-- code of a run still in the Runs table. It goes with its cell. Owner-only.
create table if not exists public.run_code (
  user_id     uuid not null references auth.users(id) on delete cascade,
  cell_id     uuid not null,
  code_hash   text not null check (char_length(code_hash) between 1 and 32),
  code        text not null check (char_length(code) between 1 and 1048576),
  last_ran_at timestamptz not null default now(),
  runs        integer not null default 1,
  primary key (cell_id, code_hash),
  foreign key (cell_id, user_id) references public.cells(id, user_id) on delete cascade
);
create index if not exists run_code_cell_idx on public.run_code (cell_id, last_ran_at desc);
create index if not exists run_code_user_idx on public.run_code (user_id);

alter table public.run_code enable row level security;
drop policy if exists "run_code owner select" on public.run_code;
create policy "run_code owner select" on public.run_code
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.run_code from anon, authenticated;
grant select on public.run_code to authenticated;

create or replace function public.keep_run_code(cell uuid, hash text, ran text) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Sign in first' using errcode = 'PT401';
  end if;
  insert into public.run_code as r (user_id, cell_id, code_hash, code)
  select uid, c.id, hash, ran from public.cells c where c.id = cell and c.user_id = uid
  on conflict (cell_id, code_hash) do update set last_ran_at = now(), runs = r.runs + 1, code = excluded.code;
  delete from public.run_code r
   using (select code_hash, row_number() over w as n, sum(octet_length(code)) over w as bytes
            from public.run_code where cell_id = cell and user_id = uid
          window w as (order by last_ran_at desc, code_hash)) o
   where r.cell_id = cell and r.user_id = uid and r.code_hash = o.code_hash
     and o.n > 1 and (o.n > 100 or o.bytes > 4194304)
     and not exists (select 1 from public.experiment_runs e where e.cell_id = cell and e.code_hash = r.code_hash);
end $$;
revoke all on function public.keep_run_code(uuid, text, text) from public, anon;
grant execute on function public.keep_run_code(uuid, text, text) to authenticated;
