-- Vistula Task Manager Extended — independent demonstration tables.
-- Run in Supabase SQL Editor. No previous assignment tables are modified.
begin;

create table if not exists public.tm_ext_categories (
  id uuid primary key default gen_random_uuid(),
  name varchar(80) not null unique,
  created_at timestamptz not null default now(),
  constraint tm_ext_categories_name_check check (char_length(btrim(name)) between 1 and 80)
);

create table if not exists public.tm_ext_tasks (
  id uuid primary key default gen_random_uuid(),
  title varchar(200) not null,
  description varchar(2000) not null default '',
  is_completed boolean not null default false,
  category_id uuid not null references public.tm_ext_categories(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint tm_ext_tasks_title_check check (char_length(btrim(title)) between 1 and 200)
);

create index if not exists tm_ext_tasks_category_idx on public.tm_ext_tasks(category_id);
create index if not exists tm_ext_tasks_completed_idx on public.tm_ext_tasks(is_completed);

alter table public.tm_ext_categories enable row level security;
alter table public.tm_ext_tasks enable row level security;

-- This assignment is a shared anonymous DEMO, not a private task service.
-- Every visitor can read/create categories and read/create/edit/delete demo tasks.
-- Public keys are intended for the browser; RLS and grants define these rights.
revoke all on public.tm_ext_categories from anon, authenticated;
revoke all on public.tm_ext_tasks from anon, authenticated;
grant usage on schema public to anon;
grant select, insert on public.tm_ext_categories to anon;
grant select, insert, update, delete on public.tm_ext_tasks to anon;

drop policy if exists tm_ext_categories_read on public.tm_ext_categories;
create policy tm_ext_categories_read on public.tm_ext_categories for select to anon using (true);
drop policy if exists tm_ext_categories_create on public.tm_ext_categories;
create policy tm_ext_categories_create on public.tm_ext_categories for insert to anon with check (true);

drop policy if exists tm_ext_tasks_read on public.tm_ext_tasks;
create policy tm_ext_tasks_read on public.tm_ext_tasks for select to anon using (true);
drop policy if exists tm_ext_tasks_create on public.tm_ext_tasks;
create policy tm_ext_tasks_create on public.tm_ext_tasks for insert to anon with check (true);
drop policy if exists tm_ext_tasks_update on public.tm_ext_tasks;
create policy tm_ext_tasks_update on public.tm_ext_tasks for update to anon using (true) with check (true);
drop policy if exists tm_ext_tasks_delete on public.tm_ext_tasks;
create policy tm_ext_tasks_delete on public.tm_ext_tasks for delete to anon using (true);

insert into public.tm_ext_categories (name) values ('University'), ('Work'), ('Personal')
on conflict (name) do nothing;

notify pgrst, 'reload schema';
commit;
