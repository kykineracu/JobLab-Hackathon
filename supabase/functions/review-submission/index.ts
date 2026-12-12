import { isReviewModel, type ReviewModel } from './models.ts'
import { evaluate, ModelError, type ReviewInput, type ValidatedReview } from './review.ts'

type Claim = { status: 'claimed'; claim: string; rubric_version: number } & ReviewInput
type Ready = {
  status: 'ready'
  review: ValidatedReview
  provider: string | null
  model: string | null
  rubric_version: number | null
  duration_ms: number | null
}
type NoClaim = { status: 'missing' | 'unsupported' | 'unavailable' | 'processing' }

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Expose-Headers': 'Retry-After',
}

function reply(body: object, status = 200, extra: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...cors, ...extra } })
}

function getKey(mapName: string, legacyName: string) {
  const keys = JSON.parse(Deno.env.get(mapName) ?? '{}')
  return keys.default ?? Deno.env.get(legacyName)
}

function diagnostic(stage: string, code: string, startedAt: number, model?: string, failure?: ModelError) {
  console.warn(JSON.stringify({
    event: 'submission_review', stage, code, model, duration_ms: elapsed(startedAt),
    upstream_status: failure?.upstreamStatus, detail: failure?.detail,
  }))
}

function canUseFallback(error: unknown) {
  if (!(error instanceof ModelError)) return false
  if (error.code === 'rate_limit' || error.code === 'timeout' || error.code === 'invalid_review') return true
  const status = error.upstreamStatus
  return error.code === 'upstream' && (status === undefined || status === 404 || status >= 500)
}

function elapsed(startedAt: number) {
  return Math.round(performance.now() - startedAt)
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return reply({ error: 'method' }, 405)
  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return reply({ error: 'session' }, 401)

  const body = await request.json().catch(() => null)
  const canonical = body?.submission_id
  const legacy = body?.submissionId
  const submissionId = canonical === undefined ? legacy : canonical
  if ((canonical !== undefined && legacy !== undefined && canonical !== legacy) ||
      typeof submissionId !== 'string' || !uuid.test(submissionId)) {
    return reply({ error: 'submission_id' }, 400)
  }

  const requestStartedAt = performance.now()
  let stage = 'configuration'
  try {
    const url = Deno.env.get('SUPABASE_URL')
    const publishableKey = getKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')
    const serviceKey = getKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !publishableKey || !serviceKey) {
      diagnostic(stage, 'missing_supabase_configuration', requestStartedAt)
      return reply({ error: 'unavailable' }, 503)
    }

    stage = 'auth'
    const session = await fetch(url + '/auth/v1/user', {
      headers: { apikey: publishableKey, Authorization: authorization },
      signal: AbortSignal.timeout(8_000),
    })
    if (session.status === 401 || session.status === 403) return reply({ error: 'session' }, 401)
    if (!session.ok) {
      diagnostic(stage, 'auth_unavailable', requestStartedAt)
      return reply({ error: 'unavailable' }, 503)
    }
    const user = await session.json()
    if (typeof user.id !== 'string' || !uuid.test(user.id)) return reply({ error: 'session' }, 401)

    const evaluationModel: unknown = body.evaluation_model
    if (evaluationModel !== undefined) {
      if (user.id !== Deno.env.get('JOBLAB_EVAL_USER_ID') || typeof user.email_confirmed_at !== 'string') {
        return reply({ error: 'evaluation_access' }, 403)
      }
      if (!isReviewModel(evaluationModel)) return reply({ error: 'evaluation_model' }, 400)
    }

    const serviceHeaders = new Headers({ apikey: serviceKey, 'Content-Type': 'application/json' })
    if (serviceKey.startsWith('eyJ')) serviceHeaders.set('Authorization', 'Bearer ' + serviceKey)

    async function rpc<T>(name: string, args: object): Promise<T> {
      const response = await fetch(url + '/rest/v1/rpc/' + name, {
        method: 'POST',
        headers: serviceHeaders,
        signal: AbortSignal.timeout(8_000),
        body: JSON.stringify(args),
      })
      if (!response.ok) throw new Error('Review storage unavailable')
      return response.json()
    }

    stage = 'claim'
    const claim = await rpc<Claim | NoClaim | Ready>('claim_submission_review', {
      p_submission_id: submissionId, p_user_id: user.id,
    })
    if (claim.status === 'missing') return reply({ error: 'submission' }, 404)
    if (claim.status === 'unsupported') return reply({ error: 'unsupported' }, 409)
    if (claim.status === 'unavailable') {
      diagnostic(stage, 'rubric_unavailable', requestStartedAt)
      return reply({ error: 'unavailable' }, 503)
    }
    if (claim.status === 'ready') return reply(claim)
    if (claim.status !== 'claimed') return reply({ status: 'processing' })

    const startedAt = performance.now()
    const finish = (result: Ready | null) => rpc<boolean>('finish_submission_review', {
      p_submission_id: submissionId, p_claim: claim.claim, p_review: result?.review ?? null,
      p_provider: result?.provider ?? null, p_model: result?.model ?? null, p_duration_ms: result?.duration_ms ?? null,
    })

    const key = Deno.env.get('OPENROUTER_API_KEY')
    const primary = evaluationModel ?? Deno.env.get('JOBLAB_REVIEW_PRIMARY_MODEL')
    const fallback = evaluationModel === undefined ? Deno.env.get('JOBLAB_REVIEW_FALLBACK_MODEL') : undefined
    if (!key || !isReviewModel(primary) ||
        (evaluationModel === undefined && (!isReviewModel(fallback) || primary === fallback))) {
      diagnostic('configuration', 'missing_review_configuration', startedAt)
      stage = 'finish'
      const saved = await finish(null)
      return saved ? reply({ error: 'unavailable' }, 503) : reply({ status: 'processing' })
    }

    const attempt = async (model: ReviewModel | 'openrouter/free', attemptStage: string, timeoutMs: number) => {
      const attemptStartedAt = performance.now()
      try {
        return await evaluate(claim, key, model, timeoutMs)
      } catch (error) {
        const failure = error instanceof ModelError ? error : new ModelError('upstream')
        diagnostic(attemptStage, failure.code, attemptStartedAt, model, failure)
        throw failure
      }
    }

    let result
    try {
      try {
        result = await attempt(primary, 'primary', evaluationModel ? 35_000 : 16_000)
      } catch (error) {
        if (!canUseFallback(error) || !isReviewModel(fallback)) {
          throw error
        }
        try {
          result = await attempt(fallback, 'fallback', 35_000)
        } catch (failure) {
          if (!canUseFallback(failure)) throw failure
          result = await attempt('openrouter/free', 'free_router', 22_000)
        }
      }
    } catch (error) {
      stage = 'finish'
      if (!await finish(null)) return reply({ status: 'processing' })
      if (error instanceof ModelError && error.code === 'rate_limit') {
        const header = error.retryAfter
        const retryAfter = header && (/^\d{1,6}$/.test(header) || Number.isFinite(Date.parse(header))) ? header : '30'
        return reply({ error: 'rate_limit' }, 429, { 'Retry-After': retryAfter })
      }
      if (error instanceof ModelError && error.code === 'timeout') return reply({ error: 'timeout' }, 504)
      return reply({ error: 'evaluation_failed' }, 502)
    }

    const ready: Ready = { status: 'ready', ...result, rubric_version: claim.rubric_version, duration_ms: elapsed(startedAt) }
    stage = 'finish'
    if (!await finish(ready)) {
      diagnostic(stage, 'claim_expired', startedAt, result.model)
      return reply({ status: 'processing' })
    }
    return reply(ready)
  } catch {
    diagnostic(stage, 'unavailable', requestStartedAt)
    return reply({ error: 'unavailable' }, 503)
  }
})
