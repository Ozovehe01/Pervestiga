-- Self-serve account deletion (2026-12-13).
-- account_files(): every stored file in the caller's own folders (datasets, run outputs), so the
--   server can remove them through Storage (Storage files can't be deleted from SQL).
-- delete_account(): removes the caller's sign-in. Every table keyed to the account deletes its rows
--   with it (on delete cascade); the usage logs with no such link are cleared here.
-- Only ever the caller's own account (auth.uid()); the demo account is refused.

create or replace function public.account_files() returns table (bucket text, path text)
  language sql stable security definer set search_path = '' as $$
  select o.bucket_id::text, o.name::text
    from storage.objects o
   where auth.uid() is not null
     and o.bucket_id in ('datasets', 'run-outputs')
     and (storage.foldername(o.name))[1] = auth.uid()::text;
$$;
revoke all on function public.account_files() from public, anon;
grant execute on function public.account_files() to authenticated;

create or replace function public.delete_account() returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Sign in first' using errcode = 'PT401';
  end if;
  if exists (select 1 from public.profiles p where p.user_id = uid and p.username = 'pervestiga_demo') then
    raise exception 'The demo account can''t be deleted' using errcode = '42501';
  end if;
  delete from private.fix_calls where user_id = uid;
  delete from private.lab_calls where user_id = uid;
  delete from private.run_calls where user_id = uid;
  delete from private.ai_inflight where user_id = uid;
  delete from auth.users where id = uid;
end $$;
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
