import { readFile } from 'node:fs/promises'

const cases = JSON.parse(await readFile(new URL('../src/company-cases.json', import.meta.url), 'utf8'))
const source = new URL('./company-rubrics.json', import.meta.url)
const rubrics = JSON.parse(await readFile(source, 'utf8'))
const sql = (value) => "'" + value.replaceAll("'", "''") + "'"
const hasText = (value) => typeof value === 'string' && Boolean(value.trim())
const bySlug = new Map(rubrics.map((rubric) => [rubric.slug, rubric]))

if (rubrics.length !== cases.length || bySlug.size !== cases.length || cases.some(({ slug }) => !bySlug.has(slug))) {
  throw new Error('Закрытый файл должен содержать ровно одну рубрику на каждый кейс компании')
}

const inserts = cases.map(({ id, slug }) => {
  const { criteria, notes } = bySlug.get(slug)
  if (!hasText(notes) || !Array.isArray(criteria) || !criteria.length ||
    new Set(criteria.map((criterion) => criterion.id)).size !== criteria.length ||
    criteria.some((criterion) => !/^[a-z][a-z_]+$/.test(criterion.id) ||
      ![0, 1, 2].every((score) => hasText(criterion.levels?.[score])))) {
    throw new Error('Некорректная рубрика: ' + slug)
  }
  const criteriaSql = sql(JSON.stringify(criteria))
  const notesSql = sql(notes)
  const caseId = sql(id)
  return `
  perform 1 from public.cases where id = ${caseId} and slug = ${sql(slug)} and source_kind = 'company' for update;
  if not found then raise exception 'Company case missing: %', ${sql(slug)}; end if;
  insert into private.case_rubrics (case_id, rubric_version, criteria, grading_notes)
  values (${caseId}, 1, ${criteriaSql}, ${notesSql})
  on conflict (case_id, rubric_version) do nothing;
  if not exists (
    select 1 from private.case_rubrics where case_id = ${caseId} and rubric_version = 1
      and criteria = ${criteriaSql}::jsonb and grading_notes = ${notesSql}
  ) then raise exception 'Existing rubric version differs: %', ${sql(slug)}; end if;`
})

const ids = cases.map(({ id }) => sql(id)).join(', ')
process.stdout.write(`begin;
do $company_rubrics$
begin${inserts.join('\n')}
  update public.cases
  set published_at = coalesce(published_at, now()), ai_review_enabled = true
  where id in (${ids});
end;
$company_rubrics$;
commit;
`)
