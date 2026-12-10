alter table public.profiles
  add column display_name text not null default '' check (char_length(display_name) <= 100),
  add column direction text not null default '' check (char_length(direction) <= 100),
  add column open_to_internship boolean not null default false;

grant update (display_name, direction, open_to_internship) on public.profiles to authenticated;

create policy profiles_update_own_student on public.profiles for update to authenticated
  using (id = (select auth.uid()) and role = 'student')
  with check (id = (select auth.uid()) and role = 'student');

create table private.portfolio_items (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique references public.submissions (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  created_at timestamptz not null default now(),
  shared_with_company boolean not null default false
);

alter table private.portfolio_items enable row level security;
revoke all on table private.portfolio_items from public, anon, authenticated, service_role;
create index portfolio_items_company_idx on private.portfolio_items (company_id);

create function private.revoke_shares_on_case_transfer()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  update private.portfolio_items pi
  set shared_with_company = false
  from public.submissions s
  where s.id = pi.submission_id and s.case_id = new.id and pi.shared_with_company;
  return new;
end;
$$;

revoke all on function private.revoke_shares_on_case_transfer() from public, anon, authenticated, service_role;
create trigger portfolio_case_transfer after update of company_id on public.cases
  for each row when (old.company_id is distinct from new.company_id)
  execute function private.revoke_shares_on_case_transfer();

-- Invoker wrappers expose the RPCs while the privileged queries stay outside the Data API schemas.
grant usage on schema private to authenticated;

create function private.student_portfolio(p_expected_user_id uuid, p_submission_id uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'submissionId', s.id, 'caseId', c.id, 'title', c.title,
    'companyId', c.company_id, 'companyName', co.name,
    'submittedAt', s.submitted_at, 'answer', s.answer,
    'skillCriteria', array(
      select criterion ->> 'id'
      from jsonb_array_elements(
        case when jsonb_typeof(s.review -> 'criteria') = 'array'
          then s.review -> 'criteria' else '[]'::jsonb end
      ) as criterion
      where jsonb_typeof(criterion -> 'evidence') = 'string'
        and btrim(criterion ->> 'evidence') <> ''
        and jsonb_typeof(criterion -> 'score') = 'number'
        and criterion -> 'score' > '0'::jsonb
    ),
    'portfolioItem', case when pi.id is not null then jsonb_build_object(
      'id', pi.id, 'submissionId', s.id, 'createdAt', pi.created_at,
      'sharedWithCompany', pi.shared_with_company and pi.company_id = c.company_id
    ) end
  ) order by s.submitted_at desc, s.id desc), '[]'::jsonb)
  from public.submissions s
  join public.profiles p on p.id = s.user_id and p.role = 'student'
  join public.cases c on c.id = s.case_id
  join public.companies co on co.id = c.company_id
  left join private.portfolio_items pi on pi.submission_id = s.id
  where s.user_id = (select auth.uid()) and s.user_id = p_expected_user_id
    and s.status = 'ready' and (p_submission_id is null or s.id = p_submission_id);
$$;

create function private.set_portfolio_sharing(
  p_expected_user_id uuid, p_submission_id uuid, p_company_id uuid, p_shared boolean
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_company_id uuid;
begin
  if p_shared is null then
    raise exception 'Sharing choice is required' using errcode = '22023';
  end if;

  select c.company_id into v_company_id
  from public.submissions s
  join public.profiles p on p.id = s.user_id and p.role = 'student'
  join public.cases c on c.id = s.case_id
  where s.id = p_submission_id and s.user_id = auth.uid() and s.user_id = p_expected_user_id
    and s.status = 'ready'
  for share of c for update of s;

  if not found or (p_shared and v_company_id is distinct from p_company_id) then
    raise exception 'Submission is unavailable for sharing with this company' using errcode = '42501';
  end if;

  if p_shared then
    insert into private.portfolio_items (submission_id, company_id, shared_with_company)
    values (p_submission_id, v_company_id, true)
    on conflict (submission_id) do update
    set company_id = excluded.company_id, shared_with_company = true;
  else
    update private.portfolio_items set shared_with_company = false where submission_id = p_submission_id;
  end if;
end;
$$;

create function private.company_portfolio(p_expected_user_id uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'submissionId', s.id, 'title', c.title, 'companyName', co.name,
    'submittedAt', s.submitted_at, 'answer', s.answer,
    'author', jsonb_build_object(
      'displayName', author.display_name, 'direction', author.direction,
      'openToInternship', author.open_to_internship
    )
  ) order by s.submitted_at desc, s.id desc), '[]'::jsonb)
  from public.company_members cm
  join public.profiles viewer on viewer.id = cm.user_id and viewer.role = 'company'
  join private.portfolio_items pi on pi.company_id = cm.company_id and pi.shared_with_company
  join public.submissions s on s.id = pi.submission_id and s.status = 'ready'
  join public.cases c on c.id = s.case_id and c.company_id = pi.company_id
  join public.companies co on co.id = c.company_id
  join public.profiles author on author.id = s.user_id and author.role = 'student'
  where cm.user_id = (select auth.uid()) and cm.user_id = p_expected_user_id;
$$;

create function public.student_portfolio(p_expected_user_id uuid, p_submission_id uuid default null)
returns jsonb language sql stable set search_path = ''
as $$ select private.student_portfolio(p_expected_user_id, p_submission_id); $$;

create function public.set_portfolio_sharing(
  p_expected_user_id uuid, p_submission_id uuid, p_company_id uuid, p_shared boolean
)
returns void language sql set search_path = ''
as $$ select private.set_portfolio_sharing(p_expected_user_id, p_submission_id, p_company_id, p_shared); $$;

create function public.company_portfolio(p_expected_user_id uuid)
returns jsonb language sql stable set search_path = ''
as $$ select private.company_portfolio(p_expected_user_id); $$;

revoke all on function private.student_portfolio(uuid, uuid), public.student_portfolio(uuid, uuid),
  private.set_portfolio_sharing(uuid, uuid, uuid, boolean), public.set_portfolio_sharing(uuid, uuid, uuid, boolean),
  private.company_portfolio(uuid), public.company_portfolio(uuid)
  from public, anon, authenticated, service_role;

grant execute on function private.student_portfolio(uuid, uuid), public.student_portfolio(uuid, uuid),
  private.set_portfolio_sharing(uuid, uuid, uuid, boolean), public.set_portfolio_sharing(uuid, uuid, uuid, boolean),
  private.company_portfolio(uuid), public.company_portfolio(uuid)
  to authenticated;
