import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { setTimeout } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import { reviewModels } from '../supabase/functions/review-submission/models.ts'

const samplesUrl = new URL('./fixtures.json', import.meta.url)
const resultDirectory = new URL('./results/', import.meta.url)
const categories = ['strong', 'partial', 'incorrect', 'strong_alternative']

function checkFixtures(fixtures) {
  const { samples, cases } = fixtures
  if (fixtures.schemaVersion !== 1 || fixtures.rubricVersion !== 1 ||
      !Array.isArray(samples) || samples.length !== 8 || !Array.isArray(cases) || cases.length !== 2 ||
      new Set(cases.map(({ slug }) => slug)).size !== 2 ||
      new Set(samples.map(({ id }) => id)).size !== samples.length) {
    throw new Error('Ожидаются восемь разных ответов для двух кейсов рубрики версии 1')
  }

  for (const { slug, criteriaIds } of cases) {
    const entries = samples.filter((sample) => sample.caseSlug === slug)
    if (entries.length !== 4 || !categories.every((category) => entries.some((sample) => sample.category === category)) ||
        criteriaIds.length !== 4 || new Set(criteriaIds).size !== 4) {
      throw new Error('Неверный набор категорий или критериев кейса ' + slug)
    }

    for (const { id, answer, expectedScores } of entries) {
      if (typeof answer !== 'string' || !answer.trim() || !expectedScores ||
          Object.keys(expectedScores).length !== 4 ||
          !criteriaIds.every((criterion) => [0, 1, 2].includes(expectedScores[criterion]))) {
        throw new Error('Неверная разметка ответа ' + id)
      }
    }
  }
}

async function collect(client, userId, caseId, sample, model, rubricVersion, previousId) {
  let submissionId = previousId
  if (submissionId) {
    const { data, error } = await client.from('submissions').select('answer, case_id, rubric_version')
      .eq('id', submissionId).single()
    if (error || !data || data.answer !== sample.answer || data.case_id !== caseId ||
        (data.rubric_version !== null && data.rubric_version !== rubricVersion)) {
      return { submissionId, error: 'resume_mismatch' }
    }
  } else {
    const { data, error } = await client.rpc('submit_answer', {
      p_case_id: caseId,
      p_expected_user_id: userId,
      p_request_id: randomUUID(),
      p_answer: sample.answer,
    })
    if (error || typeof data !== 'string') return { error: 'submit' }
    submissionId = data
  }

  const invoke = () => client.functions.invoke('review-submission', {
    body: { submission_id: submissionId, evaluation_model: model },
  })
  let response = await invoke()
  if (response.error?.context?.status === 429) {
    const header = response.error.context.headers.get('Retry-After')
    const wait = header && /^\d+$/.test(header) ? Number(header) * 1000
      : header ? Date.parse(header) - Date.now() : 30_000
    if (Number.isFinite(wait) && wait <= 60_000) {
      await setTimeout(Math.max(3_100, wait))
      response = await invoke()
    }
  }
  const { data, error: invokeError } = response
  const { data: saved, error: readError } = await client.from('submissions')
    .select('answer, status, review, rubric_version, review_model, review_provider, review_duration_ms')
    .eq('id', submissionId).single()
  if (readError || !saved || saved.answer !== sample.answer) return { submissionId, error: 'storage' }
  if (invokeError) {
    return { submissionId, error: 'edge', httpStatus: invokeError.context?.status ?? null, savedStatus: saved.status }
  }
  if (data?.status !== 'ready' || saved.status !== 'ready' ||
      saved.review_model !== model || saved.rubric_version !== rubricVersion ||
      !saved.review || typeof saved.review_provider !== 'string' || !saved.review_provider.trim() ||
      !Number.isInteger(saved.review_duration_ms) || saved.review_duration_ms < 0 ||
      data.model !== saved.review_model || data.provider !== saved.review_provider ||
      data.rubric_version !== saved.rubric_version || data.duration_ms !== saved.review_duration_ms ||
      !isDeepStrictEqual(data.review, saved.review)) {
    return { submissionId, error: 'review_mismatch', savedStatus: saved.status }
  }
  return { submissionId, review: saved.review, provider: saved.review_provider, durationMs: saved.review_duration_ms }
}

async function run() {
  const [, , name, mode, ...extra] = process.argv
  if (extra.length || (mode !== undefined && mode !== '--resume') ||
      !/^[a-z0-9][a-z0-9_-]*(\.json)?$/i.test(name ?? '')) {
    throw new Error('Использование: npm run evaluation:run -- имя-прогона [--resume]')
  }
  const { JOBLAB_EVAL_URL: url, JOBLAB_EVAL_PUBLISHABLE_KEY: key,
    JOBLAB_EVAL_EMAIL: email, JOBLAB_EVAL_PASSWORD: password } = process.env
  if (!url || !key || !email || !password) {
    throw new Error('Задайте JOBLAB_EVAL_URL, JOBLAB_EVAL_PUBLISHABLE_KEY, JOBLAB_EVAL_EMAIL и JOBLAB_EVAL_PASSWORD')
  }
  const fixtures = JSON.parse(await readFile(samplesUrl, 'utf8'))
  checkFixtures(fixtures)

  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: auth, error: authError } = await client.auth.signInWithPassword({ email, password })
  if (authError || !auth.user) throw new Error('Вход тестового студента не удался')
  const slugs = fixtures.cases.map(({ slug }) => slug)
  const { data: cases, error: caseError } = await client.from('cases')
    .select('id, slug').in('slug', slugs).eq('ai_review_enabled', true)
  if (caseError || cases?.length !== slugs.length) throw new Error('Не удалось получить оба опубликованных кейса')
  const caseIds = new Map(cases.map(({ id, slug }) => [slug, id]))

  const file = name.endsWith('.json') ? name : name + '.json'
  const resultPath = new URL(file, resultDirectory)
  await mkdir(resultDirectory, { recursive: true, mode: 0o700 })
  const modelIds = Object.keys(reviewModels)
  const report = mode === '--resume'
    ? JSON.parse(await readFile(resultPath, 'utf8'))
    : { rubricVersion: fixtures.rubricVersion, models: modelIds.map((model) => ({ model, results: [] })) }
  const { models } = report
  if (report.rubricVersion !== fixtures.rubricVersion || models.length !== modelIds.length ||
      !modelIds.every((id) => models.some(({ model, results }) => model === id && Array.isArray(results)))) {
    throw new Error('Набор моделей или рубрика существующего отчёта отличаются')
  }
  const serialize = () => JSON.stringify(report, null, 2) + '\n'
  if (mode !== '--resume') await writeFile(resultPath, serialize(), { flag: 'wx', mode: 0o600 })
  const saveReport = async () => {
    const temporary = new URL('.' + file + '.' + randomUUID(), resultDirectory)
    try {
      await writeFile(temporary, serialize(), { flag: 'wx', mode: 0o600 })
      await rename(temporary, resultPath)
    } finally {
      await rm(temporary, { force: true })
    }
  }

  let failures = 0
  let nextStart = 0
  for (const [index, sample] of fixtures.samples.entries()) {
    // Alternate which model runs first to distribute any free-tier throttling.
    const ordered = index % 2 === 0 ? models : [...models].reverse()
    for (const { model, results } of ordered) {
      const previousIndex = results.findIndex(({ sampleId }) => sampleId === sample.id)
      const previous = results[previousIndex]
      if (previous && !previous.error) continue
      await setTimeout(Math.max(0, nextStart - Date.now()))
      nextStart = Date.now() + 3_100
      let result
      try {
        result = await collect(client, auth.user.id, caseIds.get(sample.caseSlug), sample, model,
          report.rubricVersion, previous?.submissionId)
      } catch {
        result = { error: 'request', submissionId: previous?.submissionId }
      }
      const entry = { sampleId: sample.id, ...result }
      if (previous) results[previousIndex] = entry
      else results.push(entry)
      if (result.error) failures++
      await saveReport()
      const label = result.error ? result.error + (result.httpStatus ? ' HTTP ' + result.httpStatus : '') : 'разбор сохранён'
      console.log(model + ' / ' + sample.id + ' — ' + label)
    }
  }
  console.log('Отчёт сохранён в evaluation/results/' + file)
  if (failures) process.exitCode = 1
}

try {
  await run()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
