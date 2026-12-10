import type { JobLabReader, Submission } from './contracts'

type WorkspaceReader = JobLabReader & { getLatestSubmission?(caseId: string): Promise<Submission | null> }

export async function loadWorkspace(reader: WorkspaceReader, slug: string, submissionId?: string) {
  const jobCase = await reader.getCase(slug)

  if (!jobCase) {
    return null
  }

  const [draft, submission] = await Promise.all([
    reader.getDraft(jobCase.id),
    submissionId ? reader.getSubmission(submissionId) : reader.getLatestSubmission?.(jobCase.id),
  ])

  return { jobCase, draft, submission: submission?.caseId === jobCase.id ? submission : null }
}

export type Workspace = NonNullable<Awaited<ReturnType<typeof loadWorkspace>>>
