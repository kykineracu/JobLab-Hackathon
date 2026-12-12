begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

insert into auth.users (id, email) values
  ('7e050000-0000-4000-8000-000000000001', 'delete-owner@example.invalid'),
  ('7e050000-0000-4000-8000-000000000002', 'delete-peer@example.invalid');

insert into public.submissions (id, user_id, case_id, answer)
select '7e050000-0000-4000-8000-000000000003', '7e050000-0000-4000-8000-000000000001', id, 'First answer'
from public.cases where slug = 'mobile-checkout-funnel';

insert into public.submissions (id, user_id, case_id, answer, previous_submission_id)
select '7e050000-0000-4000-8000-000000000004', user_id, case_id, 'Revision', id
from public.submissions where id = '7e050000-0000-4000-8000-000000000003';

insert into public.drafts (student_id, case_id, answer, previous_submission_id)
select user_id, case_id, 'My draft', id from public.submissions where id = '7e050000-0000-4000-8000-000000000003';

insert into private.portfolio_items (submission_id, company_id)
select s.id, c.company_id from public.submissions s join public.cases c on c.id = s.case_id
where s.id = '7e050000-0000-4000-8000-000000000003'
on conflict (submission_id) do nothing;

insert into private.invitations (id, company_id, portfolio_item_id, student_id)
select '7e050000-0000-4000-8000-000000000005', company_id, id, '7e050000-0000-4000-8000-000000000001'
from private.portfolio_items where submission_id = '7e050000-0000-4000-8000-000000000003';

select throws_ok($$update public.submissions set previous_submission_id = null
  where id = '7e050000-0000-4000-8000-000000000004'$$,
  '23514', 'The submitted answer is immutable', 'lineage cannot be removed while its parent exists');

set local role authenticated;
set local request.jwt.claim.sub = '7e050000-0000-4000-8000-000000000002';
select throws_ok($$select public.delete_own_submission(
  '7e050000-0000-4000-8000-000000000001', '7e050000-0000-4000-8000-000000000003')$$,
  '42501', 'A student session is required', 'a student cannot impersonate the owner');
select lives_ok($$select public.delete_own_submission(
  auth.uid(), '7e050000-0000-4000-8000-000000000003')$$, 'a peer ID is ignored');

set local request.jwt.claim.sub = '7e050000-0000-4000-8000-000000000001';
select is((select answer from public.submissions where id = '7e050000-0000-4000-8000-000000000003'),
  'First answer', 'the peer did not delete the original');
select lives_ok($$select public.delete_own_submission(
  auth.uid(), '7e050000-0000-4000-8000-000000000003')$$, 'the owner can delete their submission');
select lives_ok($$select public.delete_own_submission(
  auth.uid(), '7e050000-0000-4000-8000-000000000003')$$, 'a retry is safe');
select is((select count(*) from public.submissions where id = '7e050000-0000-4000-8000-000000000003'),
  0::bigint, 'the submission is removed');
select is((select jsonb_build_array(answer, previous_submission_id) from public.submissions
  where id = '7e050000-0000-4000-8000-000000000004'), '["Revision",null]'::jsonb,
  'the revision survives with its answer intact');
select is((select jsonb_build_array(answer, previous_submission_id, version) from public.drafts
  where student_id = auth.uid()), '["My draft",null,2]'::jsonb,
  'the draft survives and its version advances');

reset role;
select is((select count(*) from private.portfolio_items where submission_id = '7e050000-0000-4000-8000-000000000003'),
  0::bigint, 'the portfolio item is removed');
select is((select count(*) from private.invitations where id = '7e050000-0000-4000-8000-000000000005'),
  0::bigint, 'the invitation associated with the removed work is deleted');
select * from finish();
rollback;
