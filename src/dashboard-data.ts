import type { JobLabSource } from './supabase'

export async function loadDashboardData(source: JobLabSource) {
  const [cases, activity, works, invitations] = await Promise.all([
    source.listCases(false), source.listCaseActivity(), source.listStudentWorks(), source.listInvitations(),
  ])
  return { cases, activity, works, invitations }
}

export function peekDashboardData(source: JobLabSource) {
  const cases = source.peekCases()
  const activity = source.peekCaseActivity()
  const works = source.peekStudentWorks()
  const invitations = source.peekInvitations()
  if (cases && activity && works && invitations) return { cases, activity, works, invitations }
}
