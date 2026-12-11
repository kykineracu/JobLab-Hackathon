import type { JobLabSource } from './supabase'

async function fetchDashboardData(source: JobLabSource) {
  const [cases, activity, works, invitations] = await Promise.all([
    source.listCases(false), source.listCaseActivity(), source.listStudentWorks(), source.listInvitations(),
  ])
  return { cases, activity, works, invitations }
}

type Prefetch = { startedAt: number; data: ReturnType<typeof fetchDashboardData> }
const prefetched = new WeakMap<JobLabSource, Prefetch>()

export function preloadDashboardData(source: JobLabSource) {
  const data = fetchDashboardData(source)
  prefetched.set(source, { startedAt: performance.now(), data })
  // The dashboard handles errors when it consumes the request.
  void data.catch(() => {})
}

export function loadDashboardData(source: JobLabSource) {
  const preload = prefetched.get(source)
  prefetched.delete(source)
  return preload && performance.now() - preload.startedAt < 5_000 ? preload.data : fetchDashboardData(source)
}
