alter table public.submissions
  add column review_provider text,
  add column review_model text,
  add column review_duration_ms integer,
  add constraint submission_review_metadata_check check (
    (review_provider is null and review_model is null and review_duration_ms is null)
    or (
      status = 'ready' and rubric_version is not null
      and review_provider is not null and btrim(review_provider) <> ''
      and review_model is not null and btrim(review_model) <> ''
      and review_duration_ms is not null and review_duration_ms >= 0
    )
  );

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
    'rubric_version', v_rubric.rubric_version,
    'case', jsonb_build_object(
      'title', v_case.title, 'brief', v_case.brief, 'materials', v_case.materials,
      'answerInstructions', v_case.answer_instructions
    ),
    'rubric', jsonb_build_object('criteria', v_rubric.criteria, 'notes', v_rubric.grading_notes)
  );
end;
$$;

drop function public.finish_submission_review(uuid, uuid, jsonb);

create function public.finish_submission_review(
  p_submission_id uuid, p_claim uuid, p_review jsonb,
  p_provider text, p_model text, p_duration_ms integer
)
returns boolean
language sql
set search_path = ''
as $$
  with saved as (
    update public.submissions
       set status = case when p_review is null then 'failed' else 'ready' end,
           review = p_review, review_provider = p_provider, review_model = p_model,
           review_duration_ms = p_duration_ms, review_claim = null, review_claimed_at = null
     where id = p_submission_id and status = 'processing' and review_claim = p_claim
       and review_claimed_at > now() - interval '90 seconds'
       and (
         (p_review is null and p_provider is null and p_model is null and p_duration_ms is null)
         or (p_review is not null and p_provider is not null and p_model is not null
             and p_duration_ms is not null)
       )
    returning id
  )
  select exists (select 1 from saved);
$$;

revoke all on function public.finish_submission_review(uuid, uuid, jsonb, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.finish_submission_review(uuid, uuid, jsonb, text, text, integer)
  to service_role;
