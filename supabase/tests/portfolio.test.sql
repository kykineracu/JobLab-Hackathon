begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(61);

insert into auth.users (id, email) values
  ('7d000000-0000-4000-8000-000000000001', 'portfolio-student@example.invalid'),
  ('7d000000-0000-4000-8000-000000000002', 'portfolio-peer@example.invalid'),
  ('7d000000-0000-4000-8000-000000000003', 'portfolio-company-a@example.invalid'),
  ('7d000000-0000-4000-8000-000000000004', 'portfolio-company-b@example.invalid');

update public.profiles set role = 'company'
where id in ('7d000000-0000-4000-8000-000000000003', '7d000000-0000-4000-8000-000000000004');

insert into public.companies (id, name) values
  ('7d010000-0000-4000-8000-000000000001', 'Компания А'),
  ('7d010000-0000-4000-8000-000000000002', 'Компания Б');

insert into public.company_members (user_id, company_id) values
  ('7d000000-0000-4000-8000-000000000003', '7d010000-0000-4000-8000-000000000001'),
  ('7d000000-0000-4000-8000-000000000004', '7d010000-0000-4000-8000-000000000002');

insert into public.cases (id, company_id, slug, title, role, duration_minutes, brief, answer_instructions) values
  ('7d020000-0000-4000-8000-000000000001', '7d010000-0000-4000-8000-000000000001',
   'portfolio-case-a', 'Кейс А', 'Аналитик', 20, 'Brief', 'Instructions'),
  ('7d020000-0000-4000-8000-000000000002', '7d010000-0000-4000-8000-000000000002',
   'portfolio-case-b', 'Кейс Б', 'Аналитик', 20, 'Brief', 'Instructions');

update public.cases set ai_review_enabled = true where id = '7d020000-0000-4000-8000-000000000002';

insert into public.submissions (id, user_id, case_id, answer, status, review)
select id::uuid, '7d000000-0000-4000-8000-000000000001', case_id::uuid, answer, status,
  case when status = 'ready' then
    '{"criteria":[{"id":"comparison","score":3,"evidence":"example","comment":"private"}],"strength":null,"gap":"Gap","nextStep":"Next"}'::jsonb
  end
from (values
  ('7d040000-0000-4000-8000-000000000001', '7d020000-0000-4000-8000-000000000001', 'Shared answer', 'ready'),
  ('7d040000-0000-4000-8000-000000000002', '7d020000-0000-4000-8000-000000000001', 'Private retry', 'ready'),
  ('7d040000-0000-4000-8000-000000000003', '7d020000-0000-4000-8000-000000000002', 'Answer for B', 'ready'),
  ('7d040000-0000-4000-8000-000000000004', '7d020000-0000-4000-8000-000000000002', 'Pending answer', 'pending')
) as fixture(id, case_id, answer, status);

set local role anon;
select throws_ok($$select public.company_portfolio(null)$$, '42501', null, 'anonymous requests cannot read company works');
select throws_ok($$select public.student_invitations(null)$$, '42501', null, 'anonymous requests cannot read invitations');

set local role authenticated;
set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000001';
select is((select open_to_internship from public.profiles), false, 'internship availability defaults to off');
select lives_ok($$update public.profiles set display_name = 'Айдана', direction = 'Аналитика', open_to_internship = true$$,
  'the student can edit their profile fields');
select is(jsonb_array_length(public.student_portfolio(auth.uid())), 3, 'all ready attempts appear even for unpublished cases');
select is(
  (select count(distinct work ->> 'caseId') from jsonb_array_elements(public.student_portfolio(auth.uid())) work),
  2::bigint, 'multiple attempts contribute one distinct case');
select is(public.student_portfolio(auth.uid(), '7d040000-0000-4000-8000-000000000001') #> '{0,skillCriteria}',
  '["comparison"]'::jsonb, 'skill evidence is tied to the selected work');
select is(public.student_portfolio(auth.uid(), '7d040000-0000-4000-8000-000000000001') #> '{0,portfolioItem}',
  'null'::jsonb, 'ready work has no implicit consent');
select throws_ok(
  $$select public.set_portfolio_sharing(auth.uid(), '7d040000-0000-4000-8000-000000000001', '7d010000-0000-4000-8000-000000000002', true)$$,
  '42501', null, 'the recipient must be the case owner');
select throws_ok(
  $$select public.set_portfolio_sharing(auth.uid(), '7d040000-0000-4000-8000-000000000004', '7d010000-0000-4000-8000-000000000002', true)$$,
  '42501', null, 'an AI submission waiting for review cannot be shared');
select throws_ok($$select * from private.portfolio_items$$, '42501', null, 'client roles cannot read consent records directly');

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000003';
select is(public.company_portfolio(auth.uid()), '[]'::jsonb, 'internship opt-in alone reveals no works');
with changed as (update public.profiles set display_name = 'Blocked' returning id)
select is((select count(*) from changed), 0::bigint, 'companies cannot use the student profile editor');

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000002';
select is(public.student_portfolio('7d000000-0000-4000-8000-000000000001'), '[]'::jsonb, 'a peer cannot read the owner portfolio');
select throws_ok(
  $$select public.set_portfolio_sharing(auth.uid(), '7d040000-0000-4000-8000-000000000001', '7d010000-0000-4000-8000-000000000001', true)$$,
  '42501', null, 'a peer cannot grant access');
with changed as (
  update public.profiles set direction = 'Blocked' where id = '7d000000-0000-4000-8000-000000000001' returning id
)
select is((select count(*) from changed), 0::bigint, 'a peer cannot edit the owner profile');

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000001';
select lives_ok(
  $$select public.set_portfolio_sharing(auth.uid(), '7d040000-0000-4000-8000-000000000001', '7d010000-0000-4000-8000-000000000001', true)$$,
  'the owner can grant access to one submission');
select lives_ok(
  $$select public.set_portfolio_sharing(auth.uid(), '7d040000-0000-4000-8000-000000000003', '7d010000-0000-4000-8000-000000000002', true)$$,
  'the owner can separately grant access to another company');
select is(public.company_portfolio(auth.uid()), '[]'::jsonb, 'student sessions cannot use the company listing');
select throws_ok($$select public.propose_case(auth.uid(), '7d010000-0000-4000-8000-000000000001', 'Case', 'Role', 'Brief', '')$$,
  '42501', null, 'a student cannot propose a case for a company');
do $$
begin
  perform set_config('joblab.test.shared_a', public.student_portfolio(auth.uid(), '7d040000-0000-4000-8000-000000000001') #>> '{0,portfolioItem,id}', true);
end;
$$;

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000003';
select is(public.company_portfolio(auth.uid()), '[]'::jsonb, 'a shared work is hidden while its case is unpublished');
select throws_ok(
  $$select public.send_work_invitation(auth.uid(), '7d010000-0000-4000-8000-000000000001', current_setting('joblab.test.shared_a')::uuid)$$,
  '42501', null, 'a company cannot invite from an unpublished case');
select is(public.propose_case(auth.uid(), '7d010000-0000-4000-8000-000000000001',
  ' Proposed case ', 'Role', ' Brief ', 'Dataset') ->> 'status', 'pending_review', 'a proposal starts on review');
select throws_ok($$select public.propose_case(auth.uid(), '7d010000-0000-4000-8000-000000000001', E'\t\n', 'Role', 'Brief', '')$$,
  '23514', null, 'the server rejects an empty title');
select throws_ok($$update private.case_proposals set status = 'published'$$,
  '42501', null, 'a company cannot publish a proposal');
select throws_ok($$insert into private.invitations default values$$,
  '42501', null, 'client roles cannot insert invitations directly');
select is(public.company_workspace(auth.uid()) #>> '{0,proposals,0,title}', 'Proposed case', 'the company sees its saved proposal');
select is(public.company_workspace(auth.uid()) #> '{0,cases}', '[]'::jsonb, 'proposals are absent from published cases');

reset role;
update public.cases set published_at = now() where slug in ('portfolio-case-a', 'portfolio-case-b');
set local role authenticated;

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000003';
select is(public.company_portfolio(auth.uid()), jsonb_build_array(jsonb_build_object(
  'submissionId', '7d040000-0000-4000-8000-000000000001',
  'portfolioItemId', current_setting('joblab.test.shared_a'), 'invitationId', null, 'invitationStatus', null,
  'caseId', '7d020000-0000-4000-8000-000000000001', 'companyId', '7d010000-0000-4000-8000-000000000001',
  'title', 'Кейс А', 'companyName', 'Компания А', 'submittedAt', now(),
  'answer', 'Shared answer', 'structured', null, 'caseSlug', 'portfolio-case-a', 'brief', 'Brief',
  'author', '{"displayName":"Айдана","direction":"Аналитика","openToInternship":true}'::jsonb
)), 'only the explicitly shared attempt and whitelisted author fields are returned');
select is_empty($$select review from public.submissions$$, 'company members cannot query the private review directly');
select is_empty($$select id from public.profiles where role = 'student'$$, 'company members cannot read student profiles directly');
select is(public.company_portfolio('7d000000-0000-4000-8000-000000000004'), '[]'::jsonb, 'expected-account checks prevent session mix-ups');

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000004';
select is(public.company_portfolio(auth.uid()) #>> '{0,answer}', 'Answer for B', 'company B sees its own shared work');
select is(jsonb_array_length(public.company_portfolio(auth.uid())), 1, 'company B cannot see work shared with A');
select is(public.company_workspace(auth.uid()) #> '{0,proposals}', '[]'::jsonb, 'company B cannot read the proposal of company A');
select throws_ok($$select public.propose_case(auth.uid(), '7d010000-0000-4000-8000-000000000001', 'Case', 'Role', 'Brief', '')$$,
  '42501', null, 'membership is scoped to the company receiving the proposal');
select throws_ok(
  $$select public.send_work_invitation(auth.uid(), '7d010000-0000-4000-8000-000000000001', current_setting('joblab.test.shared_a')::uuid)$$,
  '42501', null, 'another company cannot invite using the case owner ID');
select throws_ok(
  $$select public.send_work_invitation(auth.uid(), '7d010000-0000-4000-8000-000000000002', current_setting('joblab.test.shared_a')::uuid)$$,
  '42501', null, 'membership alone does not grant access to a work');

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000001';
update public.profiles set open_to_internship = false where id = auth.uid();
set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000003';
select throws_ok(
  $$select public.send_work_invitation(auth.uid(), '7d010000-0000-4000-8000-000000000001', current_setting('joblab.test.shared_a')::uuid)$$,
  '42501', null, 'a currently opted-out author cannot receive a new invitation');

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000001';
update public.profiles set open_to_internship = true where id = auth.uid();
set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000003';
select lives_ok(
  $$select public.send_work_invitation(auth.uid(), '7d010000-0000-4000-8000-000000000001', current_setting('joblab.test.shared_a')::uuid)$$,
  'a company can invite the opted-in author of an accessible work');
select is(
  public.send_work_invitation(auth.uid(), '7d010000-0000-4000-8000-000000000001', current_setting('joblab.test.shared_a')::uuid)::text,
  public.company_portfolio(auth.uid()) #>> '{0,invitationId}', 'a retry returns the existing invitation ID');
select is(public.student_invitations(auth.uid()), '[]'::jsonb, 'the company cannot use the student inbox');

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000002';
select is(public.student_invitations('7d000000-0000-4000-8000-000000000001'), '[]'::jsonb, 'a peer cannot read the recipient inbox');

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000001';
select is(jsonb_array_length(public.student_invitations(auth.uid())), 1, 'the student sees one invitation after a retry');
select is((public.student_invitations(auth.uid()) #> '{0}') - 'id' - 'createdAt',
  jsonb_build_object('portfolioItemId', current_setting('joblab.test.shared_a'), 'caseTitle', 'Кейс А',
    'companyName', 'Компания А', 'status', 'sent', 'kind', 'interview'), 'the student sees the sender and work');
do $$
begin
  perform set_config('joblab.test.invitation_a', public.student_invitations(auth.uid()) #>> '{0,id}', true);
end;
$$;

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000002';
select throws_ok(
  $$select public.respond_work_invitation(auth.uid(), current_setting('joblab.test.invitation_a')::uuid, 'accepted')$$,
  '42501', null, 'another student cannot respond to the invitation');
set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000001';
select throws_ok(
  $$select public.respond_work_invitation(auth.uid(), current_setting('joblab.test.invitation_a')::uuid, 'sent')$$,
  '22023', null, 'student cannot set an invalid status');
select is(public.respond_work_invitation(auth.uid(), current_setting('joblab.test.invitation_a')::uuid, 'accepted'),
  'accepted', 'the recipient can accept a sent invitation');
select is(public.respond_work_invitation(auth.uid(), current_setting('joblab.test.invitation_a')::uuid, 'declined'),
  'accepted', 'a conflicting retry returns the first terminal status');
set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000004';
select is(public.company_invitations(auth.uid()), '[]'::jsonb, 'another company cannot read the invitation status');
set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000003';
select is(public.company_invitations(auth.uid()) #>> '{0,status}', 'accepted', 'the sending company sees the response');
select is(
  public.send_work_invitation_kind(auth.uid(), '7d010000-0000-4000-8000-000000000001', current_setting('joblab.test.shared_a')::uuid, 'internship')::text,
  current_setting('joblab.test.invitation_a'), 'a typed retry returns the invitation with the original type');
set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000001';
update public.profiles set open_to_internship = false where id = auth.uid();
select lives_ok(
  $$select public.set_portfolio_sharing(auth.uid(), '7d040000-0000-4000-8000-000000000001', '7d010000-0000-4000-8000-000000000001', false)$$,
  'the student can revoke access');
select is((select review ->> 'gap' from public.submissions where id = '7d040000-0000-4000-8000-000000000001'),
  'Gap', 'the owner retains their review');

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000003';
select is(public.company_portfolio(auth.uid()), '[]'::jsonb, 'revocation removes access on the next read');
select is(public.company_invitations(auth.uid()) #>> '{0,status}', 'accepted', 'company retains only the invitation after the work is revoked');
select is(
  public.send_work_invitation(auth.uid(), '7d010000-0000-4000-8000-000000000001', current_setting('joblab.test.shared_a')::uuid)::text,
  current_setting('joblab.test.invitation_a'), 'a retry still returns the existing receipt after consent and opt-in are revoked');
select throws_ok(
  $$select public.send_work_invitation(auth.uid(), '7d010000-0000-4000-8000-000000000001', '7d040000-0000-4000-8000-000000000002')$$,
  '42501', null, 'a company cannot invite using an inaccessible work identifier');
select throws_ok(
  $$select public.send_work_invitation('7d000000-0000-4000-8000-000000000004', '7d010000-0000-4000-8000-000000000001', current_setting('joblab.test.shared_a')::uuid)$$,
  '42501', null, 'the expected user must match the caller even on a retry');
set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000001';
select is(jsonb_array_length(public.student_invitations(auth.uid())), 1, 'revoking consent does not erase a received invitation');

reset role;
update public.cases set company_id = '7d010000-0000-4000-8000-000000000001'
where id = '7d020000-0000-4000-8000-000000000002';
update public.cases set company_id = '7d010000-0000-4000-8000-000000000002'
where id = '7d020000-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000004';
select is(public.company_portfolio(auth.uid()), '[]'::jsonb, 'a case transfer invalidates earlier consent even if ownership is restored');

select * from finish();
rollback;
