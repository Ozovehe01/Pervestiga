-- GitHub (Settings → Connections, lib/server/github.ts): the user's connection, sealed by the server
-- before it gets here ("enc:v1:…"), who it is, and the repositories they said Pervestiga may save to.
create table if not exists private.github_accounts (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  grant_key  text not null check (grant_key like 'enc:v1:%' and length(grant_key) <= 16000),
  login      text not null check (length(login) between 1 and 100),
  -- "owner/name", in small letters: git may push only to these.
  repos      text[] not null default '{}' check (cardinality(repos) <= 200),
  updated_at timestamptz not null default now()
);
alter table private.github_accounts enable row level security;

-- Saves the caller's sealed connection; an empty key forgets it. Another account's repositories go with it.
create or replace function public.github_save(key text, login text) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Sign in first' using errcode = 'PT401';
  end if;
  if coalesce(github_save.key, '') = '' then
    delete from private.github_accounts where user_id = uid;
    return;
  end if;
  insert into private.github_accounts as g (user_id, grant_key, login) values (uid, github_save.key, github_save.login)
    on conflict (user_id) do update set grant_key = excluded.grant_key, login = excluded.login, updated_at = now(),
      repos = case when lower(g.login) = lower(excluded.login) then g.repos else '{}' end;
end $$;

-- A repository the user lets Pervestiga save to, or no longer does.
create or replace function public.github_allow(repo text, allowed boolean) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  name text := lower(github_allow.repo);
begin
  if uid is null then
    raise exception 'Sign in first' using errcode = 'PT401';
  end if;
  if name !~ '^[a-z0-9_.-]{1,100}/[a-z0-9_.-]{1,100}$' then
    raise exception 'Not a repository' using errcode = '22023';
  end if;
  update private.github_accounts g
    set repos = array_remove(g.repos, name) || case when github_allow.allowed then array[name] else '{}'::text[] end
    where g.user_id = uid;
end $$;

-- The caller's own, for the app's server to open and use.
create or replace function public.github_saved() returns json
  language sql stable security definer set search_path = '' as $$
  select coalesce((select json_build_object('key', g.grant_key, 'login', g.login, 'repos', g.repos)
    from private.github_accounts g where g.user_id = auth.uid()), '{}'::json)
$$;

revoke all on function public.github_save(text, text) from public, anon;
revoke all on function public.github_allow(text, boolean) from public, anon;
revoke all on function public.github_saved() from public, anon;
grant execute on function public.github_save(text, text) to authenticated;
grant execute on function public.github_allow(text, boolean) to authenticated;
grant execute on function public.github_saved() to authenticated;
