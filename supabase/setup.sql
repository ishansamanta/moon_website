-- M.O.O.N project database, public read access, and admin-only writes.
-- Run this entire file once in Supabase Dashboard -> SQL Editor.

create table if not exists public.projects (
  id text primary key,
  title text not null,
  category text not null default '',
  date text not null default '',
  tags text[] not null default '{}',
  summary text not null default '',
  description text not null default '',
  images jsonb not null default '[]'::jsonb,
  links jsonb not null default '[]'::jsonb,
  downloads jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Upgrade existing installations without affecting current project data.
alter table public.projects add column if not exists downloads jsonb not null default '[]'::jsonb;

alter table public.projects enable row level security;
alter table public.projects replica identity full;

grant select on public.projects to anon, authenticated;
grant insert, update, delete on public.projects to authenticated;

drop policy if exists "Anyone can read M.O.O.N projects" on public.projects;
create policy "Anyone can read M.O.O.N projects"
on public.projects
for select
to anon, authenticated
using (true);

drop policy if exists "AAL2 admins can insert M.O.O.N projects" on public.projects;
create policy "AAL2 admins can insert M.O.O.N projects"
on public.projects
for insert
to authenticated
with check (
  ((select auth.jwt()) ->> 'aal') = 'aal2'
  and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);

drop policy if exists "AAL2 admins can update M.O.O.N projects" on public.projects;
create policy "AAL2 admins can update M.O.O.N projects"
on public.projects
for update
to authenticated
using (
  ((select auth.jwt()) ->> 'aal') = 'aal2'
  and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
)
with check (
  ((select auth.jwt()) ->> 'aal') = 'aal2'
  and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);

drop policy if exists "AAL2 admins can delete M.O.O.N projects" on public.projects;
create policy "AAL2 admins can delete M.O.O.N projects"
on public.projects
for delete
to authenticated
using (
  ((select auth.jwt()) ->> 'aal') = 'aal2'
  and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);

-- Enable live database events for the public website.
-- Safe to rerun: do not add the table twice if it is already published.
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'projects'
  ) then
    alter publication supabase_realtime add table public.projects;
  end if;
end
$$;
