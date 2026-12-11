begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(21);

insert into auth.users (id, email) values
  ('7c000000-0000-4000-8000-000000000001', 'reviewer-a@example.invalid'),
  ('7c000000-0000-4000-8000-000000000002', 'reviewer-b@example.invalid');

-- Use independent synthetic versions so the tests also run without the private import.
insert into private.case_rubrics (case_id, rubric_version, criteria, expert_examples) values
  ('7a020000-0000-4000-8000-000000000007', 101, '[{"id":"test"}]', '["Test example"]');

insert into public.submissions (id, case_id, user_id, answer) values
  ('7c040000-0000-4000-8000-000000000001', '7a020000-0000-4000-8000-000000000007',
   '7c000000-0000-4000-8000-000000000001', 'Answer');

set local role anon;
select results_eq($$select slug from public.cases where ai_review_enabled and slug in ('delivery-fee-js', 'mobile-checkout-funnel') order by slug$$,
  $$values ('delivery-fee-js'::text), ('mobile-checkout-funnel'::text)$$, 'both evaluation cases are published');
select throws_ok(
  $$select criteria from private.case_rubrics where case_id = '7a020000-0000-4000-8000-000000000007'$$,
  '42501', null, 'anonymous users cannot read a rubric by case id');
select throws_ok(
  $$select public.claim_submission_review('7c040000-0000-4000-8000-000000000001', '7c000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'anonymous users cannot call the claim RPC');

set local role authenticated;
set local request.jwt.claim.sub = '7c000000-0000-4000-8000-000000000001';
select throws_ok(
  $$select criteria from private.case_rubrics where case_id = '7a020000-0000-4000-8000-000000000007'$$,
  '42501', null, 'students cannot read a rubric by case id');
select throws_ok(
  $$select public.claim_submission_review('7c040000-0000-4000-8000-000000000001', '7c000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'students cannot claim via the privileged RPC');
select throws_ok(
  $$select public.finish_submission_review('7c040000-0000-4000-8000-000000000001', gen_random_uuid(), '{}', 'provider', 'model', 100)$$,
  '42501', null, 'students cannot finish a review');

set local role service_role;
select is(
  public.claim_submission_review('7c040000-0000-4000-8000-000000000001', '7c000000-0000-4000-8000-000000000002')->>'status',
  'missing', 'an authenticated caller cannot claim another student submission through the function');
select is(
  (select status from public.submissions where id = '7c040000-0000-4000-8000-000000000001'),
  'pending', 'an unauthorized claim leaves the submission pending');
select is(
  public.claim_submission_review('7c040000-0000-4000-8000-000000000001', '7c000000-0000-4000-8000-000000000001')->>'status',
  'claimed', 'the owner can start a review via the function');
select is(
  public.claim_submission_review('7c040000-0000-4000-8000-000000000001', '7c000000-0000-4000-8000-000000000001')->>'status',
  'processing', 'a duplicate request reuses an active claim');
select is(
  (select rubric_version from public.submissions where id = '7c040000-0000-4000-8000-000000000001'),
  101, 'the rubric version is pinned');

insert into private.case_rubrics (case_id, rubric_version, criteria) values
  ('7a020000-0000-4000-8000-000000000007', 102, '[{"id":"replacement"}]');
update public.submissions set review_claimed_at = now() - interval '2 minutes'
  where id = '7c040000-0000-4000-8000-000000000001';
select ok(
  (select set_config('joblab.previous_review_claim', review_claim::text, true) is not null
   from public.submissions where id = '7c040000-0000-4000-8000-000000000001'),
  'remember the expired claim');
select ok(not public.finish_submission_review(
  '7c040000-0000-4000-8000-000000000001', current_setting('joblab.previous_review_claim')::uuid,
  null, null, null, null), 'an expired worker cannot finish before another worker claims');
select is(
  public.claim_submission_review('7c040000-0000-4000-8000-000000000001', '7c000000-0000-4000-8000-000000000001')
    #>> '{rubric,criteria,0,id}',
  'test', 'expired claims are retried with their original rubric');
select ok(not public.finish_submission_review(
  '7c040000-0000-4000-8000-000000000001', current_setting('joblab.previous_review_claim')::uuid, null, null, null, null),
  'an expired worker cannot overwrite a newer claim');
select ok(public.finish_submission_review(
  '7c040000-0000-4000-8000-000000000001',
  (select review_claim from public.submissions where id = '7c040000-0000-4000-8000-000000000001'), null, null, null, null),
  'a failed attempt releases the active lease');
select results_eq(
  $$select status, answer, rubric_version from public.submissions where id = '7c040000-0000-4000-8000-000000000001'$$,
  $$values ('failed'::text, 'Answer'::text, 101)$$, 'a failed attempt preserves the answer and rubric version');
select is(
  public.claim_submission_review('7c040000-0000-4000-8000-000000000001', '7c000000-0000-4000-8000-000000000001')->>'status',
  'claimed', 'a failed submission can be retried');
select ok(public.finish_submission_review(
  '7c040000-0000-4000-8000-000000000001',
  (select review_claim from public.submissions where id = '7c040000-0000-4000-8000-000000000001'),
  '{"criteria":[]}', 'provider', 'model', 100),
  'a completed review is saved using the current claim');

select is(
  public.claim_submission_review('7c040000-0000-4000-8000-000000000001', '7c000000-0000-4000-8000-000000000001'),
  '{"status":"ready","review":{"criteria":[]},"provider":"provider","model":"model","rubric_version":101,"duration_ms":100}'::jsonb,
  'a ready request returns the original review and metadata');
select is(
  public.claim_submission_review('7c040000-0000-4000-8000-000000000001', '7c000000-0000-4000-8000-000000000002')->>'status',
  'missing', 'a second user cannot read a ready review through the claim RPC');

select * from finish();
rollback;
