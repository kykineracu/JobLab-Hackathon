export type AnswerKind = 'text' | 'code' | 'analytics' | 'experiment' | 'ux'
export type StructuredAnswer = {
  version: 1
  kind: Exclude<AnswerKind, 'text'>
  fields: Record<string, string>
}
export type AnswerSnapshot = {
  answer: string
  structured?: StructuredAnswer | null
  previousSubmissionId?: string | null
}
export type CaseActivity = {
  caseId: string
  draft: Draft | null
  submission: Pick<Submission, 'id' | 'answer' | 'structured' | 'previousSubmissionId' | 'submittedAt' | 'status'> | null
  completed: boolean
}

export interface Case {
  id: string
  slug: string
  title: string
  companyName: string
  role: string
  aiReviewEnabled?: boolean
  durationMinutes: number
  brief: string
  materials: { id: string; title: string; content: string; format?: 'code' }[]
  answerFormat: { kind: AnswerKind; instructions: string }
  expectedResult?: string
}

export interface Draft extends AnswerSnapshot {
  caseId: string
  updatedAt: string
  version: number
}

export type DraftSave = { saved: true; draft: Draft } | { saved: false; draft: Draft | null }

export type EvidenceLocation = { field: string; start: number; end: number }

export interface Review {
  criteria: { id: string; score: number; evidence: string | null; location?: EvidenceLocation; comment: string }[]
  strength: string | null
  gap: string
  nextStep: string
}

export type SubmissionStatus = 'pending' | 'processing' | 'ready' | 'failed'

export type Submission = AnswerSnapshot & {
  id: string
  caseId: string
  caseSlug?: string
  rubricVersion?: number | null
  submittedAt: string
} & (
  | { status: 'ready'; review: Review }
  | { status: Exclude<SubmissionStatus, 'ready'>; review: null }
)

export interface PortfolioItem {
  id: string
  submissionId: string
  createdAt: string
  sharedWithCompany: boolean
}

export type StudentProfile = {
  displayName: string
  direction: string
  openToInternship: boolean
}

type CompletedWork = AnswerSnapshot & {
  submissionId: string
  title: string
  companyName: string
  submittedAt: string
  brief?: string
  caseSlug?: string
}

export type StudentWork = CompletedWork & {
  caseId: string
  companyId: string
  skillCriteria: string[]
  score?: { earned: number; possible: number } | null
  portfolioItem: PortfolioItem | null
}

export type CompanyWork = CompletedWork & {
  caseId: string
  companyId: string
  portfolioItemId: string
  invitationId: string | null
  invitationStatus?: Invitation['status'] | null
  author: StudentProfile
}

export type CaseProposalInput = { title: string; role: string; brief: string; materials: string }

export type CaseProposal = Pick<CaseProposalInput, 'title'> & {
  id: string
  status: 'pending_review' | 'published'
}

export type CompanyWorkspace = {
  id: string
  name: string
  cases: Pick<Case, 'id' | 'title' | 'role'>[]
  proposals: CaseProposal[]
}

export interface Invitation {
  id: string
  portfolioItemId: string
  companyName: string
  caseTitle: string
  kind: 'interview' | 'internship'
  status: 'sent' | 'accepted' | 'declined'
  createdAt: string
}

export type CompanyInvitation = Invitation & { companyId: string }

export interface JobLabReader {
  getCase(slug: string): Promise<Case | null>
  getDraft(caseId: string): Promise<Draft | null>
  getSubmission(submissionId: string): Promise<Submission | null>
  getPortfolioItem(submissionId: string): Promise<PortfolioItem | null>
  listInvitations(): Promise<Invitation[]>
}
