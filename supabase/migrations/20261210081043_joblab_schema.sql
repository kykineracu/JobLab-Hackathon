create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'student' check (role in ('student', 'company'))
);

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null
);

create table public.company_members (
  user_id uuid not null references public.profiles (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  primary key (user_id, company_id)
);

create table public.cases (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  slug text not null unique,
  title text not null,
  role text not null,
  duration_minutes integer not null check (duration_minutes > 0),
  brief text not null,
  materials jsonb not null default '[]' check (jsonb_typeof(materials) = 'array'),
  answer_instructions text not null,
  published_at timestamptz
);

create table private.case_rubrics (
  case_id uuid primary key references public.cases (id) on delete cascade,
  criteria jsonb not null check (jsonb_typeof(criteria) = 'array'),
  expert_examples jsonb not null default '[]' check (jsonb_typeof(expert_examples) = 'array')
);

create table public.drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  case_id uuid not null references public.cases (id),
  answer text not null,
  updated_at timestamptz not null default now(),
  unique (user_id, case_id)
);

create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  case_id uuid not null references public.cases (id),
  answer text not null,
  submitted_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'processing', 'ready', 'failed')),
  review jsonb,
  check (
    (status = 'ready' and review is not null and jsonb_typeof(review) = 'object')
    or (status <> 'ready' and review is null)
  )
);

create index company_members_company_id_idx on public.company_members (company_id);
create index cases_company_id_idx on public.cases (company_id);
create index drafts_case_id_idx on public.drafts (case_id);
create index submissions_case_id_idx on public.submissions (case_id);
create index submissions_owner_case_date_idx on public.submissions (user_id, case_id, submitted_at desc, id desc);

alter table public.profiles enable row level security;
alter table public.companies enable row level security;
alter table public.company_members enable row level security;
alter table public.cases enable row level security;
alter table private.case_rubrics enable row level security;
alter table public.drafts enable row level security;
alter table public.submissions enable row level security;

revoke all on table public.profiles, public.companies, public.company_members,
  public.cases, private.case_rubrics, public.drafts, public.submissions
  from public, anon, authenticated, service_role;

grant select on public.cases, public.companies to anon, authenticated;
grant select on public.profiles, public.company_members, public.drafts, public.submissions to authenticated;
grant insert (case_id, answer), update (answer) on public.drafts to authenticated;

grant usage on schema private to service_role;
grant select, insert, update, delete on public.profiles, public.companies, public.company_members,
  public.cases, private.case_rubrics, public.drafts, public.submissions to service_role;

create policy profiles_read_own on public.profiles for select to authenticated
  using (id = (select auth.uid()));

create policy company_members_read_own on public.company_members for select to authenticated
  using (user_id = (select auth.uid()));

create policy cases_read_published on public.cases for select to anon, authenticated
  using (published_at <= now());

create policy companies_read_catalog on public.companies for select to anon
  using (exists (select 1 from public.cases where cases.company_id = companies.id));

create policy companies_read_catalog_or_membership on public.companies for select to authenticated
  using (
    exists (select 1 from public.cases where cases.company_id = companies.id)
    or exists (
      select 1 from public.company_members
      where company_id = companies.id and user_id = (select auth.uid())
    )
  );

create policy drafts_read_own on public.drafts for select to authenticated
  using (user_id = (select auth.uid()));

create policy drafts_insert_own on public.drafts for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'student')
    and exists (select 1 from public.cases where id = drafts.case_id)
  );

create policy drafts_update_own on public.drafts for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'student')
    and exists (select 1 from public.cases where id = drafts.case_id)
  );

create policy submissions_read_own on public.submissions for select to authenticated
  using (user_id = (select auth.uid()));

create function private.create_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

revoke all on function private.create_profile() from public, anon, authenticated, service_role;

create trigger joblab_create_profile after insert on auth.users
  for each row execute function private.create_profile();

insert into public.profiles (id)
select id from auth.users
on conflict (id) do nothing;

create function private.timestamp_draft()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.timestamp_draft() from public, anon, authenticated, service_role;

create trigger joblab_timestamp_draft before update of answer on public.drafts
  for each row execute function private.timestamp_draft();

create function public.save_draft(p_case_id uuid, p_answer text, p_expected_user_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null or auth.uid() is distinct from p_expected_user_id then
    raise insufficient_privilege using message = 'The draft editor session has changed';
  end if;

  insert into public.drafts (case_id, answer)
  values (p_case_id, p_answer)
  on conflict (user_id, case_id) do update set answer = excluded.answer;
end;
$$;

revoke all on function public.save_draft(uuid, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_draft(uuid, text, uuid) to authenticated;
