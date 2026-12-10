import { FunctionsHttpError } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Draft, Submission } from './contracts'
import type { JobLabSource } from './supabase'

type LocalDraft = { answer: string; version: number | null }
type SaveStatus = 'idle' | 'waiting' | 'saving' | 'saved' | 'error' | 'conflict'
type PendingSubmission = { requestId: string; answer: string }
type DemoReceipt = { requestId: string; submission: Submission }

function readLocal<T>(key: string, store: 'sessionStorage' | 'localStorage' = 'sessionStorage'): T | null {
  try { return JSON.parse(window[store].getItem(key) ?? 'null') as T | null }
  catch { return null }
}

function writeLocal(key: string, value: object | null) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value))
    else sessionStorage.removeItem(key)
  } catch {
    // The working text and retry ID are also kept in memory.
  }
}

function readDemoDraft(key: string, draft: Draft | null) {
  try { return localStorage.getItem(key) ?? draft?.answer ?? '' }
  catch { return draft?.answer ?? '' }
}

export function useCaseAnswer(caseId: string, draft: Draft | null, previousSubmission: Submission | null, canEdit: boolean, aiReviewEnabled: boolean, source?: JobLabSource) {
  const key = 'joblab:draft:' + caseId
  const cacheKey = key + ':' + (source?.userId ?? 'demo')
  const requestKey = cacheKey + ':submission'
  const receiptKey = requestKey + ':receipt'
  const [initial] = useState(() => {
    const cached = readLocal<LocalDraft>(cacheKey)
    const savedAnswer = source ? draft?.answer ?? '' : readDemoDraft(key, draft)
    const serverVersion = draft?.version ?? null
    const dirty = cached && cached.answer !== savedAnswer
    const status: SaveStatus = dirty
      ? cached.version === serverVersion ? 'waiting' : 'conflict'
      : draft || cached ? 'saved' : 'idle'
    return {
      answer: cached?.answer ?? savedAnswer,
      serverVersion,
      status,
    }
  })
  const [answer, setAnswer] = useState(initial.answer)
  const [status, setStatus] = useState<SaveStatus>(initial.status)
  const [serverDraft, setServerDraft] = useState(draft)
  const [pending, setPending] = useState(() => readLocal<PendingSubmission>(requestKey))
  const [submission, setSubmission] = useState(() => source ? previousSubmission
    : readLocal<DemoReceipt>(receiptKey, 'localStorage')?.submission ?? previousSubmission)
  const [reviewing, setReviewing] = useState(false)
  const [reviewError, setReviewError] = useState('')
  const reviewRequest = useRef<string | null>(null)
  const currentSubmission = useRef(submission?.id)
  const reviewId = canEdit && aiReviewEnabled && source ? submission?.id : undefined
  const reviewStatus = submission?.status
  const [sending, setSending] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const latest = useRef(initial.answer)
  const version = useRef(initial.serverVersion)
  const saving = useRef(false)
  const submitting = useRef(false)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    if (initial.status === 'saved') writeLocal(cacheKey, null)
    return () => { mounted.current = false }
  }, [cacheKey, initial])

  function changeAnswer(value: string) {
    latest.current = value
    setAnswer(value)
    setSubmitError('')
    writeLocal(cacheKey, { answer: value, version: version.current })
    setStatus((current) => current === 'conflict' || current === 'saving' ? current : 'waiting')
  }

  const save = useCallback(async () => {
    if (!canEdit || saving.current) return
    const snapshot = latest.current
    saving.current = true
    setStatus('saving')
    try {
      if (source) {
        const result = await source.saveDraft(caseId, snapshot, version.current)
        if (!mounted.current) return
        if (!result.saved) {
          setServerDraft(result.draft)
          setStatus('conflict')
          return
        }
        version.current = result.draft.version
        writeLocal(cacheKey, latest.current === snapshot ? null : { answer: latest.current, version: version.current })
      } else {
        localStorage.setItem(key, snapshot)
        writeLocal(cacheKey, null)
      }
      setStatus(latest.current === snapshot ? 'saved' : 'waiting')
    } catch {
      setStatus('error')
    } finally {
      saving.current = false
    }
  }, [cacheKey, canEdit, caseId, key, source])

  useEffect(() => {
    if (!canEdit || status !== 'waiting') return
    const timeout = window.setTimeout(() => { void save() }, 700)
    return () => window.clearTimeout(timeout)
  }, [answer, canEdit, save, status])

  const requestReview = useCallback(async () => {
    if (!source || !reviewId || reviewRequest.current === reviewId) return
    reviewRequest.current = reviewId
    setReviewing(true)
    setReviewError('')
    try {
      await source.requestReview(reviewId)
    } catch (error) {
      if (mounted.current && currentSubmission.current === reviewId) {
        setReviewError(error instanceof FunctionsHttpError && error.context.status === 429
          ? 'Сервис проверки перегружен. Повторите разбор позже.'
          : 'Не удалось получить разбор. Попробуйте ещё раз.')
      }
    } finally {
      try {
        const updated = await source.getSubmission(reviewId)
        if (updated && mounted.current && currentSubmission.current === reviewId) {
          setSubmission(updated)
          if (updated.status === 'ready') setReviewError('')
        }
      } catch {
        if (mounted.current && currentSubmission.current === reviewId) {
          setReviewError('Не удалось обновить статус разбора. Попробуйте ещё раз.')
        }
      } finally {
        if (reviewRequest.current === reviewId) reviewRequest.current = null
        if (mounted.current && currentSubmission.current === reviewId) setReviewing(false)
      }
    }
  }, [source, reviewId])

  useEffect(() => {
    if (!source || !reviewId || reviewError) return
    if (reviewStatus === 'pending') {
      const start = window.setTimeout(() => { void requestReview() }, 0)
      return () => window.clearTimeout(start)
    }
    if (reviewStatus !== 'processing') return
    let active = true
    const poll = window.setInterval(() => {
      void source.getSubmission(reviewId).then((updated) => {
        if (updated && active && currentSubmission.current === reviewId) setSubmission(updated)
      }).catch(() => { /* Retry the read on the next interval. */ })
    }, 3_000)
    const recover = window.setTimeout(() => { void requestReview() }, 95_000)
    return () => {
      active = false
      window.clearInterval(poll)
      window.clearTimeout(recover)
    }
  }, [source, reviewId, reviewStatus, reviewError, requestReview])

  function restore() {
    version.current = serverDraft?.version ?? null
    latest.current = serverDraft?.answer ?? ''
    setAnswer(latest.current)
    writeLocal(cacheKey, null)
    setStatus('saved')
  }

  function retryConflict() {
    version.current = serverDraft?.version ?? null
    writeLocal(cacheKey, { answer: latest.current, version: version.current })
    void save()
  }

  async function submit() {
    if (!canEdit || submitting.current) return
    const snapshot = pending?.answer ?? latest.current
    if (!snapshot.trim()) {
      setSubmitError('Введите ответ перед отправкой.')
      return
    }
    if (!pending && snapshot === submission?.answer) return
    submitting.current = true
    setSending(true)
    setSubmitError('')
    try {
      const request = pending ?? { requestId: crypto.randomUUID(), answer: snapshot }
      setPending(request)
      writeLocal(requestKey, request)
      if (source) {
        const submissionId = await source.submitAnswer(caseId, request.answer, request.requestId)
        if (!mounted.current) return
        currentSubmission.current = submissionId
        setReviewError('')
        setReviewing(false)
        setSubmission({ id: submissionId, caseId, answer: request.answer, status: 'pending', review: null, submittedAt: new Date().toISOString() })
      } else {
        const receipt = readLocal<DemoReceipt>(receiptKey, 'localStorage')
        const next: Submission = receipt?.requestId === request.requestId ? receipt.submission : {
          id: crypto.randomUUID(), caseId, answer: request.answer, status: 'pending', review: null, submittedAt: new Date().toISOString(),
        }
        localStorage.setItem(receiptKey, JSON.stringify({ requestId: request.requestId, submission: next }))
        setSubmission(next)
      }
      setPending(null)
      writeLocal(requestKey, null)
    } catch {
      setSubmitError('Не удалось подтвердить отправку. Повторите запрос, чтобы получить результат.')
    } finally {
      submitting.current = false
      setSending(false)
    }
  }

  return {
    answer, changeAnswer, status, pending, sending, submission, submit, submitError, reviewing, reviewError, requestReview,
    save: () => { void save() },
    restore,
    retryConflict,
  }
}
