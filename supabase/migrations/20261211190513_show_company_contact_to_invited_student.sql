alter table private.company_contacts
  add column share_with_accepted_invitees boolean not null default false;

create or replace function private.company_dashboard(p_expected_user_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with work_counts as (
    select (w.work_case).id as case_id, count(*) as total
    from private.visible_company_work(p_expected_user_id) w group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', co.id, 'name', co.name, 'logo', co.logo, 'industry',co.industry, 'description',co.description,
    'city',co.city, 'website',co.website, 'verification',co.verification,
    'shareContactsWithInvitees', coalesce(cc.share_with_accepted_invitees,false),
    'contactName',coalesce(cc.name,''), 'contactEmail',coalesce(cc.email,''), 'contactPhone',coalesce(cc.phone,''),
    'cases', (select coalesce(jsonb_agg(jsonb_build_object(
      'id',c.id, 'slug',c.slug, 'title',c.title, 'role',c.role,
      'publishedAt', c.published_at, 'published', coalesce(c.published_at <= now(),false), 'acceptingSubmissions',c.accepting_submissions,
      'publicationPaused',c.publication_paused, 'views',coalesce(v.total,0), 'openWorks',coalesce(w.total,0),
      'submissions',(select count(*) from public.submissions s where s.case_id = c.id),
      'attempts',(select count(*) from (
        select s.user_id from public.submissions s where s.case_id = c.id
        union select d.student_id from public.drafts d where d.case_id = c.id
      ) as participants)
    ) order by c.published_at desc nulls last, c.title, c.id), '[]'::jsonb)
      from public.cases c left join private.case_views v on v.case_id = c.id
      left join work_counts w on w.case_id = c.id where c.company_id = co.id),
    'proposals', (select coalesce(jsonb_agg(jsonb_build_object('id', cp.id, 'title',cp.title, 'status',cp.status)
      order by cp.created_at desc, cp.id), '[]'::jsonb) from private.case_proposals cp where cp.company_id = co.id)
  ) order by co.name, co.id), '[]'::jsonb)
  from public.company_members cm
  join public.profiles p on p.id = cm.user_id and p.role = 'company'
  join public.companies co on co.id = cm.company_id
  left join private.company_contacts cc on cc.company_id = co.id
  where cm.user_id = (select auth.uid()) and cm.user_id = p_expected_user_id;
$$;

create or replace function private.save_company_profile(p_expected_user_id uuid, p_company_id uuid, p_fields jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_company_membership(p_expected_user_id, p_company_id);
  if coalesce(length(btrim(p_fields->>'name')),0) not between 1 and 160 then
    raise invalid_parameter_value using message = 'Company name is required';
  end if;
  update public.companies set name = btrim(p_fields->>'name'), logo = p_fields->>'logo', industry = btrim(p_fields->>'industry'),
    description = btrim(p_fields->>'description'), city = btrim(p_fields->>'city'), website = btrim(p_fields->>'website')
  where id = p_company_id;
  insert into private.company_contacts (company_id,name,email,phone,share_with_accepted_invitees)
  values (p_company_id,btrim(p_fields->>'contactName'),btrim(p_fields->>'contactEmail'),btrim(p_fields->>'contactPhone'),
    coalesce(p_fields->'shareContactsWithInvitees' = 'true'::jsonb,false))
  on conflict (company_id) do update set name = excluded.name, email = excluded.email, phone = excluded.phone,
    share_with_accepted_invitees = excluded.share_with_accepted_invitees;
end;
$$;

create function private.student_invitation_company(p_expected_user_id uuid, p_invitation_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'name', co.name, 'industry', co.industry, 'description', co.description,
    'city', co.city, 'website', co.website,
    'contact', case when cc.share_with_accepted_invitees and (cc.email <> '' or cc.phone <> '')
      then jsonb_build_object('name', cc.name, 'email', cc.email, 'phone', cc.phone)
    end
  )
  from private.invitations i
  join public.profiles student on student.id = i.student_id and student.role = 'student'
  join public.companies co on co.id = i.company_id
  left join private.company_contacts cc on cc.company_id = i.company_id
  where i.id = p_invitation_id and i.status = 'accepted'
    and i.student_id = p_expected_user_id and i.student_id = (select auth.uid());
$$;

create function public.student_invitation_company(p_expected_user_id uuid, p_invitation_id uuid)
returns jsonb language sql stable set search_path = ''
as $$ select private.student_invitation_company($1, $2); $$;

revoke all on function private.student_invitation_company(uuid, uuid),
  public.student_invitation_company(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function private.student_invitation_company(uuid, uuid),
  public.student_invitation_company(uuid, uuid) to authenticated;
