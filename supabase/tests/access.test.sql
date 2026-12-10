begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(25);

insert into auth.users (id, email, raw_user_meta_data) values
  ('7b000000-0000-4000-8000-000000000001', 'student-a@example.invalid', '{"role":"company"}'),
  ('7b000000-0000-4000-8000-000000000002', 'student-b@example.invalid', '{}'),
  ('7b000000-0000-4000-8000-000000000003', 'pilot-company@example.invalid', '{}');

insert into public.companies (id, name) values
  ('7b010000-0000-4000-8000-000000000001', 'Каталог'),
  ('7b010000-0000-4000-8000-000000000002', 'Пилот');

insert into public.cases
  (id, company_id, slug, title, role, duration_minutes, brief, answer_instructions, published_at)
values
  ('7b020000-0000-4000-8000-000000000001', '7b010000-0000-4000-8000-000000000001',
   'test-published', 'Published', 'Student', 20, 'Brief', 'Instructions', now()),
  ('7b020000-0000-4000-8000-000000000002', '7b010000-0000-4000-8000-000000000002',
   'test-unpublished', 'Unpublished', 'Student', 20, 'Brief', 'Instructions', null),
  ('7b020000-0000-4000-8000-000000000003', '7b010000-0000-4000-8000-000000000002',
   'test-scheduled', 'Scheduled', 'Student', 20, 'Brief', 'Instructions', now() + interval '1 day');

insert into private.case_rubrics (case_id, criteria, expert_examples) values
  ('7b020000-0000-4000-8000-000000000001', '[{"id":"fixture"}]', '["Expert example"]');

update public.profiles set role = 'company' where id = '7b000000-0000-4000-8000-000000000003';
insert into public.company_members (user_id, company_id) values
  ('7b000000-0000-4000-8000-000000000003', '7b010000-0000-4000-8000-000000000002');

insert into public.drafts (id, user_id, case_id, answer) values
  ('7b030000-0000-4000-8000-000000000001', '7b000000-0000-4000-8000-000000000001',
   '7b020000-0000-4000-8000-000000000001', 'A draft');

insert into public.submissions (id, user_id, case_id, answer, status, review) values
  ('7b040000-0000-4000-8000-000000000001', '7b000000-0000-4000-8000-000000000001',
   '7b020000-0000-4000-8000-000000000001', 'A answer', 'ready',
   '{"criteria":[{"id":"fixture","score":4,"evidence":null,"comment":"Note"}],"strength":null,"gap":"Gap","nextStep":"Next"}'),
  ('7b040000-0000-4000-8000-000000000002', '7b000000-0000-4000-8000-000000000002',
   '7b020000-0000-4000-8000-000000000001', 'B answer', 'pending', null);

select throws_ok(
  $$update public.submissions set review = null where id = '7b040000-0000-4000-8000-000000000001'$$,
  '23514', null, 'a ready submission requires a review'
);

set local role anon;
select results_eq(
  $$select slug from public.cases where slug like 'test-%'$$,
  $$values ('test-published'::text)$$, 'the anonymous catalog includes published cases only'
);
select results_eq(
  $$select name from public.companies where id in ('7b010000-0000-4000-8000-000000000001', '7b010000-0000-4000-8000-000000000002')$$,
  $$values ('Каталог'::text)$$, 'anonymous users see only catalog companies'
);
select throws_ok($$select * from public.drafts$$, '42501', null, 'anonymous users cannot read drafts');

set local role authenticated;
set local request.jwt.claims = '{"sub":"7b000000-0000-4000-8000-000000000001","role":"authenticated","user_metadata":{"role":"company"}}';
select results_eq(
  $$select role from public.profiles$$, $$values ('student'::text)$$, 'user metadata cannot grant a company role'
);
select results_eq(
  $$select review #>> '{criteria,0,score}' from public.submissions$$,
  $$values ('4'::text)$$, 'A can read only their own review'
);
select lives_ok(
  $$select public.save_draft('7b020000-0000-4000-8000-000000000001', 'updated by A', '7b000000-0000-4000-8000-000000000001')$$,
  'A can update their own draft'
);
select results_eq(
  $$select answer from public.drafts where id = '7b030000-0000-4000-8000-000000000001'$$,
  $$values ('updated by A'::text)$$, 'saving keeps the draft ID and replaces the answer'
);
select throws_ok(
  $$update public.drafts set user_id = '7b000000-0000-4000-8000-000000000002'$$,
  '42501', null, 'the draft owner cannot be reassigned'
);
select throws_ok($$update public.submissions set status = 'processing'$$, '42501', null, 'clients cannot update status');
select throws_ok($$update public.submissions set review = '{"criteria":[]}'$$, '42501', null, 'clients cannot update scores');

set local request.jwt.claims = '{"sub":"7b000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is_empty(
  $$select id from public.drafts where id = '7b030000-0000-4000-8000-000000000001'$$,
  'B cannot read the draft of A by ID'
);
select is_empty(
  $$update public.drafts set answer = 'blocked' where id = '7b030000-0000-4000-8000-000000000001' returning id$$,
  'B cannot update the draft of A by ID'
);
select results_eq(
  $$select answer from public.submissions$$, $$values ('B answer'::text)$$, 'B cannot read the submission or review of A'
);
select throws_ok(
  $$select public.save_draft('7b020000-0000-4000-8000-000000000001', 'blocked', '7b000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'the save function rejects a different expected account'
);
select lives_ok(
  $$select public.save_draft('7b020000-0000-4000-8000-000000000001', 'B draft', '7b000000-0000-4000-8000-000000000002')$$,
  'B can start a separate draft for the same case'
);
select results_eq($$select answer from public.drafts$$, $$values ('B draft'::text)$$, 'B sees only their own draft');
select throws_ok(
  $$select public.save_draft('7b020000-0000-4000-8000-000000000002', 'blocked', '7b000000-0000-4000-8000-000000000002')$$,
  '42501', null, 'B cannot start a draft for an unpublished case'
);
select throws_ok($$select criteria, expert_examples from private.case_rubrics$$, '42501', null, 'students cannot read closed rubrics');
select throws_ok($$update public.profiles set role = 'company'$$, '42501', null, 'students cannot assign themselves a role');
select throws_ok(
  $$insert into public.company_members (user_id, company_id)
    values ('7b000000-0000-4000-8000-000000000002', '7b010000-0000-4000-8000-000000000002')$$,
  '42501', null, 'students cannot join a company through the API role'
);
select is_empty($$select * from public.company_members$$, 'B cannot see other users’ memberships');

set local request.jwt.claims = '{"sub":"7b000000-0000-4000-8000-000000000003","role":"authenticated"}';
select results_eq(
  $$select company_id from public.company_members$$,
  $$values ('7b010000-0000-4000-8000-000000000002'::uuid)$$, 'the pilot account can see its server-assigned membership'
);
select is_empty($$select * from public.submissions$$, 'the pilot company cannot see student submissions');
select throws_ok(
  $$select public.save_draft('7b020000-0000-4000-8000-000000000001', 'blocked', '7b000000-0000-4000-8000-000000000003')$$,
  '42501', null, 'a company account cannot create student drafts'
);

select * from finish();
rollback;
