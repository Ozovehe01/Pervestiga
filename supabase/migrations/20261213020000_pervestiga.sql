-- The share header the storage policy reads is x-pv-share, and the scheduled jobs carry the app's
-- name. Idempotent: the policy is recreated, and each job is (re)scheduled by what it runs.

drop policy if exists "run outputs: shared note reads" on storage.objects;
create policy "run outputs: shared note reads" on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'run-outputs'
    and (nullif(current_setting('request.headers', true), '')::json ->> 'x-pv-share') is not null
    and public.share_file_ok(name)
  );

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid) from cron.job
      where command in ('select public.assistant_condense()', 'select private.empty_recently_deleted()');
    perform cron.schedule('pervestiga-assistant-condense', '17 * * * *', 'select public.assistant_condense()');
    perform cron.schedule('pervestiga-empty-recently-deleted', '23 2 * * *', 'select private.empty_recently_deleted()');
  end if;
end $$;
