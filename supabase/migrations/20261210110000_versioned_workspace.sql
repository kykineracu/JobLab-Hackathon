alter table public.drafts rename column user_id to student_id;
alter table public.drafts add column version integer not null default 1 check (version > 0);
revoke insert (case_id, answer), update (answer) on public.drafts from authenticated;
drop policy drafts_insert_own on public.drafts;
drop policy drafts_update_own on public.drafts;
drop function public.save_draft(uuid, text, uuid);

create or replace function private.timestamp_draft()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.version := old.version + 1;
  return new;
end;
$$;

create function public.save_draft(
  p_case_id uuid, p_answer text, p_expected_user_id uuid, p_version integer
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

  if p_version is null then
    insert into public.drafts (student_id, case_id, answer)
    values (v_student_id, p_case_id, p_answer)
    on conflict (student_id, case_id) do nothing
    returning * into v_draft;
  else
    update public.drafts set answer = p_answer
    where student_id = v_student_id and case_id = p_case_id and version = p_version
    returning * into v_draft;
  end if;

  v_saved := found;
  if not v_saved then
    select * into v_draft from public.drafts
    where student_id = v_student_id and case_id = p_case_id;
    -- A response may have been lost after the same text was committed.
    v_saved := v_draft.version is not null and v_draft.answer = p_answer;
  end if;

  return jsonb_build_object(
    'saved', v_saved,
    'draft', case when v_draft.version is not null then
      jsonb_build_object('caseId', v_draft.case_id, 'answer', v_draft.answer,
        'updatedAt', v_draft.updated_at, 'version', v_draft.version)
    end
  );
end;
$$;

revoke all on function public.save_draft(uuid, text, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.save_draft(uuid, text, uuid, integer) to authenticated;

alter table public.submissions add column request_id uuid not null default gen_random_uuid();
alter table public.submissions add unique (user_id, request_id);

create function private.protect_submission()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.user_id, new.case_id, new.answer, new.submitted_at, new.request_id)
     is distinct from
     (old.id, old.user_id, old.case_id, old.answer, old.submitted_at, old.request_id)
  then
    raise check_violation using message = 'The submitted answer is immutable';
  end if;
  return new;
end;
$$;

revoke all on function private.protect_submission() from public, anon, authenticated, service_role;
create trigger joblab_protect_submission before update on public.submissions
  for each row execute function private.protect_submission();

create function public.submit_answer(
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

    insert into public.submissions (user_id, case_id, answer, request_id)
    values (v_student_id, p_case_id, p_answer, p_request_id)
    on conflict (user_id, request_id) do nothing
    returning * into v_submission;

    if not found then
      select * into strict v_submission from public.submissions
      where user_id = v_student_id and request_id = p_request_id;
    end if;
  end if;

  if v_submission.case_id is distinct from p_case_id or v_submission.answer is distinct from p_answer then
    raise invalid_parameter_value using message = 'Request ID already belongs to a different answer';
  end if;
  return v_submission.id;
end;
$$;

revoke all on function public.submit_answer(uuid, text, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.submit_answer(uuid, text, uuid, uuid) to authenticated;
