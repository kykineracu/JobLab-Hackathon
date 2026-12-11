import { FunctionsHttpError } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AnswerSnapshot, Case, Draft, Submission } from './contracts'
import { answerChecklist, initialSnapshot, sameSnapshot } from './answer-formats'
import { demoDraftKey, demoReceipts, demoSubmissionKey, readStored } from './demo-workspace'
import type { JobLabSource } from './supabase'

type LocalDraft = AnswerSnapshot & { version: number | null }
type SaveStatus = 'idle' | 'waiting' | 'saving' | 'saved' | 'error' | 'conflict'
type PendingSubmission = AnswerSnapshot & { requestId: string; draftVersion?: number | null }

function writeLocal(key: string, value: object | null) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value))
    else sessionStorage.removeItem(key)
  } catch {
    // The working snapshot and retry ID are also kept in memory.
  }
}

export function useCaseAnswer(jobCase: Case, draft: Draft | null, previousSubmission: Submission | null, canEdit: boolean, source?: JobLabSource) {
  const caseId = jobCase.id
  const cacheKey = demoDraftKey(caseId) + ':' + (source?.userId ?? 'demo')
  const requestKey = cacheKey + ':submission'
  const [initial] = useState(() => {
    const cached = readStored<LocalDraft>(cacheKey, 'sessionStorage')
    const serverVersion = draft?.version ?? null
    const dirty = cached && !sameSnapshot(cached, draft)
    const status: SaveStatus = dirty
      ? cached.version === serverVersion ? 'waiting' : 'conflict'
      : draft || cached ? 'saved' : 'idle'
    return { snapshot: initialSnapshot(jobCase, cached ?? draft), serverVersion, status }
  })
  const [snapshot, setSnapshot] = useState(initial.snapshot)
  const [status, setStatus] = useState<SaveStatus>(initial.status)
  const [serverDraft, setServerDraft] = useState(draft)
  const [pending, setPending] = useState(() => readStored<PendingSubmission>(requestKey, 'sessionStorage'))
  const [submission, setSubmission] = useState(previousSubmission)
  const [reviewing, setReviewing] = useState(false)
  const [reviewError, setReviewError] = useState('')
  const reviewRequest = useRef<string | null>(null)
  const currentSubmission = useRef(submission?.id)
  const reviewId = canEdit && jobCase.aiReviewEnabled && source ? submission?.id : undefined
  const reviewStatus = submission?.status
  const [sending, setSending] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const latest = useRef(initial.snapshot)
  const version = useRef(initial.serverVersion)
  const saving = useRef<Promise<boolean> | null>(null)
  const submitting = useRef(false)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    if (initial.status === 'saved') writeLocal(cacheKey, null)
    return () => { mounted.current = false }
  }, [cacheKey, initial])

  function changeAnswer(update: AnswerSnapshot | ((current: AnswerSnapshot) => AnswerSnapshot)) {
    const changed = typeof update === 'function' ? update(latest.current) : update
    const value = submission && sameSnapshot(latest.current, submission) && !sameSnapshot(changed, submission)
      ? { ...changed, previousSubmissionId: submission.id } : changed
    latest.current = value
    setSnapshot(value)
    setSubmitError('')
    writeLocal(cacheKey, { ...value, version: version.current, updatedAt: new Date().toISOString() })
    setStatus((current) => current === 'conflict' || current === 'saving' ? current : 'waiting')
  }

  const save = useCallback(() => {
    if (!canEdit) return Promise.resolve(false)
    if (saving.current) return saving.current
    const current = latest.current
    setStatus('saving')
    saving.current = (async () => {
      try {
        let savedDraft: Draft
        if (source) {
          const result = await source.saveDraft(caseId, current, version.current)
          if (!mounted.current) return false
          if (!result.saved) {
            setServerDraft(result.draft)
            setStatus('conflict')
            return false
          }
          savedDraft = result.draft
        } else {
          savedDraft = { ...current, caseId, updatedAt: new Date().toISOString(), version: (version.current ?? 0) + 1 }
          localStorage.setItem(demoDraftKey(caseId) + ':v1', JSON.stringify(savedDraft))
        }
        version.current = savedDraft.version
        setServerDraft(savedDraft)
        const isCurrent = latest.current === current
        writeLocal(cacheKey, isCurrent ? null : { ...latest.current, version: version.current })
        setStatus(isCurrent ? 'saved' : 'waiting')
        return isCurrent
      } catch {
        if (mounted.current) setStatus('error')
        return false
      }
    })().finally(() => { saving.current = null })
    return saving.current
  }, [cacheKey, canEdit, caseId, source])

  useEffect(() => {
    if (!canEdit || status !== 'waiting') return
    const timeout = window.setTimeout(() => { void save() }, 700)
    return () => window.clearTimeout(timeout)
  }, [snapshot, canEdit, save, status])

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
          : error instanceof FunctionsHttpError && error.context.status === 503
            ? 'Сервис разбора временно недоступен. Повторите попытку позже.'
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
    if (!source || !reviewId || reviewStatus !== 'pending' || reviewError) return
    const start = window.setTimeout(() => { void requestReview() }, 0)
    return () => window.clearTimeout(start)
  }, [source, reviewId, reviewStatus, reviewError, requestReview])

  useEffect(() => {
    if (!source || !reviewId || (reviewStatus !== 'pending' && reviewStatus !== 'processing') || (reviewStatus === 'pending' && reviewError)) return
    let active = true
    const poll = window.setInterval(() => {
      void source.getSubmission(reviewId).then((updated) => {
        if (updated && active && currentSubmission.current === reviewId) {
          setSubmission((current) => current?.status === 'ready' ? current : updated)
          if (updated.status === 'ready') setReviewError('')
        }
      }).catch(() => { /* Retry the read on the next interval. */ })
    }, 3_000)
    const recover = reviewStatus === 'processing' && !reviewError
      ? window.setTimeout(() => { void requestReview() }, 95_000) : undefined
    return () => {
      active = false
      window.clearInterval(poll)
      window.clearTimeout(recover)
    }
  }, [source, reviewId, reviewStatus, reviewError, requestReview])

  function restore() {
    version.current = serverDraft?.version ?? null
    latest.current = initialSnapshot(jobCase, serverDraft)
    setSnapshot(latest.current)
    writeLocal(cacheKey, null)
    setStatus(serverDraft ? 'saved' : 'idle')
  }

  function retryConflict() {
    version.current = serverDraft?.version ?? null
    writeLocal(cacheKey, { ...latest.current, version: version.current })
    void save()
  }

  async function submit() {
    if (!canEdit || submitting.current || (!pending && status === 'conflict')) return false
    if (!pending && !answerChecklist(latest.current).every(({ complete }) => complete)) {
      setSubmitError('Заполните пункты чек-листа перед отправкой.')
      return false
    }
    if (!pending && sameSnapshot(latest.current, submission)) return false
    submitting.current = true
    setSending(true)
    setSubmitError('')
    try {
      if (!pending && !await save()) return false
      const request = pending ?? { ...latest.current, requestId: crypto.randomUUID(), draftVersion: version.current }
      setPending(request)
      writeLocal(requestKey, request)
      const submitted = { answer: request.answer, structured: request.structured, previousSubmissionId: request.previousSubmissionId }
      const result: Submission = {
        ...submitted, id: '', caseId, status: 'pending', review: null, submittedAt: new Date().toISOString(),
      }
      let next: Submission
      if (source) {
        next = { ...result, id: await source.submitAnswer(caseId, submitted, request.requestId, request.draftVersion) }
        if (!mounted.current) return false
        currentSubmission.current = next.id
        setReviewError('')
        setReviewing(false)
      } else {
        const records = demoReceipts(caseId)
        const receipt = records.find(({ requestId }) => requestId === request.requestId)
        next = receipt?.submission ?? { ...result, id: crypto.randomUUID() }
        if (!receipt) localStorage.setItem(demoSubmissionKey(caseId) + ':history', JSON.stringify([
          ...records, { requestId: request.requestId, submission: next },
        ]))
      }
      setSubmission(next)
      setPending(null)
      writeLocal(requestKey, null)
      return true
    } catch (error) {
      if (source && error && typeof error === 'object' && 'code' in error && error.code === '40001') {
        setPending(null)
        writeLocal(requestKey, null)
        setStatus('conflict')
        try {
          setServerDraft(await source.getDraft(caseId))
        } catch {
          setSubmitError('Не удалось загрузить новую версию. Перезагрузите страницу перед повтором.')
        }
      } else {
        setSubmitError('Не удалось подтвердить отправку. Повторите запрос, чтобы получить результат.')
      }
      return false
    } finally {
      submitting.current = false
      if (mounted.current) setSending(false)
    }
  }

  return {
    snapshot, changeAnswer, status, pending, sending, submission, submit, submitError, reviewing, reviewError, requestReview,
    save: () => { void save() },
    restore,
    retryConflict,
  }
}
