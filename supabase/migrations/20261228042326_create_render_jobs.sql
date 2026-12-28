create table public.render_jobs (
  id text primary key,
  title text not null,
  hours smallint not null check (hours between 1 and 6),
  status text not null check (status in ('antre','proses','selesai','gagal')),
  progress smallint not null default 0 check (progress between 0 and 100),
  error text not null default '',
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index render_jobs_created_at_idx on public.render_jobs (created_at desc);
alter table public.render_jobs enable row level security;
revoke all on public.render_jobs from anon, authenticated;
grant select, insert, update, delete on public.render_jobs to service_role;
comment on table public.render_jobs is 'Status render Studio Instrumen. Hanya diakses server (secret key).';
