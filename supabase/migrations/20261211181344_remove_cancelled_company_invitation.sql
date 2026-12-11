alter table private.invitations
  add column company_removed_at timestamptz,
  add constraint invitations_company_removal_requires_cancellation
    check (company_removed_at is null or status = 'cancelled');

create function private.remove_cancelled_company_invitation(
  p_expected_user_id uuid, p_company_id uuid, p_invitation_id uuid
)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_company_membership(p_expected_user_id, p_company_id);
  update private.invitations
  set company_removed_at = coalesce(company_removed_at, now())
  where id = p_invitation_id and company_id = p_company_id and status = 'cancelled';
  return found;
end;
$$;

create function public.remove_cancelled_company_invitation(
  p_expected_user_id uuid, p_company_id uuid, p_invitation_id uuid
)
returns boolean language sql set search_path = ''
as $$ select private.remove_cancelled_company_invitation($1, $2, $3); $$;

revoke all on function private.remove_cancelled_company_invitation(uuid, uuid, uuid),
  public.remove_cancelled_company_invitation(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function private.remove_cancelled_company_invitation(uuid, uuid, uuid),
  public.remove_cancelled_company_invitation(uuid, uuid, uuid) to authenticated;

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
  where cm.user_id = p_expected_user_id and cm.user_id = (select auth.uid()) and i.company_removed_at is null;
$$;
