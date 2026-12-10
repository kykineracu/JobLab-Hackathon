import { readFile } from 'node:fs/promises'
import process from 'node:process'

const source = new URL('../JobLab_kriterii_i_primery.md', import.meta.url)
const sql = (value) => "'" + value.replaceAll("'", "''") + "'"

function section(document, start, end) {
  const from = document.indexOf(start)
  const to = end === undefined ? document.length : document.indexOf(end, from + start.length)
  if (from === -1 || to === -1) throw new Error('В документе отсутствует раздел: ' + start)
  return document.slice(from + start.length, to).trim()
}

function parseRubric(content, ids) {
  const criteria = [...content.matchAll(/^\| `([a-z_]+)` \| (.+?) \| (.+?) \| (.+?) \|$/gm)]
    .map(([, id, zero, one, two]) => ({ id, levels: { 0: zero, 1: one, 2: two } }))
  if (criteria.map(({ id }) => id).join(',') !== ids.join(',')) {
    throw new Error('ID или порядок критериев отличаются от рубрики версии 1')
  }
  return criteria
}

try {
  const document = (await readFile(source, 'utf8')).replaceAll('\r\n', '\n')
  const marketing = section(document, '### Закрытые материалы: кейс 1', '## Кейс 2.')
  const delivery = section(document, '### Закрытые материалы: кейс 2', '## Контроль качества')
  const marketingExamples = [...marketing.matchAll(/^\*\*Пример сильного[^\n]+$/gm)].map(([text]) => text)
  if (marketingExamples.length !== 2) throw new Error('Ожидаются два экспертных примера по маркетингу')

  const rubrics = [
    {
      slug: 'mobile-checkout-funnel',
      criteria: parseRubric(marketing, ['funnel_math', 'prioritization', 'hypothesis', 'validation']),
      examples: marketingExamples,
      notes: section(marketing, '**Расчёты для проверки:**', '**Критерии; максимум 8 баллов.**'),
    },
    {
      slug: 'delivery-fee-js',
      criteria: parseRubric(delivery, ['input_validation', 'free_threshold', 'weight_pricing', 'examples']),
      examples: [section(delivery, '\x60\x60\x60javascript', '\x60\x60\x60')],
      notes: [
        section(delivery, '\x60\x60\x60\n\n', '**Критерии; максимум 8 баллов.**'),
        section(delivery, '**Набор проверок для разработчика**'),
        section(document, '**Техническое ограничение чисел JS.**', '## Источники'),
      ].map((note, index) => ['', 'Набор проверок ', 'Техническое ограничение чисел JS. '][index] + note).join('\n\n'),
    },
  ]

  const statements = rubrics.map(({ slug, criteria, examples, notes }) => `
  select id into strict v_case_id from public.cases where slug = ${sql(slug)} and ai_review_enabled;
  insert into private.case_rubrics (case_id, rubric_version, criteria, expert_examples, grading_notes)
  values (v_case_id, 1, ${sql(JSON.stringify(criteria))}, ${sql(JSON.stringify(examples))}, ${sql(notes)})
  on conflict (case_id, rubric_version) do nothing;
  if not exists (
    select 1 from private.case_rubrics where case_id = v_case_id and rubric_version = 1
      and criteria = ${sql(JSON.stringify(criteria))}::jsonb
      and expert_examples = ${sql(JSON.stringify(examples))}::jsonb
      and grading_notes = ${sql(notes)}
  ) then
    raise exception 'Existing rubric version differs for %', ${sql(slug)};
  end if;`)
  process.stdout.write(`do $import$
declare
  v_case_id uuid;
begin${statements.join('\n')}
end;
$import$;\n`)
} catch (error) {
  console.error('Не удалось подготовить закрытые рубрики:', error.message)
  process.exitCode = 1
}
