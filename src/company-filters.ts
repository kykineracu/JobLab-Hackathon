import type { CompanyCaseWork } from './contracts'

export type ActivityScore = 'all' | 'high' | 'medium' | 'low' | 'none'

function ratio(work: CompanyCaseWork) {
  return work.score?.possible ? work.score.earned / work.score.possible : -1
}

export function byScore(left: CompanyCaseWork, right: CompanyCaseWork) {
  return ratio(right) - ratio(left) || Date.parse(right.submittedAt) - Date.parse(left.submittedAt)
    || left.submissionId.localeCompare(right.submissionId)
}

export function matchesCompanyWork(work: CompanyCaseWork, { score, level, dateFrom, dateTo }: {
  score: ActivityScore; level: string; dateFrom: string; dateTo: string
}) {
  // Bishkek is UTC+06 for the dates accepted by the pilot's filters.
  const sent = Date.parse(work.submittedAt)
  const earned = ratio(work)
  const matches = {
    all: true,
    high: earned >= 0.75,
    medium: earned >= 0.5 && earned < 0.75,
    low: earned >= 0 && earned < 0.5,
    none: earned < 0,
  }
  return matches[score] && (!level || work.author.level === Number(level))
    && (!dateFrom || sent >= Date.parse(dateFrom + 'T00:00:00+06:00'))
    && (!dateTo || sent <= Date.parse(dateTo + 'T23:59:59.999+06:00'))
}

export function uniqueOptions(values: string[]) {
  return [...new Set(values.filter(Boolean))].sort((left, right) => left.localeCompare(right, 'ru'))
}
