/* global AbortSignal, Request, Response */
import assert from 'node:assert/strict'
import test from 'node:test'
import { reviewModels } from '../supabase/functions/review-submission/models.ts'

const [primary, fallback] = Object.keys(reviewModels)
const router = 'openrouter/free'
const submissionId = '11111111-1111-1111-1111-111111111111'
const userId = '22222222-2222-2222-2222-222222222222'
const answer = 'Дословная цитата'
const review = {
  criteria: [{ id: 'a', score: 2, evidence: answer, comment: 'Комментарий' }],
  strength: null,
  gap: 'Пробел',
  nextStep: 'Шаг',
}
const modelReview = { ...review, criteria: [{ ...review.criteria[0], evidence: 'e1' }] }
const reply = (body, status = 200, headers = {}) => Response.json(body, { status, headers })
const completion = (model, value = modelReview) => reply({
  model,
  provider: 'test-provider',
  choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) } }],
})

test('review-submission', async (t) => {
  const env = {
    SUPABASE_URL: 'https://joblab.test',
    SUPABASE_PUBLISHABLE_KEYS: '{"default":"public-test-key"}',
    SUPABASE_SECRET_KEYS: '{"default":"service-test-key"}',
    OPENROUTER_API_KEY: 'model-test-key',
    JOBLAB_REVIEW_PRIMARY_MODEL: primary,
    JOBLAB_REVIEW_FALLBACK_MODEL: fallback,
  }
  let handle
  globalThis.Deno = { env: { get: (key) => env[key] }, serve: (callback) => { handle = callback } }
  t.after(() => { delete globalThis.Deno })
  await import('../supabase/functions/review-submission/index.ts')

  const call = (body = { submission_id: submissionId }, token = 'Bearer test') =>
    handle(new Request('https://joblab.test/functions/v1/review-submission', {
      method: 'POST', headers: { Authorization: token }, body: JSON.stringify(body),
    }))

  function setup(ctx, provider, options = {}) {
    const state = { models: [], finishes: [], stages: [], logs: [], status: 'pending' }
    ctx.mock.method(console, 'warn', (value) => state.logs.push(JSON.parse(value)))
    ctx.mock.method(globalThis, 'fetch', async (url, init) => {
      if (url.endsWith('/auth/v1/user')) {
        state.stages.push('auth')
        return options.authStatus ? reply({}, options.authStatus) : reply({
          id: userId,
          email_confirmed_at: options.unconfirmed ? null : '2026-12-10T00:00:00Z',
        })
      }
      const args = JSON.parse(init.body)
      if (url.endsWith('/claim_submission_review')) {
        state.stages.push('claim')
        assert.deepEqual(args, { p_submission_id: submissionId, p_user_id: userId })
        if (options.missing) return reply({ status: 'missing' })
        if (state.status === 'ready') return reply(state.ready)
        state.status = 'processing'
        return reply({
          status: 'claimed', claim: 'claim', rubric_version: 1, answer: options.answer ?? answer, structured: options.structured,
          case: {}, rubric: { criteria: [{ id: 'a' }], notes: '' },
        })
      }
      if (url.endsWith('/finish_submission_review')) {
        state.stages.push('finish')
        state.finishes.push(args)
        assert.equal(args.p_submission_id, submissionId)
        assert.equal(args.p_claim, 'claim')
        state.status = args.p_review ? 'ready' : 'failed'
        state.ready = {
          status: 'ready', review: args.p_review, provider: args.p_provider, model: args.p_model,
          rubric_version: 1, duration_ms: args.p_duration_ms,
        }
        return reply(true)
      }
      assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions')
      assert.equal(args.provider.allow_fallbacks, args.model === router)
      assert.equal(Boolean(args.response_format), args.model === fallback || args.model === router)
      state.models.push(args.model)
      return provider(args.model, init.signal, args)
    })
    return state
  }

  await t.test('requires authenticated ownership and rejects invalid or conflicting input', async (ctx) => {
    const state = setup(ctx, () => assert.fail('no model call'), { missing: true })
    assert.equal((await call(undefined, '')).status, 401)
    assert.equal((await call({ submission_id: submissionId, submissionId: userId })).status, 400)
    assert.equal((await call()).status, 404)
    assert.deepEqual(state.stages, ['auth', 'claim'])
  })

  await t.test('rejects an invalid session and does not claim', async (ctx) => {
    const state = setup(ctx, () => assert.fail('no model call'), { authStatus: 401 })
    assert.equal((await call()).status, 401)
    assert.deepEqual(state.stages, ['auth'])
  })

  await t.test('uses fallback once on a 429 and returns the persisted result on repeat', async (ctx) => {
    const state = setup(ctx, (model) => model === primary ? reply({}, 429) : completion(model))
    const response = await call({ submissionId })
    assert.equal(response.status, 200)
    const saved = await response.json()
    assert.equal(saved.provider, 'test-provider')
    assert.equal(saved.model, fallback)
    assert.equal(saved.rubric_version, 1)
    assert.ok(Number.isInteger(saved.duration_ms))
    assert.deepEqual(saved.review, review)
    assert.deepEqual(await (await call()).json(), saved)
    assert.deepEqual(state.models, [primary, fallback])
    assert.equal(state.finishes.length, 1)
  })

  await t.test('uses the fallback on a transient provider failure and recalculates structured scenario totals', async (ctx) => {
    const fields = {
      leadCost: '1', budget: '396', averageCheck: '3000', unitCost: '900', qualified: '40',
      meeting: '60', closed: '70', exchangeRate: '87,45', rationale: answer,
    }
    const state = setup(ctx, (model, _signal, request) => {
      const { scenarioMetrics } = JSON.parse(request.messages[1].content)
      assert.equal(scenarioMetrics.revenueKgs, 201000)
      assert.equal(scenarioMetrics.profitKgs, 106069.8)
      const reviewWithoutEvidence = {
        ...modelReview, criteria: [{ ...modelReview.criteria[0], evidence: null }],
      }
      return model === primary ? reply({}, 503) : completion(model, reviewWithoutEvidence)
    }, { structured: { version: 1, kind: 'unit-economics', fields } })
    assert.equal((await call()).status, 200)
    assert.deepEqual(state.models, [primary, fallback])
    assert.equal(state.finishes.length, 1)
    assert.ok(state.logs.some(({ upstream_status }) => upstream_status === 503))
  })

  await t.test('times out while reading the body and supports retry after all models fail', async (ctx) => {
    const originalTimeout = AbortSignal.timeout
    let timeouts = 0
    ctx.mock.method(AbortSignal, 'timeout', (ms) => {
      if (ms === 16_000 && timeouts++ === 0) return AbortSignal.abort()
      return originalTimeout(ms)
    })
    const state = setup(ctx, (model, signal) => {
      if (signal.aborted) return { ok: true, headers: new Map(), json: () => signal.throwIfAborted() }
      if (model !== primary) return reply({}, 429, { 'Retry-After': '12' })
      return completion(model)
    })
    const failed = await call()
    assert.equal(failed.status, 429)
    assert.equal(failed.headers.get('Retry-After'), '12')
    assert.equal(state.status, 'failed')
    assert.deepEqual(state.finishes[0], {
      p_submission_id: submissionId, p_claim: 'claim', p_review: null,
      p_provider: null, p_model: null, p_duration_ms: null,
    })
    assert.ok(state.logs.some(({ code }) => code === 'timeout'))
    assert.equal(JSON.stringify(state.logs).includes(answer), false)
    assert.equal((await call()).status, 200)
    assert.deepEqual(state.models, [primary, fallback, router, primary])
  })

  await t.test('uses the free router after throttling and timeout and saves its selected model', async (ctx) => {
    const state = setup(ctx, (model) => {
      if (model === primary) return reply({}, 429)
      if (model === fallback) return reply({}, 504)
      return completion('provider/routed-model:free')
    })
    const response = await call()
    assert.equal(response.status, 200)
    assert.equal((await response.json()).model, 'provider/routed-model:free')
    assert.deepEqual(state.models, [primary, fallback, router])
    assert.equal(state.status, 'ready')
  })

  await t.test('validates review fields, scores, unique IDs and literal evidence', async (ctx) => {
    env.JOBLAB_EVAL_USER_ID = userId
    ctx.after(() => { delete env.JOBLAB_EVAL_USER_ID })
    const results = [
      { ...modelReview, gap: 42 },
      { ...modelReview, criteria: [{ ...modelReview.criteria[0], score: 2.5 }] },
      { ...modelReview, criteria: [{ ...modelReview.criteria[0], score: 3 }] },
      { ...modelReview, criteria: [modelReview.criteria[0], modelReview.criteria[0]] },
      { ...modelReview, criteria: [{ ...modelReview.criteria[0], id: 'unknown' }] },
      { ...modelReview, criteria: [{ ...modelReview.criteria[0], evidence: 'e999' }] },
    ]
    const state = setup(ctx, (model) => completion(model, results.shift()))
    for (let index = 0; index < 6; index++) {
      assert.equal((await call({ submission_id: submissionId, evaluation_model: primary })).status, 502)
      assert.equal(state.status, 'failed')
    }
    assert.deepEqual(state.models, Array(6).fill(primary))
  })

  await t.test('stores the exact multiline source excerpt selected by the model', async (ctx) => {
    const code = 'function price() {\r\n  return 150;\r\n}'
    const state = setup(ctx, (model, _signal, request) => {
      const { evidenceOptions } = JSON.parse(request.messages[1].content)
      assert.equal(evidenceOptions.e1, code)
      assert.ok(Object.values(evidenceOptions).every((excerpt) => code.includes(excerpt)))
      return completion(model)
    }, { answer: code })
    const response = await call()
    assert.equal(response.status, 200)
    assert.equal((await response.json()).review.criteria[0].evidence, code)
    assert.equal(state.finishes[0].p_review.criteria[0].evidence, code)
  })

  await t.test('anchors structured evidence to the stored code and calculation snapshot', async (ctx) => {
    const code = 'function fee() {\r\n  return 150;\r\n}'
    const fields = { source: code, expected1: '150', 'product-cart-loss': '40', legacy: 'private draft text' }
    const state = setup(ctx, (model, _signal, request) => {
      const { answerFields, evidenceOptions, evidenceFields } = JSON.parse(request.messages[1].content)
      assert.equal(answerFields.source, code)
      assert.equal(answerFields.legacy, undefined)
      assert.equal(evidenceFields.e2, 'product-cart-loss')
      const line = Object.keys(evidenceOptions).find((id) => evidenceOptions[id] === 'return 150;')
      assert.ok(line)
      return completion(model, { ...modelReview, criteria: [{ ...modelReview.criteria[0], evidence: line }] })
    }, { structured: { version: 1, kind: 'code', fields } })
    assert.equal((await call()).status, 200)
    const [{ evidence, location }] = state.finishes[0].p_review.criteria
    assert.equal(location.field, 'source')
    assert.equal(evidence, 'return 150;')
    assert.equal(code.slice(location.start, location.end), evidence)
  })

  await t.test('test model selection is scoped to the configured user and bypasses fallback', async (ctx) => {
    const state = setup(ctx, () => reply({}, 429))
    assert.equal((await call({ submission_id: submissionId, evaluation_model: fallback })).status, 403)
    assert.deepEqual(state.stages, ['auth'])
    env.JOBLAB_EVAL_USER_ID = userId
    ctx.after(() => { delete env.JOBLAB_EVAL_USER_ID })
    assert.equal((await call({ submission_id: submissionId, evaluation_model: 'arbitrary-model' })).status, 400)
    assert.equal((await call({ submission_id: submissionId, evaluation_model: fallback })).status, 429)
    assert.deepEqual(state.models, [fallback])
  })

  await t.test('requires confirmed email for the evaluation account', async (ctx) => {
    env.JOBLAB_EVAL_USER_ID = userId
    ctx.after(() => { delete env.JOBLAB_EVAL_USER_ID })
    const state = setup(ctx, () => assert.fail('no model call'), { unconfirmed: true })
    assert.equal((await call({ submission_id: submissionId, evaluation_model: primary })).status, 403)
    assert.deepEqual(state.stages, ['auth'])
  })
})
