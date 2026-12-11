begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);

select is(
  (select count(*) from public.cases where id::text like '7b020000-%' and source_kind = 'company'),
  9::bigint,
  'migration adds nine distinct company cases'
);
select is(
  (select count(distinct company_id) from public.cases where id::text like '7b020000-%'),
  6::bigint,
  'the imported cases belong to six companies'
);

create function pg_temp.validate_scenario(changes jsonb, submit boolean)
returns void language sql as $$
  select private.validate_answer_snapshot(
    '7b020000-0000-4000-8000-000000000006', null, 'Scenario',
    jsonb_build_object('version', 1, 'kind', 'unit-economics', 'fields',
      '{"leadCost":"1","budget":"396","averageCheck":"3000","unitCost":"900","qualified":"40","meeting":"60","closed":"70","exchangeRate":"87,45","rationale":"Scenario"}'::jsonb || changes
    ), null, submit
  );
$$;

select lives_ok(
  $$select pg_temp.validate_scenario('{}', true)$$, 'server accepts an answer with a decimal comma'
);
select lives_ok(
  $$select pg_temp.validate_scenario('{"budget":""}', false)$$, 'an incomplete scenario can be saved as a draft'
);
select throws_ok(
  $$select pg_temp.validate_scenario('{"qualified":"101"}', true)$$,
  '22023', null, 'server rejects a conversion above 100 percent'
);
select throws_ok(
  $$select pg_temp.validate_scenario('{"exchangeRate":"0"}', true)$$,
  '22023', null, 'server rejects a zero exchange rate'
);

select * from finish();
rollback;
