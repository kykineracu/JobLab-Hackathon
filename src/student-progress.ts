import { sameSnapshot } from './answer-formats'
import type { AnswerSnapshot, CaseActivity } from './contracts'
import { demoDraftKey, readStored } from './demo-workspace'

export function currentDraft(caseId: string, activity: CaseActivity | undefined, userId?: string | null) {
  return readStored<AnswerSnapshot & { updatedAt?: string }>(demoDraftKey(caseId) + ':' + (userId ?? 'demo'), 'sessionStorage')
    ?? activity?.draft
}

export function hasUnsubmittedDraft(draft: AnswerSnapshot | null | undefined, submission: CaseActivity['submission'] | undefined) {
  return Boolean(draft?.answer.trim() && !sameSnapshot(draft, submission))
}

export function studentLevel(reviewedCases: number) {
  if (reviewedCases >= 6) return { level: 3, nextMilestone: null }
  if (reviewedCases >= 3) return { level: 2, nextMilestone: 6 }
  return { level: 1, nextMilestone: 3 }
}
