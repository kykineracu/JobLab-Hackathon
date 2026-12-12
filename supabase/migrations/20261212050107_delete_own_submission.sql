-- Keep revisions and drafts when their earlier attempt is removed.
alter table public.submissions
  drop constraint submissions_previous_submission_id_fkey,
  add constraint submissions_previous_submission_id_fkey
    foreign key (previous_submission_id) references public.submissions(id) on delete set null;

alter table public.drafts
  drop constraint drafts_previous_submission_id_fkey,
  add constraint drafts_previous_submission_id_fkey
    foreign key (previous_submission_id) references public.submissions(id) on delete set null;

create index submissions_previous_submission_idx on public.submissions(previous_submission_id);
create index drafts_previous_submission_idx on public.drafts(previous_submission_id);

-- Advance the version when deletion detaches a draft from its parent.
drop trigger joblab_timestamp_draft on public.drafts;
create trigger joblab_timestamp_draft
  before update of answer, previous_submission_id on public.drafts
  for each row execute function private.timestamp_draft();

create or replace function private.protect_submission()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if (new.id, new.user_id, new.case_id, new.answer, new.submitted_at, new.request_id, new.structured)
     is distinct from
     (old.id, old.user_id, old.case_id, old.answer, old.submitted_at, old.request_id, old.structured)
     or (new.previous_submission_id is distinct from old.previous_submission_id
         and (new.previous_submission_id is not null or exists (
           select 1 from public.submissions where id = old.previous_submission_id
         )))
  then
    raise check_violation using message = 'The submitted answer is immutable';
  end if;
  return new;
end;
$$;

create function private.delete_own_submission(p_expected_user_id uuid, p_submission_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null or v_user_id is distinct from p_expected_user_id
    or not exists (select 1 from public.profiles where id = v_user_id and role = 'student')
  then
    raise insufficient_privilege using message = 'A student session is required';
  end if;

  -- A retry after successful deletion is a no-op. Other users' IDs are also ignored.
  delete from public.submissions where id = p_submission_id and user_id = v_user_id;
end;
$$;

create function public.delete_own_submission(p_expected_user_id uuid, p_submission_id uuid)
returns void language sql set search_path = ''
as $$ select private.delete_own_submission($1, $2); $$;

revoke all on function private.delete_own_submission(uuid, uuid),
  public.delete_own_submission(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function private.delete_own_submission(uuid, uuid),
  public.delete_own_submission(uuid, uuid) to authenticated;
