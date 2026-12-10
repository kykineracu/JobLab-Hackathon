begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(28);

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
  '42501', null, 'a pending submission cannot be shared');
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

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000003';
select is(public.company_portfolio(auth.uid()), jsonb_build_array(jsonb_build_object(
  'submissionId', '7d040000-0000-4000-8000-000000000001',
  'title', 'Кейс А', 'companyName', 'Компания А', 'submittedAt', now(),
  'answer', 'Shared answer',
  'author', '{"displayName":"Айдана","direction":"Аналитика","openToInternship":true}'::jsonb
)), 'only the explicitly shared attempt and whitelisted author fields are returned');
select is_empty($$select review from public.submissions$$, 'company members cannot query the private review directly');
select is_empty($$select id from public.profiles where role = 'student'$$, 'company members cannot read student profiles directly');
select is(public.company_portfolio('7d000000-0000-4000-8000-000000000004'), '[]'::jsonb, 'expected-account checks prevent session mix-ups');

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000004';
select is(public.company_portfolio(auth.uid()) #>> '{0,answer}', 'Answer for B', 'company B sees its own shared work');
select is(jsonb_array_length(public.company_portfolio(auth.uid())), 1, 'company B cannot see work shared with A');

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000001';
select lives_ok(
  $$select public.set_portfolio_sharing(auth.uid(), '7d040000-0000-4000-8000-000000000001', '7d010000-0000-4000-8000-000000000001', false)$$,
  'the student can revoke access');
select is((select review ->> 'gap' from public.submissions where id = '7d040000-0000-4000-8000-000000000001'),
  'Gap', 'the owner retains their review');

set local request.jwt.claim.sub = '7d000000-0000-4000-8000-000000000003';
select is(public.company_portfolio(auth.uid()), '[]'::jsonb, 'revocation removes access on the next read');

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
