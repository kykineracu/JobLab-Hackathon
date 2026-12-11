create function private.safe_image(p_image text)
returns boolean language sql immutable set search_path = ''
as $$ select p_image is null or (length(p_image) <= 100000 and p_image ~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$'); $$;

create function private.safe_http_url(p_url text)
returns boolean language sql immutable set search_path = ''
as $$ select p_url is not null and length(p_url) <= 2048 and p_url ~* '^https?://[^[:space:]/?#@]+([/?#][^[:space:]]*)?$'; $$;

alter table public.companies
  add column logo text check (private.safe_image(logo)),
  add column industry text not null default '' check (length(industry) <= 120),
  add column description text not null default '' check (length(description) <= 2000),
  add column city text not null default '' check (length(city) <= 100),
  add column website text not null default '' check (website = '' or private.safe_http_url(website)),
  add column verification text not null default 'pending' check (verification in ('pending', 'verified'));

alter table public.cases
  add column source_kind text not null default 'company' check (source_kind in ('company','training')),
  add column accepting_submissions boolean not null default true,
  add column publication_paused boolean not null default false;

update public.cases set source_kind = 'training'
where company_id in ('7a010000-0000-4000-8000-000000000001','7a010000-0000-4000-8000-000000000002','7a010000-0000-4000-8000-000000000003');

alter policy cases_read_published on public.cases using (published_at <= now() and not publication_paused);

create table private.company_contacts (
  company_id uuid primary key references public.companies on delete cascade,
  name text not null check (length(name) <= 100),
  email text not null check (length(email) <= 254 and (email = '' or email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
  phone text not null check (length(phone) <= 50)
);
alter table private.company_contacts enable row level security;

create table private.case_views (
  case_id uuid primary key references public.cases on delete cascade,
  total bigint not null default 0
);
alter table private.case_views enable row level security;

create function private.record_case_view(p_case_id uuid)
returns void language sql security definer set search_path = ''
as $$
  insert into private.case_views (case_id, total)
  select c.id, 1 from public.cases c
  where c.id = p_case_id and c.published_at <= now() and not c.publication_paused
    and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'student')
  on conflict (case_id) do update set total = private.case_views.total + 1;
$$;

create function private.guard_new_submission()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  available boolean;
begin
  if auth.uid() is null then return new; end if;
  select published_at <= now() and not publication_paused and accepting_submissions
    into available from public.cases where id = new.case_id for share;
  if available is not true and not exists (
    select 1 from public.submissions where user_id = new.user_id and request_id = new.request_id
  ) then
    raise exception 'Case is closed for submissions' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_new_submission() from public, anon, authenticated, service_role;
create trigger guard_new_submission before insert on public.submissions
  for each row execute function private.guard_new_submission();

create function private.case_payload(p_case public.cases, p_company public.companies)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('id', p_case.id, 'slug', p_case.slug, 'title', p_case.title, 'companyId', p_company.id,
    'companyName', p_company.name, 'companyLogo', p_company.logo, 'role', p_case.role, 'durationMinutes', p_case.duration_minutes,
    'brief', p_case.brief, 'expectedResult', p_case.expected_result, 'publishedAt', p_case.published_at,
    'sourceKind', p_case.source_kind, 'acceptingSubmissions', p_case.accepting_submissions,
    'publicationPaused', p_case.publication_paused, 'materials', p_case.materials, 'aiReviewEnabled', p_case.ai_review_enabled,
    'answerFormat', jsonb_build_object('kind',p_case.answer_kind,'instructions',p_case.answer_instructions));
$$;

create function private.catalog_counts()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_object_agg(c.id, result.total), '{}'::jsonb)
  from public.cases c
  join (select case_id, count(*) total from public.submissions group by case_id) result on result.case_id = c.id
  where c.published_at <= now() and not c.publication_paused;
$$;

create function private.company_dashboard(p_expected_user_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with work_counts as (
    select (w.work_case).id as case_id, count(*) as total
    from private.visible_company_work(p_expected_user_id) w group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', co.id, 'name', co.name, 'logo', co.logo, 'industry',co.industry, 'description',co.description,
    'city',co.city, 'website',co.website, 'verification',co.verification,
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

create function private.company_case(p_expected_user_id uuid, p_company_id uuid, p_case_id uuid, p_proposal boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  result jsonb;
begin
  perform private.require_company_membership(p_expected_user_id, p_company_id);
  if p_proposal then
    select jsonb_build_object('id',p.id,'slug','proposal','title',p.title,'role',p.role,'companyName',co.name,
      'companyId',co.id,'durationMinutes',0,'brief',p.brief,'materials',
      case when p.materials = '' then '[]'::jsonb
        else jsonb_build_array(jsonb_build_object('id','materials','title','Материалы','content',p.materials)) end,
      'answerFormat',jsonb_build_object('kind','text','instructions','Введите решение по заданию.'))
    into result from private.case_proposals p join public.companies co on co.id = p.company_id
    where p.id = p_case_id and p.company_id = p_company_id;
  else
    select private.case_payload(c,co) into result from public.cases c join public.companies co on co.id = c.company_id
    where c.id = p_case_id and c.company_id = p_company_id;
  end if;
  return result;
end;
$$;

create function private.save_company_case(p_expected_user_id uuid, p_company_id uuid, p_case_id uuid, p_fields jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_company_membership(p_expected_user_id, p_company_id);
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' or
    (p_fields ? 'title' and coalesce(length(btrim(p_fields->>'title')),0) not between 1 and 160) or
    (p_fields ? 'role' and coalesce(length(btrim(p_fields->>'role')),0) not between 1 and 100) or
    (p_fields ? 'brief' and coalesce(length(btrim(p_fields->>'brief')),0) not between 1 and 6000) or
    (p_fields ? 'instructions' and coalesce(length(btrim(p_fields->>'instructions')),0) not between 1 and 6000) or
    length(coalesce(p_fields->>'expectedResult','')) > 1500 or
    (p_fields ? 'durationMinutes' and coalesce((p_fields->>'durationMinutes')::int,0) not between 1 and 600) or
    (p_fields ? 'materials' and (jsonb_typeof(p_fields->'materials') <> 'array' or octet_length((p_fields->'materials')::text) > 48000)) or
    (p_fields ? 'acceptingSubmissions' and jsonb_typeof(p_fields->'acceptingSubmissions') <> 'boolean') or
    (p_fields ? 'publicationPaused' and jsonb_typeof(p_fields->'publicationPaused') <> 'boolean') then
    raise invalid_parameter_value using message = 'Invalid case settings';
  end if;
  if p_fields ? 'materials' and exists (
    select 1 from jsonb_array_elements(p_fields->'materials') m
    where coalesce(jsonb_typeof(m->'id'),'') <> 'string' or coalesce(jsonb_typeof(m->'title'),'') <> 'string'
      or coalesce(jsonb_typeof(m->'content'),'') <> 'string' or (m ? 'format' and coalesce(m->>'format','') <> 'code')
  ) then raise invalid_parameter_value using message = 'Invalid case materials'; end if;

  update public.cases set title = coalesce(btrim(p_fields->>'title'),title), role = coalesce(btrim(p_fields->>'role'),role),
    brief = coalesce(btrim(p_fields->>'brief'),brief), answer_instructions = coalesce(btrim(p_fields->>'instructions'),answer_instructions),
    expected_result = case when p_fields ? 'expectedResult' then nullif(btrim(p_fields->>'expectedResult'),'') else expected_result end,
    duration_minutes = coalesce((p_fields->>'durationMinutes')::int,duration_minutes),
    accepting_submissions = coalesce((p_fields->>'acceptingSubmissions')::boolean,accepting_submissions),
    publication_paused = coalesce((p_fields->>'publicationPaused')::boolean,publication_paused),
    materials = coalesce(p_fields->'materials',materials)
  where id = p_case_id and company_id = p_company_id;
  if not found then raise insufficient_privilege using message = 'Case is unavailable'; end if;
end;
$$;

create function private.save_company_profile(p_expected_user_id uuid, p_company_id uuid, p_fields jsonb)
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
  insert into private.company_contacts (company_id,name,email,phone)
  values (p_company_id,btrim(p_fields->>'contactName'),btrim(p_fields->>'contactEmail'),btrim(p_fields->>'contactPhone'))
  on conflict (company_id) do update set name = excluded.name, email = excluded.email, phone = excluded.phone;
end;
$$;

create table private.student_resumes (
  student_id uuid primary key references public.profiles on delete cascade,
  avatar text check (private.safe_image(avatar)),
  city text not null check (length(city) <= 100),
  about text not null check (length(about) <= 600),
  institution text not null check (length(institution) <= 160),
  program text not null check (length(program) <= 160),
  graduation text not null check (graduation = '' or graduation ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  links jsonb not null default '[]' check (jsonb_typeof(links) = 'array'),
  manual_skills jsonb not null default '[]' check (jsonb_typeof(manual_skills) = 'array'),
  show_links_to_companies boolean not null default false,
  public_token uuid not null unique default gen_random_uuid(),
  public_enabled boolean not null default false
);
alter table private.student_resumes enable row level security;

create function private.automatic_skills(p_student uuid)
returns jsonb language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(skill order by skill), '[]'::jsonb) from (
    select distinct criterion->>'id' skill
    from public.submissions s cross join lateral jsonb_array_elements(
      case when jsonb_typeof(s.review->'criteria') = 'array' then s.review->'criteria' else '[]'::jsonb end
    ) criterion
    where s.user_id = p_student and s.status = 'ready' and jsonb_typeof(criterion->'id') = 'string'
      and jsonb_typeof(criterion->'evidence') = 'string' and btrim(criterion->>'evidence') <> ''
      and criterion->'score' > '0'::jsonb and jsonb_typeof(criterion->'score') = 'number'
  ) skills;
$$;

create function private.resume_card(p_student public.profiles, p_resume private.student_resumes, p_show_links boolean)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'displayName',p_student.display_name,'direction',p_student.direction,'avatar',p_resume.avatar,
    'city',coalesce(p_resume.city,''),'about',coalesce(p_resume.about,''),'institution',coalesce(p_resume.institution,''),
    'program',coalesce(p_resume.program,''),'graduation',coalesce(p_resume.graduation,''),
    'links',case when p_show_links then coalesce(p_resume.links,'[]'::jsonb) else '[]'::jsonb end,
    'manualSkills',coalesce(p_resume.manual_skills,'[]'::jsonb),'automaticSkills',private.automatic_skills(p_student.id),
    'level',private.student_level(p_student.id)
  );
$$;

create function private.student_resume(p_expected_user_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select private.resume_card(p,r,true) || jsonb_build_object('openToInternship',p.open_to_internship,
    'showLinksToCompanies',coalesce(r.show_links_to_companies,false),
    'publicEnabled',coalesce(r.public_enabled,false),'publicToken',r.public_token)
  from public.profiles p left join private.student_resumes r on r.student_id = p.id
  where p.id = (select auth.uid()) and p.id = p_expected_user_id and p.role = 'student';
$$;

create function private.save_student_resume(p_expected_user_id uuid, p_fields jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  links_value jsonb := p_fields->'links';
  skills_value jsonb := p_fields->'manualSkills';
begin
  if p_expected_user_id is distinct from auth.uid() or not exists (
    select 1 from public.profiles p where p.id = p_expected_user_id and p.role = 'student'
  ) then raise insufficient_privilege using message = 'A student session is required'; end if;
  if jsonb_typeof(links_value) is distinct from 'array' or jsonb_typeof(skills_value) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Expected resume lists';
  end if;
  if exists (select 1 from jsonb_array_elements(links_value) l
    where coalesce(l->>'kind','') not in ('github','linkedin','telegram','website','other') or not private.safe_http_url(l->>'url'))
    or exists (select 1 from jsonb_array_elements(skills_value) s
    where jsonb_typeof(s) <> 'string' or length(btrim(s#>>'{}')) not between 1 and 60) then
    raise invalid_parameter_value using message = 'Invalid resume links or skills';
  end if;

  update public.profiles set display_name = btrim(p_fields->>'displayName'), direction = btrim(p_fields->>'direction'),
    open_to_internship = (p_fields->>'openToInternship')::boolean where id = p_expected_user_id and role = 'student';
  insert into private.student_resumes (student_id, avatar, city, about, institution, program, graduation,
    links, manual_skills, show_links_to_companies, public_enabled)
  values (p_expected_user_id, p_fields->>'avatar', btrim(p_fields->>'city'), btrim(p_fields->>'about'),
    btrim(p_fields->>'institution'), btrim(p_fields->>'program'), p_fields->>'graduation', links_value, skills_value,
    (p_fields->>'showLinksToCompanies')::boolean, (p_fields->>'publicEnabled')::boolean)
  on conflict (student_id) do update set avatar = excluded.avatar, city = excluded.city, about = excluded.about,
    institution = excluded.institution, program = excluded.program, graduation = excluded.graduation,
    links = excluded.links, manual_skills = excluded.manual_skills, show_links_to_companies = excluded.show_links_to_companies,
    public_enabled = excluded.public_enabled;
  return private.student_resume(p_expected_user_id);
end;
$$;

create function private.public_resume(p_token uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select private.resume_card(p,r,true) from private.student_resumes r
  join public.profiles p on p.id = r.student_id and p.role = 'student'
  where r.public_token = p_token and r.public_enabled;
$$;

create table private.candidate_favorites (
  company_id uuid references public.companies on delete cascade,
  student_id uuid references public.profiles on delete cascade,
  primary key (company_id, student_id)
);
alter table private.candidate_favorites enable row level security;

alter table private.invitations add column student_id uuid references public.profiles on delete cascade;
update private.invitations inv set student_id = s.user_id
from private.portfolio_items pi join public.submissions s on s.id = pi.submission_id
where inv.portfolio_item_id = pi.id;
alter table private.invitations alter column student_id set not null, alter column portfolio_item_id drop not null;
create unique index one_pool_invitation on private.invitations (company_id, student_id) where portfolio_item_id is null;
create index invitation_recipient on private.invitations (student_id, company_id, created_at desc, id);

create function private.company_candidates(p_expected_user_id uuid, p_company_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare result jsonb;
begin
  perform private.require_company_membership(p_expected_user_id, p_company_id);
  select coalesce(jsonb_agg(private.resume_card(p,r,coalesce(r.show_links_to_companies,false))
    || jsonb_build_object('id',p.id,'favorite',f.student_id is not null,'invitationStatus',i.status)
    order by p.display_name collate "C", p.id), '[]'::jsonb) into result
  from public.profiles p left join private.student_resumes r on r.student_id = p.id
  left join private.candidate_favorites f on f.student_id = p.id and f.company_id = p_company_id
  left join lateral (select status from private.invitations
    where company_id = p_company_id and student_id = p.id order by created_at desc, id limit 1) i on true
  where p.role = 'student' and p.open_to_internship;
  return result;
end;
$$;

create function private.set_candidate_favorite(p_expected_user_id uuid, p_company_id uuid, p_student_id uuid, p_favorite boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_company_membership(p_expected_user_id,p_company_id);
  if p_favorite then
    perform 1 from public.profiles where id = p_student_id and role = 'student' and open_to_internship for share;
    if not found then raise insufficient_privilege using message = 'Candidate is unavailable'; end if;
    insert into private.candidate_favorites (company_id,student_id) values (p_company_id,p_student_id) on conflict do nothing;
  else
    delete from private.candidate_favorites where company_id = p_company_id and student_id = p_student_id;
  end if;
end;
$$;

create function private.invite_candidate(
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
    where company_id = p_company_id and portfolio_item_id = p_portfolio_item_id;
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
  where company_id = p_company_id and student_id = recipient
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

create or replace function private.send_work_invitation_kind(
  p_expected_user_id uuid, p_company_id uuid, p_portfolio_item_id uuid, p_kind text
)
returns uuid language sql security definer set search_path = ''
as $$ select private.invite_candidate($1,$2,null,$3,$4); $$;

create function private.send_candidate_invitation(p_expected_user_id uuid, p_company_id uuid, p_student_id uuid, p_kind text)
returns uuid language sql security definer set search_path = ''
as $$ select private.invite_candidate($1,$2,$3,null,$4); $$;

create or replace function private.student_invitations(p_expected_user_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'portfolioItemId',i.portfolio_item_id,'caseTitle',c.title,
    'companyName',co.name,'kind',i.kind,'status',i.status,'createdAt',i.created_at)
    order by i.created_at desc,i.id), '[]'::jsonb)
  from private.invitations i join public.companies co on co.id = i.company_id
  join public.profiles student on student.id = i.student_id and student.role = 'student'
  left join private.portfolio_items pi on pi.id = i.portfolio_item_id
  left join public.submissions s on s.id = pi.submission_id left join public.cases c on c.id = s.case_id
  where i.student_id = p_expected_user_id and i.student_id = (select auth.uid());
$$;

create or replace function private.company_invitations(p_expected_user_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'companyId',i.company_id,'portfolioItemId',i.portfolio_item_id,
    'caseTitle',c.title,'companyName',co.name,'kind',i.kind,'status',i.status,'createdAt',i.created_at)
    order by i.created_at desc,i.id), '[]'::jsonb)
  from public.company_members cm join public.profiles p on p.id = cm.user_id and p.role = 'company'
  join private.invitations i on i.company_id = cm.company_id join public.companies co on co.id = cm.company_id
  left join private.portfolio_items pi on pi.id = i.portfolio_item_id
  left join public.submissions s on s.id = pi.submission_id left join public.cases c on c.id = s.case_id
  where cm.user_id = p_expected_user_id and cm.user_id = (select auth.uid());
$$;

create or replace function private.respond_work_invitation(p_expected_user_id uuid, p_invitation_id uuid, p_status text)
returns text language plpgsql security definer set search_path = ''
as $$
declare current_status text;
begin
  if p_status is null or p_status not in ('accepted','declined') then
    raise invalid_parameter_value using message = 'Invalid invitation response';
  end if;
  select i.status into current_status from private.invitations i
  join public.profiles p on p.id = i.student_id and p.role = 'student'
  where i.id = p_invitation_id and i.student_id = p_expected_user_id and i.student_id = (select auth.uid())
  for update of i;
  if not found then raise insufficient_privilege using message = 'Invitation is unavailable'; end if;
  if current_status <> 'sent' then return current_status; end if;
  update private.invitations set status = p_status where id = p_invitation_id;
  return p_status;
end;
$$;

revoke all on table private.company_contacts, private.case_views, private.student_resumes, private.candidate_favorites
  from public, anon, authenticated, service_role;
revoke all on function private.safe_image(text), private.safe_http_url(text), private.case_payload(public.cases,public.companies),
  private.resume_card(public.profiles,private.student_resumes,boolean), private.automatic_skills(uuid),
  private.invite_candidate(uuid,uuid,uuid,uuid,text) from public, anon, authenticated, service_role;

-- Invoker wrappers expose only the scoped entry points through PostgREST.
grant usage on schema private to anon;

create function public.record_case_view(p_case_id uuid)
returns void language sql set search_path = ''
as $$ select private.record_case_view($1); $$;
revoke all on function private.record_case_view(uuid), public.record_case_view(uuid) from public, anon, authenticated, service_role;
grant execute on function private.record_case_view(uuid), public.record_case_view(uuid) to authenticated;

create function public.catalog_counts()
returns jsonb language sql stable set search_path = ''
as $$ select private.catalog_counts(); $$;
revoke all on function private.catalog_counts(), public.catalog_counts() from public, anon, authenticated, service_role;
grant execute on function private.catalog_counts(), public.catalog_counts() to anon, authenticated;

create function public.company_dashboard(p_expected_user_id uuid)
returns jsonb language sql stable set search_path = ''
as $$ select private.company_dashboard($1); $$;
revoke all on function private.company_dashboard(uuid), public.company_dashboard(uuid) from public, anon, authenticated, service_role;
grant execute on function private.company_dashboard(uuid), public.company_dashboard(uuid) to authenticated;

create function public.company_case(p_expected_user_id uuid, p_company_id uuid, p_case_id uuid, p_proposal boolean)
returns jsonb language sql set search_path = ''
as $$ select private.company_case($1, $2, $3, $4); $$;
revoke all on function private.company_case(uuid, uuid, uuid, boolean), public.company_case(uuid, uuid, uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function private.company_case(uuid, uuid, uuid, boolean), public.company_case(uuid, uuid, uuid, boolean) to authenticated;

create function public.save_company_case(p_expected_user_id uuid, p_company_id uuid, p_case_id uuid, p_fields jsonb)
returns void language sql set search_path = ''
as $$ select private.save_company_case($1, $2, $3, $4); $$;
revoke all on function private.save_company_case(uuid, uuid, uuid, jsonb), public.save_company_case(uuid, uuid, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function private.save_company_case(uuid, uuid, uuid, jsonb), public.save_company_case(uuid, uuid, uuid, jsonb) to authenticated;

create function public.save_company_profile(p_expected_user_id uuid, p_company_id uuid, p_fields jsonb)
returns void language sql set search_path = ''
as $$ select private.save_company_profile($1, $2, $3); $$;
revoke all on function private.save_company_profile(uuid, uuid, jsonb), public.save_company_profile(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function private.save_company_profile(uuid, uuid, jsonb), public.save_company_profile(uuid, uuid, jsonb) to authenticated;

create function public.student_resume(p_expected_user_id uuid)
returns jsonb language sql stable set search_path = ''
as $$ select private.student_resume($1); $$;
revoke all on function private.student_resume(uuid), public.student_resume(uuid) from public, anon, authenticated, service_role;
grant execute on function private.student_resume(uuid), public.student_resume(uuid) to authenticated;

create function public.save_student_resume(p_expected_user_id uuid, p_fields jsonb)
returns jsonb language sql set search_path = ''
as $$ select private.save_student_resume($1, $2); $$;
revoke all on function private.save_student_resume(uuid, jsonb), public.save_student_resume(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function private.save_student_resume(uuid, jsonb), public.save_student_resume(uuid, jsonb) to authenticated;

create function public.public_resume(p_token uuid)
returns jsonb language sql stable set search_path = ''
as $$ select private.public_resume($1); $$;
revoke all on function private.public_resume(uuid), public.public_resume(uuid) from public, anon, authenticated, service_role;
grant execute on function private.public_resume(uuid), public.public_resume(uuid) to anon, authenticated;

create function public.company_candidates(p_expected_user_id uuid, p_company_id uuid)
returns jsonb language sql set search_path = ''
as $$ select private.company_candidates($1, $2); $$;
revoke all on function private.company_candidates(uuid, uuid), public.company_candidates(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function private.company_candidates(uuid, uuid), public.company_candidates(uuid, uuid) to authenticated;

create function public.set_candidate_favorite(p_expected_user_id uuid, p_company_id uuid, p_student_id uuid, p_favorite boolean)
returns void language sql set search_path = ''
as $$ select private.set_candidate_favorite($1, $2, $3, $4); $$;
revoke all on function private.set_candidate_favorite(uuid, uuid, uuid, boolean), public.set_candidate_favorite(uuid, uuid, uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function private.set_candidate_favorite(uuid, uuid, uuid, boolean), public.set_candidate_favorite(uuid, uuid, uuid, boolean) to authenticated;

create function public.send_candidate_invitation(p_expected_user_id uuid, p_company_id uuid, p_student_id uuid, p_kind text)
returns uuid language sql set search_path = ''
as $$ select private.send_candidate_invitation($1, $2, $3, $4); $$;
revoke all on function private.send_candidate_invitation(uuid, uuid, uuid, text), public.send_candidate_invitation(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function private.send_candidate_invitation(uuid, uuid, uuid, text), public.send_candidate_invitation(uuid, uuid, uuid, text) to authenticated;

create or replace function private.company_case_works(p_expected_user_id uuid, p_company_id uuid, p_case_id uuid)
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
  left join lateral (
    select id, status from private.invitations
    where company_id = p_company_id and student_id = (w.author).id
      and (portfolio_item_id = (w.grant_row).id or portfolio_item_id is null)
    order by (portfolio_item_id is null), created_at desc, id limit 1
  ) inv on true
  where (w.work_case).id = p_case_id and (w.work_case).company_id = p_company_id;
$$;

grant execute on function private.safe_image(text), private.safe_http_url(text) to service_role;
