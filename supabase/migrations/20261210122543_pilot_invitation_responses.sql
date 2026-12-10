create or replace function private.company_portfolio(p_expected_user_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'submissionId', s.id, 'portfolioItemId', pi.id, 'caseId', c.id,
    'companyId', co.id, 'title', c.title, 'companyName', co.name, 'caseSlug', c.slug, 'brief', c.brief,
    'structured', s.structured,
    'submittedAt', s.submitted_at, 'answer', s.answer,
    'invitationId', inv.id, 'invitationStatus', inv.status,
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

create function private.send_work_invitation_kind(
  p_expected_user_id uuid, p_company_id uuid, p_portfolio_item_id uuid, p_kind text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_invitation_id uuid;
begin
  perform private.require_company_membership(p_expected_user_id, p_company_id);
  if p_kind is null or p_kind not in ('interview', 'internship') then
    raise invalid_parameter_value using message = 'Invalid invitation type';
  end if;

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
    insert into private.invitations (company_id, portfolio_item_id, kind)
    values (p_company_id, p_portfolio_item_id, p_kind)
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

create function private.respond_work_invitation(p_expected_user_id uuid, p_invitation_id uuid, p_status text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_invitation private.invitations;
begin
  if p_status is null or p_status not in ('accepted', 'declined') then
    raise invalid_parameter_value using message = 'Invalid invitation response';
  end if;
  select inv.* into v_invitation
  from private.invitations inv
  join private.portfolio_items pi on pi.id = inv.portfolio_item_id
  join public.submissions s on s.id = pi.submission_id
  join public.profiles p on p.id = s.user_id and p.role = 'student'
  where inv.id = p_invitation_id and s.user_id = p_expected_user_id and s.user_id = (select auth.uid())
  for update of inv;
  if not found then
    raise insufficient_privilege using message = 'Invitation is unavailable';
  end if;
  if v_invitation.status = 'sent' then
    update private.invitations set status = p_status where id = v_invitation.id;
    return p_status;
  end if;
  return v_invitation.status;
end;
$$;

create function private.company_invitations(p_expected_user_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', inv.id, 'portfolioItemId', inv.portfolio_item_id, 'companyId', inv.company_id,
    'caseTitle', c.title, 'companyName', co.name, 'kind', inv.kind, 'status', inv.status,
    'createdAt', inv.created_at
  ) order by inv.created_at desc, inv.id desc), '[]'::jsonb)
  from public.company_members cm
  join public.profiles p on p.id = cm.user_id and p.role = 'company'
  join private.invitations inv on inv.company_id = cm.company_id
  join public.companies co on co.id = inv.company_id
  join private.portfolio_items pi on pi.id = inv.portfolio_item_id
  join public.submissions s on s.id = pi.submission_id
  join public.cases c on c.id = s.case_id
  where cm.user_id = p_expected_user_id and cm.user_id = (select auth.uid());
$$;

create function public.send_work_invitation_kind(
  p_expected_user_id uuid, p_company_id uuid, p_portfolio_item_id uuid, p_kind text
)
returns uuid language sql set search_path = ''
as $$
  select private.send_work_invitation_kind(p_expected_user_id, p_company_id, p_portfolio_item_id, p_kind);
$$;

create or replace function private.send_work_invitation(
  p_expected_user_id uuid, p_company_id uuid, p_portfolio_item_id uuid
)
returns uuid language sql security definer set search_path = ''
as $$
  select private.send_work_invitation_kind(p_expected_user_id, p_company_id, p_portfolio_item_id, 'interview');
$$;

create function public.respond_work_invitation(p_expected_user_id uuid, p_invitation_id uuid, p_status text)
returns text language sql set search_path = ''
as $$
  select private.respond_work_invitation(p_expected_user_id, p_invitation_id, p_status);
$$;

create function public.company_invitations(p_expected_user_id uuid)
returns jsonb language sql stable set search_path = ''
as $$
  select private.company_invitations(p_expected_user_id);
$$;

revoke all on function private.send_work_invitation_kind(uuid, uuid, uuid, text),
  private.respond_work_invitation(uuid, uuid, text), private.company_invitations(uuid),
  public.send_work_invitation_kind(uuid, uuid, uuid, text),
  public.respond_work_invitation(uuid, uuid, text), public.company_invitations(uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.send_work_invitation_kind(uuid, uuid, uuid, text),
  private.respond_work_invitation(uuid, uuid, text), private.company_invitations(uuid),
  public.send_work_invitation_kind(uuid, uuid, uuid, text),
  public.respond_work_invitation(uuid, uuid, text), public.company_invitations(uuid)
  to authenticated;
