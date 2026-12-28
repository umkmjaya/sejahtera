create table public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.app_admins enable row level security;
revoke all on public.app_admins from anon, authenticated;
grant select on public.app_admins to authenticated;
create policy "lihat status admin sendiri" on public.app_admins
  for select to authenticated using (user_id = (select auth.uid()));
grant select on public.render_jobs to authenticated;
create policy "admin membaca render" on public.render_jobs
  for select to authenticated
  using (exists (select 1 from public.app_admins a where a.user_id = (select auth.uid())));
