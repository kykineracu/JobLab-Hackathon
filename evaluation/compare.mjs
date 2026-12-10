import { readFile } from 'node:fs/promises'
import { validateReview } from '../supabase/functions/review-submission/review.ts'
import { isReviewModel } from '../supabase/functions/review-submission/models.ts'

const [path, notesPath, ...extra] = process.argv.slice(2)
const usage = 'Использование: npm run evaluation:compare -- отчёт.json [экспертиза.json]'
const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'))

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function compareModel({ model, results }, samples, notes) {
  if (!isReviewModel(model) || !Array.isArray(results)) throw new Error('Неверная запись модели')
  const seen = new Set()
  const durations = []
  let exact = 0
  let deviation = 0
  let quotes = 0
  let quoteIssues = 0
  let nextSteps = 0
  let assessed = 0
  let invalid = 0

  console.log('\n' + model)
  for (const result of results) {
    const sample = samples.get(result?.sampleId)
    if (!sample || seen.has(result.sampleId)) {
      console.log('  Неизвестный или повторный sampleId')
      invalid++
      continue
    }
    seen.add(sample.id)
    if (result.error) {
      console.log('  ' + sample.id + ' — нет разбора' + (result.httpStatus ? ' (HTTP ' + result.httpStatus + ')' : ''))
      invalid++
      continue
    }
    const expected = sample.expectedScores
    let review
    try {
      review = validateReview(result.review, Object.keys(expected), sample.answer)
      if (!Number.isInteger(result.durationMs) || result.durationMs < 0) throw new Error('Invalid duration')
    } catch {
      console.log('  ' + sample.id + ' — ошибка формата, цитаты или длительности')
      invalid++
      continue
    }
    durations.push(result.durationMs)
    let matched = 0
    const differences = []
    for (const { id, score, evidence } of review.criteria) {
      if (evidence !== null) quotes++
      if (score === expected[id]) matched++
      else differences.push(id + ' ' + score + '/' + expected[id])
      deviation += Math.abs(score - expected[id])
    }
    exact += matched
    const assessment = notes?.[model]?.[sample.id]
    let qualitative = ''
    if (typeof assessment?.quotesSupportComments === 'boolean' && typeof assessment?.nextStepActionable === 'boolean') {
      assessed++
      if (!assessment.quotesSupportComments) quoteIssues++
      if (assessment.nextStepActionable) nextSteps++
      qualitative = ', цитаты ' + (assessment.quotesSupportComments ? 'подтверждают комментарии' : 'подтверждают комментарии частично') +
        ', следующий шаг ' + (assessment.nextStepActionable ? 'конкретен' : 'неконкретен или некорректен')
    }
    console.log('  ' + sample.id + ' — ' + matched + '/4' +
      (differences.length ? ' (' + differences.join(', ') + ')' : '') + qualitative)
  }
  const missing = [...samples.keys()].filter((id) => !seen.has(id))
  if (missing.length) console.log('  Отсутствуют ' + missing.join(', '))
  const valid = durations.length
  const duration = valid ? median(durations) : null
  console.log('  Валидных разборов ' + valid + '/' + samples.size + ', совпадений ' + exact + '/' +
    (samples.size * 4) + ', сумма отклонений по валидным ' + deviation)
  console.log('  Дословных цитат в валидных разборах ' + quotes +
    (duration === null ? '' : ', медиана ' + duration + ' мс'))
  if (assessed) console.log('  Конкретных следующих шагов ' + nextSteps + '/' + assessed +
    ', разборов с неполным обоснованием цитатами ' + quoteIssues)
  return { model, valid, assessed, exact, nextSteps, deviation, duration, eligible: valid === samples.size && invalid === 0 }
}

try {
  if (!path || extra.length) throw new Error(usage)
  const fixtures = await readJson(new URL('./fixtures.json', import.meta.url))
  const report = await readJson(path)
  const notes = notesPath ? await readJson(notesPath) : null
  if (report.rubricVersion !== fixtures.rubricVersion || !Array.isArray(report.models) ||
      report.models.length !== 2 || new Set(report.models.map(({ model }) => model)).size !== 2) {
    throw new Error('Ожидается отчёт двух моделей одной версии рубрики')
  }

  const samples = new Map(fixtures.samples.map((sample) => [sample.id, sample]))
  const summaries = report.models.map((model) => compareModel(model, samples, notes))
  const eligible = summaries.filter((model) => model.eligible)
  const rank = (a, b) => b.exact - a.exact || b.nextSteps - a.nextSteps ||
    a.deviation - b.deviation || a.duration - b.duration
  if (!eligible.length) {
    console.log('\nНи одна модель не вернула полный валидный набор.')
  } else if (eligible.some(({ valid, assessed }) => valid !== assessed)) {
    console.log('\nДля выбора основной модели нужна экспертиза цитат и следующих шагов.')
  } else if (eligible.length === 2 && rank(eligible[0], eligible[1]) === 0) {
    console.log('\nНичья. Сохраните текущий порядок моделей, если он задан.')
  } else {
    eligible.sort(rank)
    console.log('\nОсновная модель — ' + eligible[0].model)
  }

  if (eligible.length !== summaries.length || eligible.some(({ valid, assessed }) => valid !== assessed)) process.exitCode = 1
} catch (error) {
  console.error('Ошибка — ' + error.message)
  process.exitCode = 2
}
