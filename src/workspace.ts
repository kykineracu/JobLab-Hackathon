import type { JobLabReader } from './contracts'

export async function loadWorkspace(reader: JobLabReader, slug: string, submissionId: string) {
  const jobCase = await reader.getCase(slug)

  if (!jobCase) {
    return null
  }

  const [draft, submission, invitations] = await Promise.all([
    reader.getDraft(jobCase.id),
    reader.getSubmission(submissionId),
    reader.listInvitations(),
  ])

  const caseSubmission = submission?.caseId === jobCase.id ? submission : null
  const portfolioItem = caseSubmission ? await reader.getPortfolioItem(caseSubmission.id) : null

  return { jobCase, draft, submission: caseSubmission, portfolioItem, invitations }
}

export type Workspace = NonNullable<Awaited<ReturnType<typeof loadWorkspace>>>
