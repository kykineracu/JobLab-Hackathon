begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

insert into auth.users (id,email) values
  ('7e000000-0000-4000-8000-000000000001','work-flow-student@example.invalid'),
  ('7e000000-0000-4000-8000-000000000002','work-flow-owner@example.invalid'),
  ('7e000000-0000-4000-8000-000000000003','work-flow-other@example.invalid'),
  ('7e000000-0000-4000-8000-000000000004','work-flow-candidate@example.invalid');
update public.profiles set role = 'company' where id in (
  '7e000000-0000-4000-8000-000000000002','7e000000-0000-4000-8000-000000000003'
);
insert into public.companies (id,name) values
  ('7e010000-0000-4000-8000-000000000001','Case Owner'),
  ('7e010000-0000-4000-8000-000000000002','Other Company');
insert into public.company_members (user_id,company_id) values
  ('7e000000-0000-4000-8000-000000000002','7e010000-0000-4000-8000-000000000001'),
  ('7e000000-0000-4000-8000-000000000003','7e010000-0000-4000-8000-000000000002');
insert into public.cases (id,company_id,slug,title,role,duration_minutes,brief,answer_instructions,published_at,ai_review_enabled)
values
  ('7e020000-0000-4000-8000-000000000001','7e010000-0000-4000-8000-000000000001','work-flow-ai','Case with AI','Analyst',20,'Brief','Write an answer',now(),true),
  ('7e020000-0000-4000-8000-000000000002','7e010000-0000-4000-8000-000000000001','work-flow-manual','Case without AI','Analyst',10,'Brief','Write an answer',now(),false),
  ('7e020000-0000-4000-8000-000000000003','7e010000-0000-4000-8000-000000000001','work-flow-draft','Unpublished case','Analyst',10,'Brief','Write an answer',null,false);

set local role authenticated;
set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000001';
select lives_ok($$select public.record_case_view('7e020000-0000-4000-8000-000000000001')$$, 'opening the case records one view');
select is(public.save_draft_snapshot('7e020000-0000-4000-8000-000000000001','My report',auth.uid(),null,null,null)->>'saved',
  'true','the student saves the editor snapshot');
select ok(set_config('joblab.test.work_flow_ai',public.submit_answer_snapshot(
  '7e020000-0000-4000-8000-000000000001','My report',auth.uid(),'7e030000-0000-4000-8000-000000000001',null,null,1
)::text,true) is not null,'the student submits from the draft');
select throws_ok($$select public.set_work_access(auth.uid(),current_setting('joblab.test.work_flow_ai')::uuid,
  '7e010000-0000-4000-8000-000000000001',true,true)$$,'42501',null,'an AI submission cannot be shared while awaiting review');

reset role;
update public.submissions set status = 'ready',
  review = '{"criteria":[{"id":"comparison","score":3,"evidence":"My report","comment":"Good"}],"strength":null,"gap":"Gap","nextStep":"Next"}'
where id = current_setting('joblab.test.work_flow_ai')::uuid;

set local role authenticated;
select lives_ok($$select public.set_portfolio_sharing(auth.uid(),current_setting('joblab.test.work_flow_ai')::uuid,
  '7e010000-0000-4000-8000-000000000001',true)$$,'legacy sharing still grants the answer');
set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000002';
select is(public.company_case_works(auth.uid(),'7e010000-0000-4000-8000-000000000001','7e020000-0000-4000-8000-000000000001') #>> '{0,score}',
  null,'a legacy share hides the score');
select is(public.company_work_detail(auth.uid(),'7e010000-0000-4000-8000-000000000001','7e020000-0000-4000-8000-000000000001',
  current_setting('joblab.test.work_flow_ai')::uuid) #>> '{submission,review}',null,'a legacy share hides the review on the direct route');

set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000001';
select lives_ok($$select public.set_work_access(auth.uid(),current_setting('joblab.test.work_flow_ai')::uuid,
  '7e010000-0000-4000-8000-000000000001',true,true)$$,'the student explicitly shares the review');
select ok(set_config('joblab.test.work_flow_manual',public.submit_answer(
  '7e020000-0000-4000-8000-000000000002','Manual report',auth.uid(),'7e030000-0000-4000-8000-000000000002'
)::text,true) is not null,'the student submits a case without AI');
select lives_ok($$select public.set_work_access(auth.uid(),current_setting('joblab.test.work_flow_manual')::uuid,
  '7e010000-0000-4000-8000-000000000001',true,true)$$,'the student may share the case without AI immediately');
select is(public.catalog_counts()->>'7e020000-0000-4000-8000-000000000001','1','the catalog reports aggregate submissions');
select is(public.student_resume(auth.uid())->>'publicEnabled','false','the public resume starts disabled');

set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000002';
select is(public.company_case_works(auth.uid(),'7e010000-0000-4000-8000-000000000001','7e020000-0000-4000-8000-000000000001') #>> '{0,score,earned}',
  '3','the owner receives the real score after review consent');
select is(public.company_work_detail(auth.uid(),'7e010000-0000-4000-8000-000000000001','7e020000-0000-4000-8000-000000000001',
  current_setting('joblab.test.work_flow_ai')::uuid) #>> '{submission,review,gap}','Gap','the owner can open the read-only review');
select is((select item->>'openWorks' from jsonb_array_elements(public.company_dashboard(auth.uid()) #> '{0,cases}') item
  where item->>'slug' = 'work-flow-ai'),'1','the case counter matches the employer list');
select is((select item->>'views' from jsonb_array_elements(public.company_dashboard(auth.uid()) #> '{0,cases}') item
  where item->>'slug' = 'work-flow-ai'),'1','the employer sees the student view count');
select is(public.company_case_works(auth.uid(),'7e010000-0000-4000-8000-000000000001','7e020000-0000-4000-8000-000000000002') #>> '{0,hasReview}',
  'false','a shared submission without AI has no review');
select is(public.company_case(auth.uid(),'7e010000-0000-4000-8000-000000000001','7e020000-0000-4000-8000-000000000003',false)->>'title',
  'Unpublished case','the owner can preview a draft');
select throws_ok($$select public.submit_answer('7e020000-0000-4000-8000-000000000001','Company answer',auth.uid(),
  '7e030000-0000-4000-8000-000000000003')$$,'42501',null,'the company cannot submit an answer');
select lives_ok($$select public.save_company_case(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  '7e020000-0000-4000-8000-000000000001','{"acceptingSubmissions":false}')$$,'the company can close intake');

set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000001';
select throws_ok($$select public.submit_answer('7e020000-0000-4000-8000-000000000001','After closure',auth.uid(),
  '7e030000-0000-4000-8000-000000000004')$$,'42501','Case is closed for submissions','server rejects a new submission after closure');
select is(public.submit_answer_snapshot('7e020000-0000-4000-8000-000000000001','My report',auth.uid(),
  '7e030000-0000-4000-8000-000000000001',null,null,1)::text,current_setting('joblab.test.work_flow_ai'),'a retry keeps the existing receipt after closure');

set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000003';
select is(public.company_case_works(auth.uid(),'7e010000-0000-4000-8000-000000000001','7e020000-0000-4000-8000-000000000001'),
  '[]'::jsonb,'another company cannot list the work');
select is(public.company_work_detail(auth.uid(),'7e010000-0000-4000-8000-000000000001','7e020000-0000-4000-8000-000000000001',
  current_setting('joblab.test.work_flow_ai')::uuid),null,'another company cannot open the direct review');

set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000004';
select ok(set_config('joblab.test.resume_token',public.save_student_resume(auth.uid(),
  '{"displayName":"Candidate","direction":"Design","openToInternship":true,"city":"Bishkek","about":"Hello",
    "institution":"","program":"","graduation":"","links":[{"kind":"website","url":"https://example.test"}],
    "manualSkills":["Layout"],"showLinksToCompanies":false,"publicEnabled":true}') ->> 'publicToken',true) is not null,
  'the student enables a public resume');
set local role anon;
select is(public.public_resume(current_setting('joblab.test.resume_token')::uuid)->>'displayName','Candidate','anonymous readers can open an enabled resume');
select ok(not (public.public_resume(current_setting('joblab.test.resume_token')::uuid) ? 'email'),'a public resume has no account email');

set local role authenticated;
set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000002';
select is((select item->'links' from jsonb_array_elements(public.company_candidates(auth.uid(),
  '7e010000-0000-4000-8000-000000000001')) item where item->>'id' = '7e000000-0000-4000-8000-000000000004'),
  '[]'::jsonb,'an opted-in student with no submissions appears in the pool with links hidden');
select lives_ok($$select public.set_candidate_favorite(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  '7e000000-0000-4000-8000-000000000004',true)$$,'the employer can save a candidate');
select is((select item->>'favorite' from jsonb_array_elements(public.company_candidates(auth.uid(),
  '7e010000-0000-4000-8000-000000000001')) item where item->>'id' = '7e000000-0000-4000-8000-000000000004'),
  'true','the shortlist flag persists');
select ok(set_config('joblab.test.pool_invitation',public.send_candidate_invitation(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  '7e000000-0000-4000-8000-000000000004','internship')::text,true) is not null,'the company sends a candidate invitation');
select is(public.send_candidate_invitation(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  '7e000000-0000-4000-8000-000000000004','internship')::text,current_setting('joblab.test.pool_invitation'),'retrying an invitation is idempotent');

set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000004';
select is(public.student_invitations(auth.uid()) #>> '{0,companyName}','Case Owner','the student sees the invitation without a case');
select is(public.student_invitation_company(auth.uid(),current_setting('joblab.test.pool_invitation')::uuid),
  null::jsonb,'the invitation profile is unavailable before acceptance');
select is(public.respond_work_invitation(auth.uid(),current_setting('joblab.test.pool_invitation')::uuid,'accepted'),'accepted','the student can respond');
select lives_ok($$select public.save_student_resume(auth.uid(),public.student_resume(auth.uid())
  || '{"publicEnabled":false,"openToInternship":false}'::jsonb)$$,'the student can disable both visibility channels');
set local role anon;
select is(public.public_resume(current_setting('joblab.test.resume_token')::uuid),null,'turning off the link hides the resume');

set local role authenticated;
set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000001';
select lives_ok($$select public.set_work_access(auth.uid(),current_setting('joblab.test.work_flow_ai')::uuid,
  '7e010000-0000-4000-8000-000000000001',false,false)$$,'the student revokes access');
set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000002';
select is(public.company_case_works(auth.uid(),'7e010000-0000-4000-8000-000000000001','7e020000-0000-4000-8000-000000000001'),
  '[]'::jsonb,'revocation removes the work from the list');
select is((select item->>'openWorks' from jsonb_array_elements(public.company_dashboard(auth.uid()) #> '{0,cases}') item
  where item->>'slug' = 'work-flow-ai'),'0','revocation updates the counter');
select is(public.company_work_detail(auth.uid(),'7e010000-0000-4000-8000-000000000001','7e020000-0000-4000-8000-000000000001',
  current_setting('joblab.test.work_flow_ai')::uuid),null,'revocation invalidates the direct link');
select is(public.company_invitations(auth.uid()) #>> '{0,status}','accepted','the company sees the response');
select is_empty($$select item from jsonb_array_elements(public.company_candidates(auth.uid(),
  '7e010000-0000-4000-8000-000000000001')) item where item->>'id' = '7e000000-0000-4000-8000-000000000004'$$,
  'an opted-out favorite disappears from employer views');
set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000001';
update public.profiles set open_to_internship = true, display_name = 'Portfolio Candidate' where id = auth.uid();
select lives_ok($$select public.set_work_access(auth.uid(),current_setting('joblab.test.work_flow_ai')::uuid,
  '7e010000-0000-4000-8000-000000000001',true,true)$$,'student can share a previously revoked work again');

set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000002';
select is(jsonb_array_length(public.company_candidate(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  '7e000000-0000-4000-8000-000000000001')->'sharedWorks'),2,'candidate profile lists both explicitly shared works for their owner');
select is(jsonb_array_length(public.company_candidate(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  '7e000000-0000-4000-8000-000000000001')->'activity'),2,'candidate profile lists published cases with submissions');
select ok(set_config('joblab.test.cancellable_invitation',public.send_candidate_invitation(auth.uid(),
  '7e010000-0000-4000-8000-000000000001','7e000000-0000-4000-8000-000000000001','internship')::text,true) is not null,
  'the company sends an invitation that can be cancelled');

set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000003';
select is(public.company_candidate(auth.uid(),'7e010000-0000-4000-8000-000000000002',
  '7e000000-0000-4000-8000-000000000001')->'sharedWorks','[]'::jsonb,'another company sees the candidate but receives no shared works');
select is(jsonb_array_length(public.company_candidate(auth.uid(),'7e010000-0000-4000-8000-000000000002',
  '7e000000-0000-4000-8000-000000000001')->'activity'),2,'another company can see activity titles from the public catalog');
select ok(not ((public.company_candidate(auth.uid(),'7e010000-0000-4000-8000-000000000002',
  '7e000000-0000-4000-8000-000000000001') #> '{activity,0}') ?| array['answer','score','review','submissionId']),
  'activity titles reveal no private submission fields');
select throws_ok($$select public.cancel_company_invitation(auth.uid(),'7e010000-0000-4000-8000-000000000002',
  current_setting('joblab.test.cancellable_invitation')::uuid)$$,'42501',null,'another company cannot cancel the invitation');
select is(public.remove_cancelled_company_invitation(auth.uid(),'7e010000-0000-4000-8000-000000000002',
  current_setting('joblab.test.cancellable_invitation')::uuid),false,'another company cannot remove the invitation');
select throws_ok($$select public.remove_cancelled_company_invitation(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  current_setting('joblab.test.cancellable_invitation')::uuid)$$,'42501',null,'removal requires membership in the sending company');

set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000002';
select is(public.remove_cancelled_company_invitation(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  current_setting('joblab.test.cancellable_invitation')::uuid),false,'a pending invitation cannot be removed');
select is(public.cancel_company_invitation(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  current_setting('joblab.test.cancellable_invitation')::uuid),'cancelled','the sender can cancel a pending invitation');
select is(public.cancel_company_invitation(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  current_setting('joblab.test.cancellable_invitation')::uuid),'cancelled','retrying cancellation is idempotent');
select is(public.remove_cancelled_company_invitation(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  current_setting('joblab.test.cancellable_invitation')::uuid),true,'the sender can remove a cancelled invitation');
select is(public.remove_cancelled_company_invitation(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  current_setting('joblab.test.cancellable_invitation')::uuid),true,'retrying removal is idempotent');
select ok(not exists (
  select 1 from jsonb_array_elements(public.company_invitations(auth.uid())) i
  where i->>'id' = current_setting('joblab.test.cancellable_invitation')
),'the removed invitation no longer appears in the company list');

set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000001';
select is(public.student_invitations(auth.uid()) #>> '{0,status}','cancelled','the recipient sees the cancellation');
select is(public.respond_work_invitation(auth.uid(),current_setting('joblab.test.cancellable_invitation')::uuid,
  'accepted'),'cancelled','a stale accept action cannot revive a cancelled invitation');

set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000002';
select isnt(public.send_candidate_invitation(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  '7e000000-0000-4000-8000-000000000001','interview')::text,current_setting('joblab.test.cancellable_invitation'),
  'the employer can send a new invitation while preserving the cancellation history');
select is(public.cancel_company_invitation(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  current_setting('joblab.test.pool_invitation')::uuid),'accepted','the sender cannot undo an invitation already accepted');
select set_config('joblab.test.company_contact_fields',
  '{"name":"Case Owner","logo":null,"industry":"Technology","description":"A company profile","city":"Bishkek",
    "website":"https://company.example.invalid","contactName":"Recruiting","contactEmail":"hr@example.invalid",
    "contactPhone":"+996 000 000 000"}',true);
select lives_ok($$select public.save_company_profile(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  current_setting('joblab.test.company_contact_fields')::jsonb)$$,'the company can save a private contact');
select is(public.company_dashboard(auth.uid()) #>> '{0,shareContactsWithInvitees}','false',
  'company contact sharing is disabled by default');
set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000004';
select is(public.student_invitation_company(auth.uid(),current_setting('joblab.test.pool_invitation')::uuid)->>'website',
  'https://company.example.invalid','the recipient can open the company website after accepting');
select is(public.student_invitation_company(auth.uid(),current_setting('joblab.test.pool_invitation')::uuid)->'contact',
  'null'::jsonb,'existing private contact details stay private');
set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000002';
select lives_ok($$select public.save_company_profile(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  current_setting('joblab.test.company_contact_fields')::jsonb || '{"shareContactsWithInvitees":true}'::jsonb)$$,
  'a company member can enable contact sharing');
select is(public.company_dashboard(auth.uid()) #>> '{0,shareContactsWithInvitees}','true','the company can read its choice');
set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000004';
select is(public.student_invitation_company(auth.uid(),current_setting('joblab.test.pool_invitation')::uuid) #>> '{contact,email}',
  'hr@example.invalid','the accepted recipient can read the opted-in email');
select is(public.student_invitation_company(auth.uid(),current_setting('joblab.test.pool_invitation')::uuid) #>> '{contact,phone}',
  '+996 000 000 000','the accepted recipient can read the opted-in phone');
set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000001';
select is(public.student_invitation_company('7e000000-0000-4000-8000-000000000004',
  current_setting('joblab.test.pool_invitation')::uuid),null::jsonb,'another student cannot access the accepted invitation');
select is(public.student_invitation_company(auth.uid(),current_setting('joblab.test.cancellable_invitation')::uuid),
  null::jsonb,'a cancelled invitation does not expose contacts even after company opt-in');
set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000002';
select lives_ok($$select public.save_company_profile(auth.uid(),'7e010000-0000-4000-8000-000000000001',
  current_setting('joblab.test.company_contact_fields')::jsonb || '{"shareContactsWithInvitees":false}'::jsonb)$$,
  'the company can withdraw its consent');
set local request.jwt.claim.sub = '7e000000-0000-4000-8000-000000000004';
select is(public.student_invitation_company(auth.uid(),current_setting('joblab.test.pool_invitation')::uuid)->'contact',
  'null'::jsonb,'withdrawing consent hides the contact from the same recipient');
select * from finish();
rollback;
