import type { JobLabReader, Submission } from './contracts'

type WorkspaceReader = JobLabReader & { getLatestSubmission?(caseId: string): Promise<Submission | null> }

export async function loadWorkspace(reader: WorkspaceReader, slug: string, submissionId?: string) {
  const jobCase = await reader.getCase(slug)

  if (!jobCase) {
    return null
  }

  const [draft, submission, invitations] = await Promise.all([
    reader.getDraft(jobCase.id),
    submissionId ? reader.getSubmission(submissionId) : reader.getLatestSubmission?.(jobCase.id),
    reader.listInvitations(),
  ])

  const caseSubmission = submission?.caseId === jobCase.id ? submission : null
  const portfolioItem = caseSubmission ? await reader.getPortfolioItem(caseSubmission.id) : null

  return { jobCase, draft, submission: caseSubmission, portfolioItem, invitations }
}

export type Workspace = NonNullable<Awaited<ReturnType<typeof loadWorkspace>>>
