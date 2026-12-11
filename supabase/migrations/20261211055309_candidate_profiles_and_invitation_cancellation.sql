alter table private.invitations
  drop constraint invitations_status_check,
  add constraint invitations_status_check check (status in ('sent','accepted','declined','cancelled'));
alter table private.invitations drop constraint invitations_portfolio_item_id_company_id_key;
drop index private.one_pool_invitation;
create unique index one_pool_invitation on private.invitations (company_id,student_id)
  where portfolio_item_id is null and status <> 'cancelled';
create unique index one_work_invitation on private.invitations (company_id,portfolio_item_id)
  where portfolio_item_id is not null and status <> 'cancelled';
-- Keep historical invitations available through the work foreign key, including cancelled ones.
create index invitations_portfolio_item_idx on private.invitations (portfolio_item_id)
  where portfolio_item_id is not null;

create function private.cancel_company_invitation(p_expected_user_id uuid, p_company_id uuid, p_invitation_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  current_status text;
begin
  perform private.require_company_membership(p_expected_user_id,p_company_id);
  -- Serialize with the student's response. The first terminal state wins.
  select status into current_status from private.invitations
  where company_id = p_company_id and id = p_invitation_id for update;
  if not found then raise insufficient_privilege using message = 'Invitation is unavailable'; end if;
  if current_status <> 'sent' then return current_status; end if;
  update private.invitations set status = 'cancelled' where id = p_invitation_id;
  return 'cancelled';
end;
$$;

create function public.cancel_company_invitation(p_expected_user_id uuid, p_company_id uuid, p_invitation_id uuid)
returns text language sql set search_path = ''
as $$ select private.cancel_company_invitation($1,$2,$3); $$;
revoke all on function private.cancel_company_invitation(uuid,uuid,uuid), public.cancel_company_invitation(uuid,uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.cancel_company_invitation(uuid,uuid,uuid), public.cancel_company_invitation(uuid,uuid,uuid)
  to authenticated;

-- The candidate pool and its details use the same visibility rules and projection.
create function private.candidate_profiles(p_expected_user_id uuid,p_company_id uuid,p_student_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  result jsonb;
begin
  perform private.require_company_membership(p_expected_user_id,p_company_id);
  select coalesce(jsonb_agg(private.resume_card(p,r,coalesce(r.show_links_to_companies,false))
    || jsonb_build_object('id',p.id,'favorite',f.student_id is not null,
      'invitationId',i.id,'invitationStatus',i.status)
    order by p.display_name collate "C",p.id),'[]'::jsonb) into result
  from public.profiles p left join private.student_resumes r on r.student_id = p.id
  left join private.candidate_favorites f on f.student_id = p.id and f.company_id = p_company_id
  left join lateral (select id,status from private.invitations
    where company_id = p_company_id and student_id = p.id
    order by (status = 'cancelled'),created_at desc,id limit 1) i on true
  where p.role = 'student' and p.open_to_internship and (p_student_id is null or p.id = p_student_id);
  return result;
end;
$$;
revoke all on function private.candidate_profiles(uuid,uuid,uuid) from public, anon, authenticated, service_role;

create or replace function private.company_candidates(p_expected_user_id uuid,p_company_id uuid)
returns jsonb language sql security definer set search_path = ''
as $$ select private.candidate_profiles($1,$2,null); $$;

create or replace function private.invite_candidate(
  p_expected_user_id uuid, p_company_id uuid, p_student_id uuid, p_portfolio_item_id uuid, p_kind text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  recipient uuid := p_student_id;
  invitation_id uuid;
begin
  perform private.require_company_membership(p_expected_user_id,p_company_id);
  if p_kind is null or p_kind not in ('interview','internship') then
    raise invalid_parameter_value using message = 'Invalid invitation type';
  end if;
  if p_portfolio_item_id is not null then
    select id into invitation_id from private.invitations
    where company_id = p_company_id and portfolio_item_id = p_portfolio_item_id and status <> 'cancelled';
    if found then return invitation_id; end if;
    select s.user_id into recipient
    from private.portfolio_items pi join public.submissions s on s.id = pi.submission_id
    join public.cases c on c.id = s.case_id and c.company_id = pi.company_id and c.published_at <= now()
    where pi.id = p_portfolio_item_id and pi.company_id = p_company_id and pi.shared_with_company
      and private.work_can_be_shared(s.status,c.ai_review_enabled)
    for share of pi,s,c;
    if not found then raise insufficient_privilege using message = 'Work is unavailable for invitation'; end if;
  end if;

  -- Serialize invitations to the same student across the pool and work screens.
  perform 1 from public.profiles where id = recipient and role = 'student' for update;
  select id into invitation_id from private.invitations
  where company_id = p_company_id and student_id = recipient and status <> 'cancelled'
    and (p_portfolio_item_id is null or portfolio_item_id is null or portfolio_item_id = p_portfolio_item_id)
  order by created_at desc,id limit 1;
  if found then return invitation_id; end if;
  if not exists (select 1 from public.profiles where id = recipient and role = 'student' and open_to_internship) then
    raise insufficient_privilege using message = 'Candidate is unavailable for invitation';
  end if;

  insert into private.invitations (company_id,student_id,portfolio_item_id,kind)
  values (p_company_id,recipient,p_portfolio_item_id,p_kind) returning id into invitation_id;
  return invitation_id;
end;
$$;

create function private.company_work_summaries(p_expected_user_id uuid, p_company_id uuid, p_case_id uuid, p_student_id uuid)
returns jsonb language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'submissionId', (w.entry).id, 'caseId', (w.work_case).id, 'companyId', p_company_id,
    'title', (w.work_case).title, 'portfolioItemId', (w.grant_row).id, 'submittedAt', (w.entry).submitted_at,
    'hasReview', (w.entry).status = 'ready', 'reviewShared', (w.grant_row).share_review,
    'score', case when (w.grant_row).share_review then
      private.review_score((w.entry).review, (w.entry).rubric_version) end,
    'author', jsonb_build_object('displayName', (w.author).display_name,
      'direction', (w.author).direction, 'openToInternship', (w.author).open_to_internship,
      'level', private.student_level((w.author).id), 'id', (w.author).id),
    'invitationId', inv.id, 'invitationStatus', inv.status
  ) order by (w.entry).submitted_at desc, (w.entry).id), '[]'::jsonb)
  from private.visible_company_work(p_expected_user_id) w
  left join lateral (
    select id, status from private.invitations
    where company_id = p_company_id and student_id = (w.author).id
      and (portfolio_item_id = (w.grant_row).id or portfolio_item_id is null)
    order by (status = 'cancelled'), (portfolio_item_id is null), created_at desc, id limit 1
  ) inv on true
  where (w.work_case).company_id = p_company_id and (p_case_id is null or (w.work_case).id = p_case_id)
    and (p_student_id is null or (w.author).id = p_student_id);
$$;

create or replace function private.company_invitations(p_expected_user_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'companyId',i.company_id,'portfolioItemId',i.portfolio_item_id,
    'caseTitle',c.title,'recipientName',student.display_name,'studentId',student.id,'companyName',co.name,'kind',i.kind,'status',i.status,'createdAt',i.created_at)
    order by i.created_at desc,i.id), '[]'::jsonb)
  from public.company_members cm join public.profiles p on p.id = cm.user_id and p.role = 'company'
  join private.invitations i on i.company_id = cm.company_id join public.companies co on co.id = cm.company_id
  join public.profiles student on student.id = i.student_id
  left join private.portfolio_items pi on pi.id = i.portfolio_item_id
  left join public.submissions s on s.id = pi.submission_id left join public.cases c on c.id = s.case_id
  where cm.user_id = p_expected_user_id and cm.user_id = (select auth.uid());
$$;

revoke all on function private.company_work_summaries(uuid,uuid,uuid,uuid) from public, anon, authenticated, service_role;

create or replace function private.company_case_works(p_expected_user_id uuid,p_company_id uuid,p_case_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$ select private.company_work_summaries($1,$2,$3,null); $$;

create function private.company_candidate(p_expected_user_id uuid,p_company_id uuid,p_student_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  candidate jsonb;
  activity jsonb;
begin
  if p_student_id is null then return null; end if;
  candidate := private.candidate_profiles(p_expected_user_id,p_company_id,p_student_id)->0;
  if candidate is null then return null; end if;

  -- Only titles from the student catalog are shown here. Answers and grades
  -- come from the separately authorized company work summaries.
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'role',c.role,'companyName',co.name,
    'sourceKind',c.source_kind) order by attempted.last_submitted desc,c.id),'[]'::jsonb)
  into activity
  from (select case_id,max(submitted_at) as last_submitted
    from public.submissions where user_id = p_student_id group by case_id) attempted
  join public.cases c on c.id = attempted.case_id and c.published_at <= now() and not c.publication_paused
  join public.companies co on co.id = c.company_id;

  return jsonb_build_object('candidate',candidate,'activity',activity,
    'sharedWorks',private.company_work_summaries(p_expected_user_id,p_company_id,null,p_student_id));
end;
$$;
create function public.company_candidate(p_expected_user_id uuid,p_company_id uuid,p_student_id uuid)
returns jsonb language sql set search_path = ''
as $$ select private.company_candidate($1,$2,$3); $$;
revoke all on function private.company_candidate(uuid,uuid,uuid), public.company_candidate(uuid,uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.company_candidate(uuid,uuid,uuid), public.company_candidate(uuid,uuid,uuid)
  to authenticated;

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
  from private.visible_company_work(p_expected_user_id) w
  join public.submissions s on s.id = (w.entry).id
  join public.cases c on c.id = (w.work_case).id
  join private.portfolio_items pi on pi.id = (w.grant_row).id
  join public.companies co on co.id = c.company_id
  join public.profiles author on author.id = (w.author).id
  left join lateral (
    select id,status from private.invitations
    where portfolio_item_id = pi.id and company_id = co.id
    order by (status = 'cancelled'),created_at desc,id limit 1
  ) inv on true;
$$;
