export type AnswerKind = 'text' | 'code' | 'analytics' | 'experiment' | 'ux' | 'unit-economics'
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
  companyId?: string
  companyLogo?: string | null
  sourceKind?: 'company' | 'training'
  publishedAt?: string | null
  acceptingSubmissions?: boolean
  publicationPaused?: boolean
  submittedCount?: number
  context?: string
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
  reviewShared?: boolean
}

export type StudentProfile = {
  displayName: string
  direction: string
  openToInternship: boolean
}

export type ResumeLink = { kind: 'github' | 'linkedin' | 'telegram' | 'website' | 'other'; url: string }

export type ResumeCard = Pick<StudentProfile, 'displayName' | 'direction'> & {
  avatar: string | null
  city: string
  about: string
  institution: string
  program: string
  graduation: string
  links: ResumeLink[]
  manualSkills: string[]
  automaticSkills: string[]
  level: number
}

export type StudentResume = ResumeCard & StudentProfile & {
  showLinksToCompanies: boolean
  publicEnabled: boolean
  publicToken: string | null
}

export type Candidate = ResumeCard & {
  id: string
  favorite: boolean
  invitationId: string | null
  invitationStatus: Invitation['status'] | null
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
  status?: 'pending' | 'ready'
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

export type CompanyCaseWork = {
  title: string
  submissionId: string
  caseId: string
  companyId: string
  portfolioItemId: string
  submittedAt: string
  hasReview: boolean
  reviewShared: boolean
  score: StudentWork['score']
  author: StudentProfile & { id: string; level: number }
  invitationId: string | null
  invitationStatus: Invitation['status'] | null
}

export type CompanyCase = Pick<Case, 'id' | 'slug' | 'title' | 'role' | 'publishedAt' | 'acceptingSubmissions' | 'publicationPaused'> & {
  published: boolean
  views: number
  attempts: number
  submissions: number
  openWorks: number
}

export type CompanyCaseSettings = Partial<Pick<Case, 'title' | 'role' | 'brief' | 'durationMinutes' |
  'expectedResult' | 'materials' | 'acceptingSubmissions' | 'publicationPaused'> & { instructions: string }>

export type CompanyProfile = {
  name: string
  logo: string | null
  industry: string
  description: string
  city: string
  website: string
  contactName: string
  contactEmail: string
  contactPhone: string
  shareContactsWithInvitees: boolean
}

export type InvitationCompany = Pick<CompanyProfile, 'name' | 'industry' | 'description' | 'city' | 'website'> & {
  contact: { name: string; email: string; phone: string } | null
}

export type CaseProposal = Pick<CaseProposalInput, 'title'> & {
  id: string
  status: 'pending_review' | 'published'
}

export type CompanyWorkspace = CompanyProfile & {
  id: string
  verification: 'pending' | 'verified'
  cases: CompanyCase[]
  proposals: CaseProposal[]
}

export interface Invitation {
  id: string
  portfolioItemId: string | null
  companyName: string
  caseTitle: string | null
  kind: 'interview' | 'internship'
  status: 'sent' | 'accepted' | 'declined' | 'cancelled'
  createdAt: string
}

export type CompanyInvitation = Invitation & { companyId: string; studentId: string; recipientName: string }

export type CandidateDetails = {
  candidate: Candidate
  activity: Pick<Case, 'id' | 'title' | 'role' | 'companyName' | 'sourceKind'>[]
  sharedWorks: CompanyCaseWork[]
}

export interface JobLabReader {
  getCase(slug: string): Promise<Case | null>
  getDraft(caseId: string): Promise<Draft | null>
  getSubmission(submissionId: string): Promise<Submission | null>
  getPortfolioItem(submissionId: string): Promise<PortfolioItem | null>
  listInvitations(): Promise<Invitation[]>
}
