import type { Case, CaseActivity, Draft, Submission } from './contracts'
import { demoCase, demoDraft, demoSubmission } from './demo-data'

export function readStored<T>(key: string, store: 'sessionStorage' | 'localStorage'): T | null {
  try { return JSON.parse(window[store].getItem(key) ?? 'null') as T | null }
  catch { return null }
}

export function demoDraftKey(caseId: string) {
  return 'joblab:draft:' + caseId
}

export function demoSubmissionKey(caseId: string) {
  return demoDraftKey(caseId) + ':demo:submission'
}

export function getDemoDraft(caseId: string, includeSample = true): Draft | null {
  const snapshot = readStored<Draft>(demoDraftKey(caseId) + ':v1', 'localStorage')
  if (snapshot) return snapshot
  try {
    const answer = localStorage.getItem(demoDraftKey(caseId))
    if (answer !== null) return { caseId, answer, version: 1, updatedAt: '' }
  } catch {
    // The published sample remains available without browser storage.
  }
  return includeSample && caseId === demoCase.id ? demoDraft : null
}

type Receipt = { requestId: string; submission: Submission }

export function demoReceipts(caseId: string): Receipt[] {
  const key = demoSubmissionKey(caseId)
  const stored = readStored<Receipt[]>(key + ':history', 'localStorage')
  if (Array.isArray(stored)) return stored
  const previous = readStored<Receipt>(key + ':receipt', 'localStorage')
  return previous ? [previous] : []
}

export function getDemoSubmission(caseId: string, id?: string): Submission | null {
  const records = demoReceipts(caseId)
  const sample = caseId === demoCase.id ? demoSubmission : null
  if (!id) return records.at(-1)?.submission ?? sample
  return records.find(({ submission }) => submission.id === id)?.submission ?? (sample?.id === id ? sample : null)
}

export function listDemoActivity(cases: Pick<Case, 'id'>[]): CaseActivity[] {
  return cases.map(({ id }) => ({
    caseId: id,
    draft: getDemoDraft(id, false),
    submission: getDemoSubmission(id),
    completed: false,
  }))
}
