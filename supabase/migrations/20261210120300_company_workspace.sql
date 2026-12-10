create table private.case_proposals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  role text not null check (char_length(role) between 1 and 100),
  brief text not null check (char_length(brief) between 1 and 6000),
  materials text not null check (char_length(materials) <= 12000),
  status text not null default 'pending_review' check (status in ('pending_review', 'published')),
  created_at timestamptz not null default now()
);

create table private.invitations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  portfolio_item_id uuid not null references private.portfolio_items (id) on delete cascade,
  kind text not null default 'interview' check (kind in ('interview', 'internship')),
  status text not null default 'sent' check (status in ('sent', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  unique (portfolio_item_id, company_id)
);

alter table private.case_proposals enable row level security;
alter table private.invitations enable row level security;
revoke all on table private.case_proposals, private.invitations from public, anon, authenticated, service_role;
create index case_proposals_company_idx on private.case_proposals (company_id, created_at desc, id);
create index invitations_company_idx on private.invitations (company_id);

create function private.require_company_membership(p_expected_user_id uuid, p_company_id uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  perform 1
  from public.company_members cm
  join public.profiles viewer on viewer.id = cm.user_id and viewer.role = 'company'
  where cm.user_id = (select auth.uid()) and cm.user_id = p_expected_user_id
    and cm.company_id = p_company_id
  for share of cm, viewer;

  if not found then
    raise exception 'Company membership is required' using errcode = '42501';
  end if;
end;
$$;

create function private.company_workspace(p_expected_user_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', co.id, 'name', co.name,
    'cases', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'title', c.title, 'role', c.role
      ) order by c.title, c.id), '[]'::jsonb)
      from public.cases c where c.company_id = co.id and c.published_at <= now()
    ),
    'proposals', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', cp.id, 'title', cp.title, 'status', cp.status
      ) order by cp.created_at desc, cp.id), '[]'::jsonb)
      from private.case_proposals cp where cp.company_id = co.id
    )
  ) order by co.name, co.id), '[]'::jsonb)
  from public.company_members cm
  join public.profiles viewer on viewer.id = cm.user_id and viewer.role = 'company'
  join public.companies co on co.id = cm.company_id
  where cm.user_id = (select auth.uid()) and cm.user_id = p_expected_user_id;
$$;

create function private.propose_case(
  p_expected_user_id uuid, p_company_id uuid, p_title text, p_role text, p_brief text, p_materials text
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_proposal private.case_proposals;
begin
  perform private.require_company_membership(p_expected_user_id, p_company_id);

  insert into private.case_proposals (company_id, title, role, brief, materials)
  values (p_company_id, btrim(p_title, E' \t\n\r'), btrim(p_role, E' \t\n\r'),
    btrim(p_brief, E' \t\n\r'), btrim(p_materials, E' \t\n\r'))
  returning * into v_proposal;

  return jsonb_build_object('id', v_proposal.id, 'title', v_proposal.title, 'status', v_proposal.status);
end;
$$;

create or replace function private.company_portfolio(p_expected_user_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'submissionId', s.id, 'portfolioItemId', pi.id, 'caseId', c.id,
    'companyId', co.id, 'title', c.title, 'companyName', co.name,
    'submittedAt', s.submitted_at, 'answer', s.answer,
    'invitationId', inv.id,
    'author', jsonb_build_object(
      'displayName', author.display_name, 'direction', author.direction,
      'openToInternship', author.open_to_internship
    )
  ) order by s.submitted_at desc, s.id desc), '[]'::jsonb)
  from public.company_members cm
  join public.profiles viewer on viewer.id = cm.user_id and viewer.role = 'company'
  join private.portfolio_items pi on pi.company_id = cm.company_id and pi.shared_with_company
  join public.submissions s on s.id = pi.submission_id and s.status = 'ready'
  join public.cases c on c.id = s.case_id and c.company_id = pi.company_id and c.published_at <= now()
  join public.companies co on co.id = c.company_id
  join public.profiles author on author.id = s.user_id and author.role = 'student'
  left join private.invitations inv on inv.portfolio_item_id = pi.id and inv.company_id = co.id
  where cm.user_id = (select auth.uid()) and cm.user_id = p_expected_user_id;
$$;

create function private.send_work_invitation(
  p_expected_user_id uuid, p_company_id uuid, p_portfolio_item_id uuid
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_invitation_id uuid;
begin
  perform private.require_company_membership(p_expected_user_id, p_company_id);

  select id into v_invitation_id from private.invitations
  where portfolio_item_id = p_portfolio_item_id and company_id = p_company_id;
  if found then
    return v_invitation_id;
  end if;

  -- Keep publication, sharing and the author's opt-in stable through insertion.
  perform 1
  from public.cases c
  join public.submissions s on s.case_id = c.id and s.status = 'ready'
  join private.portfolio_items pi on pi.submission_id = s.id
    and pi.company_id = c.company_id and pi.shared_with_company
  join public.profiles author on author.id = s.user_id
    and author.role = 'student' and author.open_to_internship
  where c.company_id = p_company_id and c.published_at <= now() and pi.id = p_portfolio_item_id
  for share of c, s, pi, author;

  if found then
    insert into private.invitations (company_id, portfolio_item_id)
    values (p_company_id, p_portfolio_item_id)
    on conflict (portfolio_item_id, company_id) do nothing
    returning id into v_invitation_id;
    if found then
      return v_invitation_id;
    end if;
  end if;

  -- A concurrent request may already have sent it, even if eligibility changed meanwhile.
  select id into v_invitation_id from private.invitations
  where portfolio_item_id = p_portfolio_item_id and company_id = p_company_id;
  if found then
    return v_invitation_id;
  end if;
  raise exception 'Work is unavailable for invitation' using errcode = '42501';
end;
$$;

create function private.student_invitations(p_expected_user_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', inv.id, 'portfolioItemId', pi.id, 'companyName', co.name, 'caseTitle', c.title,
    'kind', inv.kind, 'status', inv.status, 'createdAt', inv.created_at
  ) order by inv.created_at desc, inv.id desc), '[]'::jsonb)
  from public.submissions s
  join public.profiles author on author.id = s.user_id and author.role = 'student'
  join public.cases c on c.id = s.case_id
  join private.portfolio_items pi on pi.submission_id = s.id
  join private.invitations inv on inv.portfolio_item_id = pi.id
  join public.companies co on co.id = inv.company_id
  where s.user_id = (select auth.uid()) and s.user_id = p_expected_user_id;
$$;

create function public.company_workspace(p_expected_user_id uuid)
returns jsonb language sql stable set search_path = ''
as $$ select private.company_workspace(p_expected_user_id); $$;

create function public.propose_case(
  p_expected_user_id uuid, p_company_id uuid, p_title text, p_role text, p_brief text, p_materials text
)
returns jsonb language sql set search_path = ''
as $$ select private.propose_case(p_expected_user_id, p_company_id, p_title, p_role, p_brief, p_materials); $$;

create function public.send_work_invitation(p_expected_user_id uuid, p_company_id uuid, p_portfolio_item_id uuid)
returns uuid language sql set search_path = ''
as $$ select private.send_work_invitation(p_expected_user_id, p_company_id, p_portfolio_item_id); $$;

create function public.student_invitations(p_expected_user_id uuid)
returns jsonb language sql stable set search_path = ''
as $$ select private.student_invitations(p_expected_user_id); $$;

revoke all on function private.require_company_membership(uuid, uuid) from public, anon, authenticated, service_role;

revoke all on function
  private.company_workspace(uuid), public.company_workspace(uuid),
  private.propose_case(uuid, uuid, text, text, text, text), public.propose_case(uuid, uuid, text, text, text, text),
  private.send_work_invitation(uuid, uuid, uuid), public.send_work_invitation(uuid, uuid, uuid),
  private.student_invitations(uuid), public.student_invitations(uuid)
  from public, anon, authenticated, service_role;

grant execute on function
  private.company_workspace(uuid), public.company_workspace(uuid),
  private.propose_case(uuid, uuid, text, text, text, text), public.propose_case(uuid, uuid, text, text, text, text),
  private.send_work_invitation(uuid, uuid, uuid), public.send_work_invitation(uuid, uuid, uuid),
  private.student_invitations(uuid), public.student_invitations(uuid)
  to authenticated;
