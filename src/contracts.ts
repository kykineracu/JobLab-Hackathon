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
  answerFormat: { kind: 'text'; instructions: string }
}

export interface Draft {
  caseId: string
  answer: string
  updatedAt: string
  version: number
}

export type DraftSave = { saved: true; draft: Draft } | { saved: false; draft: Draft | null }

export interface Review {
  criteria: { id: string; score: number; evidence: string | null; comment: string }[]
  strength: string | null
  gap: string
  nextStep: string
}

export type SubmissionStatus = 'pending' | 'processing' | 'ready' | 'failed'

export type Submission = {
  id: string
  caseId: string
  answer: string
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

type CompletedWork = {
  submissionId: string
  title: string
  companyName: string
  submittedAt: string
  answer: string
}

export type StudentWork = CompletedWork & {
  caseId: string
  companyId: string
  skillCriteria: string[]
  portfolioItem: PortfolioItem | null
}

export type CompanyWork = CompletedWork & { author: StudentProfile }

export interface Invitation {
  id: string
  portfolioItemId: string
  companyName: string
  kind: 'interview' | 'internship'
  status: 'sent' | 'accepted' | 'declined'
  createdAt: string
}

export interface JobLabReader {
  getCase(slug: string): Promise<Case | null>
  getDraft(caseId: string): Promise<Draft | null>
  getSubmission(submissionId: string): Promise<Submission | null>
  getPortfolioItem(submissionId: string): Promise<PortfolioItem | null>
  listInvitations(): Promise<Invitation[]>
}
