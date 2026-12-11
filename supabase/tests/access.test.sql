begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(35);

insert into auth.users (id, email, raw_user_meta_data) values
  ('7b000000-0000-4000-8000-000000000001', 'student-a@example.invalid', '{"role":"company"}'),
  ('7b000000-0000-4000-8000-000000000002', 'student-b@example.invalid', '{}'),
  ('7b000000-0000-4000-8000-000000000003', 'pilot-company@example.invalid', '{}');

insert into public.companies (id, name) values
  ('7b010001-0000-4000-8000-000000000001', 'Каталог'),
  ('7b010001-0000-4000-8000-000000000002', 'Пилот');

insert into public.cases
  (id, company_id, slug, title, role, duration_minutes, brief, answer_instructions, published_at)
values
  ('7b020001-0000-4000-8000-000000000001', '7b010001-0000-4000-8000-000000000001',
   'test-published', 'Published', 'Student', 20, 'Brief', 'Instructions', now()),
  ('7b020001-0000-4000-8000-000000000002', '7b010001-0000-4000-8000-000000000002',
   'test-unpublished', 'Unpublished', 'Student', 20, 'Brief', 'Instructions', null),
  ('7b020001-0000-4000-8000-000000000003', '7b010001-0000-4000-8000-000000000002',
   'test-scheduled', 'Scheduled', 'Student', 20, 'Brief', 'Instructions', now() + interval '1 day');

insert into private.case_rubrics (case_id, criteria, expert_examples) values
  ('7b020001-0000-4000-8000-000000000001', '[{"id":"fixture"}]', '["Expert example"]');

update public.profiles set role = 'company' where id = '7b000000-0000-4000-8000-000000000003';
insert into public.company_members (user_id, company_id) values
  ('7b000000-0000-4000-8000-000000000003', '7b010001-0000-4000-8000-000000000002');

insert into public.drafts (id, student_id, case_id, answer) values
  ('7b030000-0000-4000-8000-000000000001', '7b000000-0000-4000-8000-000000000001',
   '7b020001-0000-4000-8000-000000000001', 'A draft');

insert into public.submissions (id, user_id, case_id, answer, status, review) values
  ('7b040000-0000-4000-8000-000000000001', '7b000000-0000-4000-8000-000000000001',
   '7b020001-0000-4000-8000-000000000001', 'A answer', 'ready',
   '{"criteria":[{"id":"fixture","score":4,"evidence":null,"comment":"Note"}],"strength":null,"gap":"Gap","nextStep":"Next"}'),
  ('7b040000-0000-4000-8000-000000000002', '7b000000-0000-4000-8000-000000000002',
   '7b020001-0000-4000-8000-000000000001', 'B answer', 'pending', null);

select throws_ok(
  $$update public.submissions set review = null where id = '7b040000-0000-4000-8000-000000000001'$$,
  '23514', null, 'a ready submission requires a review'
);

set local role anon;
select results_eq(
  $$select slug from public.cases where slug like 'test-%'$$,
  $$values ('test-published'::text)$$, 'the anonymous catalog includes published cases only'
);
select is_empty(
  $$select materials, answer_instructions from public.cases where slug in ('test-unpublished', 'test-scheduled', 'test-unknown')$$,
  'anonymous detail queries return no unpublished, scheduled, or unknown case'
);
select throws_ok($$select criteria, expert_examples from private.case_rubrics$$, '42501', null, 'anonymous users cannot read closed rubrics');
select results_eq(
  $$select name from public.companies where id in ('7b010001-0000-4000-8000-000000000001', '7b010001-0000-4000-8000-000000000002')$$,
  $$values ('Каталог'::text)$$, 'anonymous users see only catalog companies'
);
select throws_ok($$select * from public.drafts$$, '42501', null, 'anonymous users cannot read drafts');

set local role authenticated;
-- Supabase images also use the per-claim setting in auth.uid().
set local request.jwt.claim.sub = '7b000000-0000-4000-8000-000000000001';
set local request.jwt.claims = '{"sub":"7b000000-0000-4000-8000-000000000001","role":"authenticated","user_metadata":{"role":"company"}}';
select results_eq(
  $$select role from public.profiles$$, $$values ('student'::text)$$, 'user metadata cannot grant a company role'
);
select results_eq(
  $$select review #>> '{criteria,0,score}' from public.submissions$$,
  $$values ('4'::text)$$, 'A can read only their own review'
);
select lives_ok(
  $$select public.save_draft('7b020001-0000-4000-8000-000000000001', 'updated by A', '7b000000-0000-4000-8000-000000000001', 1)$$,
  'A can update their own draft'
);
select results_eq(
  $$select answer from public.drafts where id = '7b030000-0000-4000-8000-000000000001'$$,
  $$values ('updated by A'::text)$$, 'saving keeps the draft ID and replaces the answer'
);
select throws_ok(
  $$update public.drafts set student_id = '7b000000-0000-4000-8000-000000000002'$$,
  '42501', null, 'the draft owner cannot be reassigned'
);
select throws_ok($$update public.submissions set status = 'processing'$$, '42501', null, 'clients cannot update status');
select throws_ok($$update public.submissions set review = '{"criteria":[]}'$$, '42501', null, 'clients cannot update scores');

select is(
  public.save_draft('7b020001-0000-4000-8000-000000000001', 'stale edit', '7b000000-0000-4000-8000-000000000001', 1) ->> 'saved', 'false',
  'stale version does not overwrite an existing draft'
);
select is(
  public.save_draft('7b020001-0000-4000-8000-000000000001', 'stale edit', '7b000000-0000-4000-8000-000000000001', null) #>> '{draft,answer}', 'updated by A',
  'a competing insert returns the current server text'
);
select is(
  public.save_draft('7b020001-0000-4000-8000-000000000001', 'confirmed overwrite', '7b000000-0000-4000-8000-000000000001', 2) #>> '{draft,version}', '3',
  'an explicit retry with the current version increments the version'
);
select throws_ok(
  $$select public.submit_answer('7b020001-0000-4000-8000-000000000001', U&'\0009\00A0\FEFF', '7b000000-0000-4000-8000-000000000001', '7b060000-0000-4000-8000-000000000001')$$, '22023', null, 'blank submissions are rejected'
);
select is(
  public.submit_answer('7b020001-0000-4000-8000-000000000001', E'  line one\n    line two', '7b000000-0000-4000-8000-000000000001', '7b060000-0000-4000-8000-000000000001'),
  public.submit_answer('7b020001-0000-4000-8000-000000000001', E'  line one\n    line two', '7b000000-0000-4000-8000-000000000001', '7b060000-0000-4000-8000-000000000001'),
  'replaying the same request returns the same submission ID'
);
select results_eq(
  $$select answer from public.submissions where request_id = '7b060000-0000-4000-8000-000000000001'$$,
  $$values (E'  line one\n    line two'::text)$$, 'one snapshot preserves indentation'
);
select throws_ok(
  $$select public.submit_answer('7b020001-0000-4000-8000-000000000001', 'different answer', '7b000000-0000-4000-8000-000000000001', '7b060000-0000-4000-8000-000000000001')$$, '22023', null, 'reusing a request with changed text is rejected'
);
reset role;
select throws_ok(
  $$update public.submissions set answer = 'changed' where request_id = '7b060000-0000-4000-8000-000000000001'$$,
  '23514', null, 'submitted text is immutable even for database writers'
);
set local role authenticated;

set local request.jwt.claim.sub = '7b000000-0000-4000-8000-000000000002';
set local request.jwt.claims = '{"sub":"7b000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is_empty(
  $$select id from public.drafts where id = '7b030000-0000-4000-8000-000000000001'$$,
  'B cannot read the draft of A by ID'
);
select throws_ok(
  $$update public.drafts set answer = 'blocked' where id = '7b030000-0000-4000-8000-000000000001'$$,
  '42501', null, 'direct updates cannot bypass the draft version check'
);
select results_eq(
  $$select answer from public.submissions$$, $$values ('B answer'::text)$$, 'B cannot read the submission or review of A'
);
select throws_ok(
  $$select public.save_draft('7b020001-0000-4000-8000-000000000001', 'blocked', '7b000000-0000-4000-8000-000000000001', null)$$,
  '42501', null, 'the save function rejects a different expected account'
);
select lives_ok(
  $$select public.save_draft('7b020001-0000-4000-8000-000000000001', 'B draft', '7b000000-0000-4000-8000-000000000002', null)$$,
  'B can start a separate draft for the same case'
);
select results_eq($$select answer from public.drafts$$, $$values ('B draft'::text)$$, 'B sees only their own draft');
select throws_ok(
  $$select public.save_draft('7b020001-0000-4000-8000-000000000002', 'blocked', '7b000000-0000-4000-8000-000000000002', null)$$,
  '42501', null, 'B cannot start a draft for an unpublished case'
);
select throws_ok($$select criteria, expert_examples from private.case_rubrics$$, '42501', null, 'students cannot read closed rubrics');
select throws_ok($$update public.profiles set role = 'company'$$, '42501', null, 'students cannot assign themselves a role');
select throws_ok(
  $$insert into public.company_members (user_id, company_id)
    values ('7b000000-0000-4000-8000-000000000002', '7b010001-0000-4000-8000-000000000002')$$,
  '42501', null, 'students cannot join a company through the API role'
);
select is_empty($$select * from public.company_members$$, 'B cannot see other users’ memberships');

set local request.jwt.claim.sub = '7b000000-0000-4000-8000-000000000003';
set local request.jwt.claims = '{"sub":"7b000000-0000-4000-8000-000000000003","role":"authenticated"}';
select results_eq(
  $$select company_id from public.company_members$$,
  $$values ('7b010001-0000-4000-8000-000000000002'::uuid)$$, 'the pilot account can see its server-assigned membership'
);
select is_empty($$select * from public.submissions$$, 'the pilot company cannot see student submissions');
select throws_ok(
  $$select public.save_draft('7b020001-0000-4000-8000-000000000001', 'blocked', '7b000000-0000-4000-8000-000000000003', null)$$,
  '42501', null, 'a company account cannot create student drafts'
);

select * from finish();
rollback;
