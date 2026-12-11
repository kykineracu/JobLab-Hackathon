alter table private.portfolio_items
  add column share_review boolean not null default false,
  add constraint active_review_share check (not share_review or shared_with_company);

-- For AI cases, a ready review is required. For cases without AI, a saved
-- submission still has status pending and can be shared explicitly.
create function private.work_can_be_shared(p_status text, p_ai_enabled boolean)
returns boolean language sql immutable set search_path = ''
as $$ select p_status = 'ready' or (p_status = 'pending' and not p_ai_enabled); $$;

create or replace function private.revoke_shares_on_case_transfer()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update private.portfolio_items pi
  set shared_with_company = false, share_review = false
  from public.submissions s
  where s.id = pi.submission_id and s.case_id = new.id and pi.shared_with_company;
  return new;
end;
$$;

create function private.set_work_access(
  p_expected_user_id uuid, p_submission_id uuid, p_company_id uuid,
  p_shared boolean, p_share_review boolean
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid;
  v_status text;
  v_ai_enabled boolean;
begin
  if p_shared is null or p_share_review is null then
    raise invalid_parameter_value using message = 'Sharing choice is required';
  end if;

  select c.company_id, s.status, c.ai_review_enabled into v_owner, v_status, v_ai_enabled
  from public.submissions s
  join public.profiles p on p.id = s.user_id and p.role = 'student'
  join public.cases c on c.id = s.case_id
  where s.id = p_submission_id and s.user_id = (select auth.uid()) and s.user_id = p_expected_user_id
  for share of c for update of s;

  if not found or (p_shared and (v_owner is distinct from p_company_id
    or not private.work_can_be_shared(v_status, v_ai_enabled))) then
    raise insufficient_privilege using message = 'Submission is unavailable for sharing with this company';
  end if;

  if p_shared then
    insert into private.portfolio_items (submission_id, company_id, shared_with_company, share_review)
    values (p_submission_id, v_owner, true, p_share_review and v_status = 'ready')
    on conflict (submission_id) do update
    set company_id = excluded.company_id, shared_with_company = true,
      share_review = excluded.share_review or (portfolio_items.shared_with_company
        and portfolio_items.company_id = excluded.company_id and portfolio_items.share_review);
  else
    update private.portfolio_items set shared_with_company = false, share_review = false
    where submission_id = p_submission_id;
  end if;
end;
$$;

create or replace function private.set_portfolio_sharing(
  p_expected_user_id uuid, p_submission_id uuid, p_company_id uuid, p_shared boolean
)
returns void language sql security definer set search_path = ''
as $$ select private.set_work_access($1, $2, $3, $4, false); $$;

create function public.set_work_access(
  p_expected_user_id uuid, p_submission_id uuid, p_company_id uuid, p_shared boolean, p_share_review boolean
)
returns void language sql set search_path = ''
as $$ select private.set_work_access($1, $2, $3, $4, $5); $$;

-- Membership and a current, explicit grant are required on every employer
-- read, independently of the author's internship and resume settings.
create function private.visible_company_work(p_expected_user_id uuid)
returns table (entry public.submissions, work_case public.cases, grant_row private.portfolio_items, author public.profiles)
language sql stable set search_path = ''
as $$
  select s, c, pi, author
  from public.company_members cm
  join public.profiles viewer on viewer.id = cm.user_id and viewer.role = 'company'
  join private.portfolio_items pi on pi.company_id = cm.company_id and pi.shared_with_company
  join public.submissions s on s.id = pi.submission_id
  join public.cases c on c.id = s.case_id and c.company_id = pi.company_id and c.published_at <= now()
  join public.profiles author on author.id = s.user_id and author.role = 'student'
  where cm.user_id = (select auth.uid()) and cm.user_id = p_expected_user_id
    and private.work_can_be_shared(s.status, c.ai_review_enabled);
$$;

create function private.review_score(p_review jsonb, p_version integer)
returns jsonb language sql immutable set search_path = ''
as $$
  select case when count(*) > 0 then jsonb_build_object(
    'earned', sum((criterion ->> 'score')::numeric),
    'possible', count(*) * case when coalesce(p_version, 0) > 0 then 2 else 5 end
  ) end
  from jsonb_array_elements(case when jsonb_typeof(p_review -> 'criteria') = 'array'
    then p_review -> 'criteria' else '[]'::jsonb end) criterion
  where jsonb_typeof(criterion -> 'score') = 'number';
$$;

create function private.student_level(p_student uuid)
returns integer language sql stable set search_path = ''
as $$
  select case when count(distinct case_id) >= 6 then 3 when count(distinct case_id) >= 3 then 2 else 1 end
  from public.submissions where user_id = p_student and status = 'ready';
$$;

create function private.company_case_works(p_expected_user_id uuid, p_company_id uuid, p_case_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'submissionId', (w.entry).id, 'caseId', (w.work_case).id, 'companyId', p_company_id,
    'portfolioItemId', (w.grant_row).id, 'submittedAt', (w.entry).submitted_at,
    'hasReview', (w.entry).status = 'ready', 'reviewShared', (w.grant_row).share_review,
    'score', case when (w.grant_row).share_review then
      private.review_score((w.entry).review, (w.entry).rubric_version) end,
    'author', jsonb_build_object('displayName', (w.author).display_name,
      'direction', (w.author).direction, 'openToInternship', (w.author).open_to_internship,
      'level', private.student_level((w.author).id), 'id', (w.author).id),
    'invitationId', inv.id, 'invitationStatus', inv.status
  ) order by (w.entry).submitted_at desc, (w.entry).id), '[]'::jsonb)
  from private.visible_company_work(p_expected_user_id) w
  left join private.invitations inv on inv.portfolio_item_id = (w.grant_row).id and inv.company_id = p_company_id
  where (w.work_case).id = p_case_id and (w.work_case).company_id = p_company_id;
$$;

create function private.company_work_detail(p_expected_user_id uuid, p_company_id uuid, p_case_id uuid, p_submission_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('title', (w.work_case).title, 'submission', jsonb_build_object(
    'id', (w.entry).id, 'caseId', p_case_id, 'submittedAt', (w.entry).submitted_at,
    'answer', (w.entry).answer, 'structured', (w.entry).structured,
    'status', case when (w.grant_row).share_review then (w.entry).status else 'pending' end,
    'review', case when (w.grant_row).share_review then (w.entry).review end,
    'rubricVersion', case when (w.grant_row).share_review then (w.entry).rubric_version end,
    'previousSubmissionId', (select (prev.entry).id from private.visible_company_work(p_expected_user_id) prev
      where (prev.entry).id = (w.entry).previous_submission_id and (prev.grant_row).share_review)
  ))
  from private.visible_company_work(p_expected_user_id) w
  where (w.entry).id = p_submission_id and (w.work_case).id = p_case_id
    and (w.work_case).company_id = p_company_id;
$$;

create function public.company_case_works(p_expected_user_id uuid, p_company_id uuid, p_case_id uuid)
returns jsonb language sql stable set search_path = ''
as $$ select private.company_case_works($1, $2, $3); $$;

create function public.company_work_detail(p_expected_user_id uuid, p_company_id uuid, p_case_id uuid, p_submission_id uuid)
returns jsonb language sql stable set search_path = ''
as $$ select private.company_work_detail($1, $2, $3, $4); $$;

revoke all on function private.work_can_be_shared(text,boolean), private.student_level(uuid),
  private.review_score(jsonb,integer), private.visible_company_work(uuid),
  private.set_work_access(uuid,uuid,uuid,boolean,boolean), public.set_work_access(uuid,uuid,uuid,boolean,boolean),
  private.company_case_works(uuid,uuid,uuid), public.company_case_works(uuid,uuid,uuid),
  private.company_work_detail(uuid,uuid,uuid,uuid), public.company_work_detail(uuid,uuid,uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.set_work_access(uuid,uuid,uuid,boolean,boolean), public.set_work_access(uuid,uuid,uuid,boolean,boolean),
  private.company_case_works(uuid,uuid,uuid), public.company_case_works(uuid,uuid,uuid),
  private.company_work_detail(uuid,uuid,uuid,uuid), public.company_work_detail(uuid,uuid,uuid,uuid) to authenticated;

create or replace function private.student_portfolio(p_expected_user_id uuid, p_submission_id uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'submissionId', s.id, 'caseId', c.id, 'title', c.title,
    'companyId', c.company_id, 'companyName', co.name, 'caseSlug', c.slug, 'brief', c.brief,
    'structured', s.structured, 'previousSubmissionId', s.previous_submission_id,
    'submittedAt', s.submitted_at, 'answer', s.answer, 'status', s.status,
    'score', private.review_score(s.review, s.rubric_version),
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
      'sharedWithCompany', pi.shared_with_company and pi.company_id = c.company_id,
      'reviewShared', pi.share_review and pi.company_id = c.company_id
    ) end
  ) order by s.submitted_at desc, s.id desc), '[]'::jsonb)
  from public.submissions s
  join public.profiles p on p.id = s.user_id and p.role = 'student'
  join public.cases c on c.id = s.case_id
  join public.companies co on co.id = c.company_id
  left join private.portfolio_items pi on pi.submission_id = s.id
  where s.user_id = (select auth.uid()) and s.user_id = p_expected_user_id
    and private.work_can_be_shared(s.status, c.ai_review_enabled) and (p_submission_id is null or s.id = p_submission_id);
$$;


-- Keep the previous answer-only listing available to existing clients.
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
  left join private.invitations inv on inv.portfolio_item_id = pi.id and inv.company_id = co.id;
$$;
