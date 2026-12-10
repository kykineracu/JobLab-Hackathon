alter table public.cases
  add column answer_kind text not null default 'text'
    check (answer_kind in ('text', 'code', 'analytics', 'experiment', 'ux')),
  add column expected_result text;

update public.cases c set answer_kind = f.kind, expected_result = f.result
from (values
  ('delivery-fee-js', 'code', 'Функция расчёта доставки и два собственных тестовых вызова'),
  ('delivery-price', 'code', 'Функция расчёта доставки с примерами для границ тарифов'),
  ('mobile-checkout-funnel', 'analytics', 'Таблица переходов и план проверки причины потерь'),
  ('appointment', 'experiment', 'A/B-эксперимент и готовый текст напоминания'),
  ('delivery-screen', 'ux', 'Структура экрана, сообщение при опоздании и ссылка на макет')
) as f(slug, kind, result) where c.slug = f.slug;

update public.cases set expected_result = 'Сравнение долей повторных заказов и гипотеза для проверки'
where slug = 'repeat-orders';
update public.cases set expected_result = 'Расчёт конверсии, изменение для проверки и метрика успеха'
where slug = 'mobile-funnel';
update public.cases set answer_instructions =
  'Рассчитайте конверсию и потери по каждому переходу. Выберите приоритетный этап, объясните выбор и предложите гипотезу, способ проверки и метрику результата. Если выбираете переход не с наибольшим процентом потерь, обоснуйте выбор.'
where slug = 'mobile-checkout-funnel';

alter table public.drafts
  add column structured jsonb,
  add column previous_submission_id uuid references public.submissions(id);

alter table public.submissions
  add column structured jsonb,
  add column previous_submission_id uuid references public.submissions(id);

create function private.validate_answer_snapshot(
  p_case_id uuid, p_user_id uuid, p_answer text, p_structured jsonb,
  p_previous_submission_id uuid, p_submit boolean
)
returns void language plpgsql set search_path = ''
as $$
declare
  v_kind text;
  v_fields jsonb;
  v_required text[];
  v_id text;
  v_value text;
begin
  if p_previous_submission_id is not null and not exists (
    select 1 from public.submissions
    where id = p_previous_submission_id and user_id = p_user_id and case_id = p_case_id
  ) then
    raise insufficient_privilege using message = 'Previous submission is unavailable';
  end if;

  if p_structured is null then
    return;
  end if;
  select answer_kind into v_kind from public.cases where id = p_case_id;
  v_fields := p_structured -> 'fields';
  if jsonb_typeof(p_structured) is distinct from 'object'
    or p_structured -> 'version' is distinct from '1'::jsonb
    or p_structured ->> 'kind' is distinct from v_kind
    or jsonb_typeof(v_fields) is distinct from 'object'
    or octet_length(p_structured::text) > 262144 or octet_length(p_answer) > 262144
  then
    raise invalid_parameter_value using message = 'Invalid answer snapshot';
  end if;

  v_required := case v_kind
    when 'code' then array['source', 'call1', 'expected1', 'call2', 'expected2']
    when 'analytics' then array['product-cart-conversion', 'product-cart-loss',
      'cart-checkout-conversion', 'cart-checkout-loss', 'checkout-purchase-conversion',
      'checkout-purchase-loss', 'priority', 'rationale', 'hypothesis', 'verification', 'metric']
    when 'experiment' then array['hypothesis', 'audience', 'variantA', 'variantB', 'metric', 'message']
    when 'ux' then array['blocks', 'rationale', 'delayMessage', 'prototype']
  end;
  if v_required is null or exists (
    select 1 from jsonb_each(v_fields) as f(key, value)
    where (key <> 'legacy' and not (key = any(v_required))) or jsonb_typeof(value) <> 'string'
  ) then
    raise invalid_parameter_value using message = 'Invalid answer fields';
  end if;
  if octet_length(v_fields ->> 'source') > 65536 then
    raise invalid_parameter_value using message = 'Source file is too large';
  end if;
  if not p_submit then return; end if;

  foreach v_id in array v_required loop
    v_value := v_fields ->> v_id;
    if v_value is null or v_value !~ '[^[:space:]]' then
      raise invalid_parameter_value using message = 'Required answer field is empty';
    end if;
    if v_id like '%-conversion' or v_id like '%-loss' then
      if btrim(v_value) !~ '^[0-9]+([.,][0-9]+)?$' or length(v_value) > 32 then
        raise invalid_parameter_value using message = 'Invalid percentage';
      end if;
      if replace(v_value, ',', '.')::numeric > 100 then
        raise invalid_parameter_value using message = 'Percentage exceeds 100';
      end if;
    end if;
  end loop;
  if v_kind = 'ux' and btrim(v_fields ->> 'prototype') !~* '^https://[^[:space:]/@?#]+([/?#]|$)' then
    raise invalid_parameter_value using message = 'A valid HTTPS prototype link is required';
  end if;
  if v_kind = 'code' and (v_fields ->> 'source') ~ '^\s*function calculateDelivery(Fee)?\([^)]*\)\s*\{\s*// Напишите решение здесь\.\s*\}\s*$' then
    raise invalid_parameter_value using message = 'Source still contains only the starter';
  end if;
end;
$$;

revoke all on function private.validate_answer_snapshot(uuid, uuid, text, jsonb, uuid, boolean)
  from public, anon, authenticated, service_role;

create function private.save_draft_snapshot(
  p_case_id uuid, p_answer text, p_expected_user_id uuid, p_version integer,
  p_structured jsonb, p_previous_submission_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student_id uuid := auth.uid();
  v_draft public.drafts;
  v_saved boolean;
begin
  if v_student_id is null or v_student_id is distinct from p_expected_user_id
    or not exists (select 1 from public.profiles where id = v_student_id and role = 'student')
    or not exists (select 1 from public.cases where id = p_case_id and published_at <= now())
  then
    raise insufficient_privilege using message = 'Draft is unavailable';
  end if;

  perform private.validate_answer_snapshot(p_case_id, v_student_id, p_answer,
    p_structured, p_previous_submission_id, false);

  if p_version is null then
    insert into public.drafts (student_id, case_id, answer, structured, previous_submission_id)
    values (v_student_id, p_case_id, p_answer, p_structured, p_previous_submission_id)
    on conflict (student_id, case_id) do nothing
    returning * into v_draft;
  else
    update public.drafts set answer = p_answer, structured = p_structured,
      previous_submission_id = p_previous_submission_id
    where student_id = v_student_id and case_id = p_case_id and version = p_version
    returning * into v_draft;
  end if;

  v_saved := found;
  if not v_saved then
    select * into v_draft from public.drafts
    where student_id = v_student_id and case_id = p_case_id;
    -- A response may have been lost after the same text was committed.
    v_saved := v_draft.version is not null and v_draft.answer = p_answer
      and v_draft.structured is not distinct from p_structured
      and v_draft.previous_submission_id is not distinct from p_previous_submission_id;
  end if;

  return jsonb_build_object(
    'saved', v_saved,
    'draft', case when v_draft.version is not null then
      jsonb_build_object('caseId', v_draft.case_id, 'answer', v_draft.answer,
        'updatedAt', v_draft.updated_at, 'version', v_draft.version,
        'structured', v_draft.structured, 'previousSubmissionId', v_draft.previous_submission_id)
    end
  );
end;
$$;

revoke all on function private.save_draft_snapshot(uuid, text, uuid, integer, jsonb, uuid) from public, anon, authenticated, service_role;
grant execute on function private.save_draft_snapshot(uuid, text, uuid, integer, jsonb, uuid) to authenticated;

create or replace function private.protect_submission()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.user_id, new.case_id, new.answer, new.submitted_at, new.request_id,
      new.structured, new.previous_submission_id)
     is distinct from
     (old.id, old.user_id, old.case_id, old.answer, old.submitted_at, old.request_id,
      old.structured, old.previous_submission_id)
  then
    raise check_violation using message = 'The submitted answer is immutable';
  end if;
  return new;
end;
$$;

create function private.submit_answer_snapshot(
  p_case_id uuid, p_answer text, p_expected_user_id uuid, p_request_id uuid,
  p_structured jsonb, p_previous_submission_id uuid, p_draft_version integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student_id uuid := auth.uid();
  v_submission public.submissions;
begin
  if v_student_id is null or v_student_id is distinct from p_expected_user_id
    or not exists (select 1 from public.profiles where id = v_student_id and role = 'student')
  then
    raise insufficient_privilege using message = 'A student session is required';
  end if;

  if p_request_id is null or p_answer is null or
    btrim(p_answer, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') = ''
  then
    raise invalid_parameter_value using message = 'An answer and a request ID are required';
  end if;

  select * into v_submission from public.submissions
  where user_id = v_student_id and request_id = p_request_id;

  if not found then
    if not exists (select 1 from public.cases where id = p_case_id and published_at <= now()) then
      raise insufficient_privilege using message = 'Case is unavailable';
    end if;

    perform 1 from public.drafts
    where student_id = v_student_id and case_id = p_case_id and version = p_draft_version
      and answer = p_answer and structured is not distinct from p_structured
      and previous_submission_id is not distinct from p_previous_submission_id
    for share;
    if not found then
      -- A concurrent retry may have committed while this request waited.
      select * into v_submission from public.submissions
      where user_id = v_student_id and request_id = p_request_id;
      if not found then
        raise exception 'Draft changed before submission' using errcode = '40001';
      end if;
    end if;

    if p_structured is null and exists (
      select 1 from public.cases where id = p_case_id and answer_kind <> 'text'
    ) then
      raise invalid_parameter_value using message = 'A structured answer is required';
    end if;
    perform private.validate_answer_snapshot(p_case_id, v_student_id, p_answer,
      p_structured, p_previous_submission_id, true);
    insert into public.submissions (user_id, case_id, answer, request_id, structured, previous_submission_id)
    values (v_student_id, p_case_id, p_answer, p_request_id, p_structured, p_previous_submission_id)
    on conflict (user_id, request_id) do nothing
    returning * into v_submission;

    if not found then
      select * into strict v_submission from public.submissions
      where user_id = v_student_id and request_id = p_request_id;
    end if;
  end if;

  if v_submission.case_id is distinct from p_case_id or v_submission.answer is distinct from p_answer
    or v_submission.structured is distinct from p_structured
    or v_submission.previous_submission_id is distinct from p_previous_submission_id then
    raise invalid_parameter_value using message = 'Request ID already belongs to a different answer';
  end if;
  return v_submission.id;
end;
$$;

revoke all on function private.submit_answer_snapshot(uuid, text, uuid, uuid, jsonb, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function private.submit_answer_snapshot(uuid, text, uuid, uuid, jsonb, uuid, integer) to authenticated;

create function public.save_draft_snapshot(
  p_case_id uuid, p_answer text, p_expected_user_id uuid, p_version integer,
  p_structured jsonb, p_previous_submission_id uuid
)
returns jsonb language sql set search_path = ''
as $$
  select private.save_draft_snapshot(p_case_id, p_answer, p_expected_user_id,
    p_version, p_structured, p_previous_submission_id);
$$;

create function public.submit_answer_snapshot(
  p_case_id uuid, p_answer text, p_expected_user_id uuid, p_request_id uuid,
  p_structured jsonb, p_previous_submission_id uuid, p_draft_version integer
)
returns uuid language sql set search_path = ''
as $$
  select private.submit_answer_snapshot(p_case_id, p_answer, p_expected_user_id,
    p_request_id, p_structured, p_previous_submission_id, p_draft_version);
$$;

revoke all on function public.save_draft_snapshot(uuid, text, uuid, integer, jsonb, uuid),
  public.submit_answer_snapshot(uuid, text, uuid, uuid, jsonb, uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.save_draft_snapshot(uuid, text, uuid, integer, jsonb, uuid),
  public.submit_answer_snapshot(uuid, text, uuid, uuid, jsonb, uuid, integer) to authenticated;

create or replace function public.claim_submission_review(p_submission_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_submission public.submissions;
  v_case public.cases;
  v_rubric private.case_rubrics;
  v_claim uuid;
begin
  select * into v_submission from public.submissions
    where id = p_submission_id and user_id = p_user_id for update;
  if not found then
    return jsonb_build_object('status', 'missing');
  end if;

  if v_submission.status = 'ready' then
    return jsonb_build_object(
      'status', 'ready', 'review', v_submission.review,
      'provider', v_submission.review_provider, 'model', v_submission.review_model,
      'rubric_version', v_submission.rubric_version,
      'duration_ms', v_submission.review_duration_ms
    );
  end if;

  if v_submission.status = 'processing' and
    v_submission.review_claimed_at > now() - interval '90 seconds'
  then
    return jsonb_build_object('status', 'processing');
  end if;

  select * into v_case from public.cases where id = v_submission.case_id;
  if not v_case.ai_review_enabled then
    return jsonb_build_object('status', 'unsupported');
  end if;

  select * into v_rubric from private.case_rubrics
    where case_id = v_case.id and rubric_version > 0
      and (v_submission.rubric_version is null or rubric_version = v_submission.rubric_version)
    order by rubric_version desc limit 1;
  if not found then
    return jsonb_build_object('status', 'unavailable');
  end if;

  v_claim := gen_random_uuid();
  update public.submissions set
    status = 'processing', rubric_version = v_rubric.rubric_version,
    review_claim = v_claim, review_claimed_at = now()
    where id = v_submission.id;

  return jsonb_build_object(
    'status', 'claimed', 'claim', v_claim, 'answer', v_submission.answer,
    'structured', v_submission.structured,
    'rubric_version', v_rubric.rubric_version,
    'case', jsonb_build_object(
      'title', v_case.title, 'brief', v_case.brief, 'materials', v_case.materials,
      'answerInstructions', v_case.answer_instructions
    ),
    'rubric', jsonb_build_object('criteria', v_rubric.criteria, 'notes', v_rubric.grading_notes)
  );
end;
$$;


create or replace function private.student_portfolio(p_expected_user_id uuid, p_submission_id uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'submissionId', s.id, 'caseId', c.id, 'title', c.title,
    'companyId', c.company_id, 'companyName', co.name, 'caseSlug', c.slug, 'brief', c.brief,
    'structured', s.structured, 'previousSubmissionId', s.previous_submission_id,
    'submittedAt', s.submitted_at, 'answer', s.answer,
    'score', (select case when count(*) > 0 then jsonb_build_object(
      'earned', sum((criterion ->> 'score')::numeric),
      'possible', count(*) * case when coalesce(s.rubric_version, 0) > 0 then 2 else 5 end
    ) end from jsonb_array_elements(
      case when jsonb_typeof(s.review -> 'criteria') = 'array'
        then s.review -> 'criteria' else '[]'::jsonb end
    ) as criterion where jsonb_typeof(criterion -> 'score') = 'number'),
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


-- Keep the text draft endpoint consistent when an older tab changes its answer.
create or replace function public.save_draft(
  p_case_id uuid, p_answer text, p_expected_user_id uuid, p_version integer
)
returns jsonb language sql set search_path = ''
as $$
  select public.save_draft_snapshot(p_case_id, p_answer, p_expected_user_id, p_version, null, null);
$$;

create function public.case_activity(p_expected_user_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'caseId', c.id, 'completed', coalesce(s.completed, false),
    'draft', case when d.id is not null then jsonb_build_object(
      'caseId', d.case_id, 'answer', d.answer, 'structured', d.structured,
      'previousSubmissionId', d.previous_submission_id, 'version', d.version, 'updatedAt', d.updated_at
    ) end,
    'submission', case when s.id is not null then jsonb_build_object(
      'id', s.id, 'answer', s.answer, 'structured', s.structured,
      'previousSubmissionId', s.previous_submission_id, 'status', s.status, 'submittedAt', s.submitted_at
    ) end
  )), '[]'::jsonb)
  from public.cases c
  left join public.drafts d on d.case_id = c.id and d.student_id = p_expected_user_id
  left join lateral (
    select sub.*, bool_or(sub.status = 'ready') over () as completed
    from public.submissions sub
    where sub.case_id = c.id and sub.user_id = p_expected_user_id
    order by sub.submitted_at desc, sub.id desc limit 1
  ) s on true
  where p_expected_user_id = (select auth.uid()) and (d.id is not null or s.id is not null);
$$;
revoke all on function public.case_activity(uuid) from public, anon, authenticated, service_role;
grant execute on function public.case_activity(uuid) to authenticated;

-- Legacy callers can re-read text receipts and submit to text cases.
create or replace function public.submit_answer(
  p_case_id uuid, p_answer text, p_expected_user_id uuid, p_request_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student_id uuid := auth.uid();
  v_submission public.submissions;
begin
  if v_student_id is null or v_student_id is distinct from p_expected_user_id
    or not exists (select 1 from public.profiles where id = v_student_id and role = 'student')
  then
    raise insufficient_privilege using message = 'A student session is required';
  end if;

  if p_request_id is null or p_answer is null or
    btrim(p_answer, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') = ''
  then
    raise invalid_parameter_value using message = 'An answer and a request ID are required';
  end if;

  select * into v_submission from public.submissions
  where user_id = v_student_id and request_id = p_request_id;

  if not found then
    if not exists (select 1 from public.cases where id = p_case_id and published_at <= now()) then
      raise insufficient_privilege using message = 'Case is unavailable';
    end if;

    if exists (select 1 from public.cases where id = p_case_id and answer_kind <> 'text') then
      raise invalid_parameter_value using message = 'A structured answer is required';
    end if;
    insert into public.submissions (user_id, case_id, answer, request_id)
    values (v_student_id, p_case_id, p_answer, p_request_id)
    on conflict (user_id, request_id) do nothing
    returning * into v_submission;

    if not found then
      select * into strict v_submission from public.submissions
      where user_id = v_student_id and request_id = p_request_id;
    end if;
  end if;

  if v_submission.case_id is distinct from p_case_id or v_submission.answer is distinct from p_answer
    or v_submission.structured is not null or v_submission.previous_submission_id is not null then
    raise invalid_parameter_value using message = 'Request ID already belongs to a different answer';
  end if;
  return v_submission.id;
end;
$$;
