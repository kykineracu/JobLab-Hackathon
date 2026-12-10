begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(15);

insert into auth.users (id, email) values
  ('7e000000-0000-4000-8000-000000000001', 'pilot-answer-student@example.invalid'),
  ('7e000000-0000-4000-8000-000000000002', 'pilot-answer-peer@example.invalid');

set local role authenticated;
set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000001';

do $$
begin
  perform set_config('joblab.test.case', (select id::text from public.cases where slug = 'delivery-fee-js'), true);
  perform set_config('joblab.test.code',
    '{"version":1,"kind":"code","fields":{"source":"  return 150;","call1":"fee(1000,2)","expected1":"150","call2":"fee(3000,4)","expected2":"0"}}', true);
end;
$$;

select throws_ok($$select public.submit_answer(current_setting('joblab.test.case')::uuid,
  'Unstructured code', auth.uid(), gen_random_uuid())$$,
  '22023', 'A structured answer is required', 'legacy submit cannot bypass a case format');

select is(public.save_draft_snapshot(current_setting('joblab.test.case')::uuid, '  return 150;', auth.uid(),
  null, current_setting('joblab.test.code')::jsonb, null) #>> '{draft,structured,fields,source}',
  '  return 150;', 'save preserves the code and its leading whitespace');
select is(public.save_draft_snapshot(current_setting('joblab.test.case')::uuid, '  return 150;', auth.uid(),
  null, current_setting('joblab.test.code')::jsonb, null) ->> 'saved', 'true', 'identical initial save can be retried');
select is(public.save_draft_snapshot(current_setting('joblab.test.case')::uuid, 'Other code', auth.uid(),
  null, current_setting('joblab.test.code')::jsonb, null) ->> 'saved', 'false', 'stale tab gets a conflict');

select throws_ok($$select public.submit_answer_snapshot(current_setting('joblab.test.case')::uuid, '  return 150;',
  auth.uid(), gen_random_uuid(), current_setting('joblab.test.code')::jsonb, null, 4)$$,
  '40001', 'Draft changed before submission', 'submit checks draft version atomically');

do $$
begin
  perform set_config('joblab.test.request', gen_random_uuid()::text, true);
  perform set_config('joblab.test.first', public.submit_answer_snapshot(current_setting('joblab.test.case')::uuid,
    '  return 150;', auth.uid(), current_setting('joblab.test.request')::uuid,
    current_setting('joblab.test.code')::jsonb, null, 1)::text, true);
end;
$$;

select is((select structured #>> '{fields,source}' from public.submissions where id = current_setting('joblab.test.first')::uuid),
  '  return 150;', 'the submission stores the structured snapshot');
select is(public.submit_answer_snapshot(current_setting('joblab.test.case')::uuid,
  '  return 150;', auth.uid(), current_setting('joblab.test.request')::uuid,
  current_setting('joblab.test.code')::jsonb, null, 1)::text,
  current_setting('joblab.test.first'), 'same request and snapshot returns the original receipt');
select throws_ok($$select public.submit_answer_snapshot(current_setting('joblab.test.case')::uuid,
  'Different code', auth.uid(), current_setting('joblab.test.request')::uuid,
  current_setting('joblab.test.code')::jsonb, null, 1)$$,
  '22023', 'Request ID already belongs to a different answer', 'same request ID cannot be used with other content');

select is(public.save_draft_snapshot(current_setting('joblab.test.case')::uuid, '  return 150;', auth.uid(),
  1, current_setting('joblab.test.code')::jsonb, current_setting('joblab.test.first')::uuid) #>> '{draft,previousSubmissionId}',
  current_setting('joblab.test.first'), 'the revision draft copies the earlier submission link');
select isnt(public.submit_answer_snapshot(current_setting('joblab.test.case')::uuid,
  '  return 150;', auth.uid(), gen_random_uuid(), current_setting('joblab.test.code')::jsonb,
  current_setting('joblab.test.first')::uuid, 2)::text,
  current_setting('joblab.test.first'), 'revising creates a separate immutable attempt');
select is(public.case_activity(auth.uid()) #>> '{0,draft,structured,fields,expected1}', '150', 'catalog activity reads the user draft');
select throws_ok($$select public.save_draft_snapshot(current_setting('joblab.test.case')::uuid, 'Wrong schema', auth.uid(),
  2, '{"version":1,"kind":"ux","fields":{}}'::jsonb, null)$$,
  '22023', 'Invalid answer snapshot', 'case format is enforced by the server');

set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000002';
select throws_ok($$select public.save_draft_snapshot(current_setting('joblab.test.case')::uuid, 'Other student', auth.uid(),
  null, current_setting('joblab.test.code')::jsonb, current_setting('joblab.test.first')::uuid)$$,
  '42501', 'Previous submission is unavailable', 'student cannot attach a peer submission');
select is(public.case_activity('7e000000-0000-4000-8000-000000000001'), '[]'::jsonb, 'a student cannot read a peer catalog activity');

reset role;
select throws_ok($$update public.submissions set structured = null where id = current_setting('joblab.test.first')::uuid$$,
  '23514', 'The submitted answer is immutable', 'even a privileged review update cannot change the structured answer');

select * from finish();
rollback;
