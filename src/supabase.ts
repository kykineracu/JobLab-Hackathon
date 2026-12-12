import { createClient } from '@supabase/supabase-js'
import { getSupabaseConfig } from './supabase-config'
import { createWorkspaceRead } from './workspace-read'
import type { AnswerSnapshot, Candidate, CandidateDetails, CaseActivity, CompanyCaseSettings, CompanyCaseWork, CompanyInvitation, CompanyProfile, Case, CaseProposal, CaseProposalInput, CompanyWork, CompanyWorkspace, DraftSave, Invitation, InvitationCompany, JobLabReader, ResumeCard, Review, StudentProfile, StudentResume, StudentWork, Submission, SubmissionStatus } from './contracts'

type ProfileRole = 'student' | 'company'
type ProfileFields = { display_name: string; direction: string; open_to_internship: boolean }

type CaseRow = {
  id: string
  company_id: string
  slug: string
  title: string
  role: string
  duration_minutes: number
  brief: string
  materials: Case['materials']
  answer_instructions: string
  expected_result: string | null
  answer_kind: Case['answerFormat']['kind']
  published_at: string | null
  ai_review_enabled: boolean
  source_kind: NonNullable<Case['sourceKind']>
  accepting_submissions: boolean
  publication_paused: boolean
}

type SubmissionRow = {
  id: string
  user_id: string
  case_id: string
  answer: string
  structured: AnswerSnapshot['structured']
  previous_submission_id: string | null
  submitted_at: string
  status: SubmissionStatus
  review: Review | null
  rubric_version: number | null
}
type ReviewResponse = { status: 'processing' } | { status: 'ready'; review: Review; rubric_version: number | null }
export class ReviewResponseError extends Error {}

type ReadTable<Row, Relationships extends object[] = []> = {
  Row: Row
  Insert: never
  Update: never
  Relationships: Relationships
}

type Database = {
  public: {
    Tables: {
      cases: ReadTable<CaseRow, [{
        foreignKeyName: 'cases_company_id_fkey'
        columns: ['company_id']
        referencedRelation: 'companies'
        referencedColumns: ['id']
      }]>
      companies: ReadTable<{ id: string; name: string; logo: string | null }>
      company_members: ReadTable<{ user_id: string; company_id: string }>
      profiles: Omit<ReadTable<{ id: string; role: ProfileRole } & ProfileFields>, 'Update'> & { Update: ProfileFields }
      drafts: ReadTable<{ id: string; student_id: string; case_id: string; answer: string; updated_at: string; version: number; structured: AnswerSnapshot['structured']; previous_submission_id: string | null }>
      submissions: ReadTable<SubmissionRow>
    }
    Views: Record<never, never>
    Functions: {
      catalog_counts: { Args: Record<never, never>; Returns: Record<string, number> }
      record_case_view: { Args: { p_case_id: string }; Returns: undefined }
      company_dashboard: { Args: { p_expected_user_id: string }; Returns: CompanyWorkspace[] }
      company_case: { Args: { p_expected_user_id: string; p_company_id: string; p_case_id: string; p_proposal: boolean }; Returns: Case | null }
      company_case_works: { Args: { p_expected_user_id: string; p_company_id: string; p_case_id: string }; Returns: CompanyCaseWork[] }
      company_work_detail: { Args: { p_expected_user_id: string; p_company_id: string; p_case_id: string; p_submission_id: string }; Returns: { title: string; submission: Submission } | null }
      save_company_case: { Args: { p_expected_user_id: string; p_company_id: string; p_case_id: string; p_fields: CompanyCaseSettings }; Returns: undefined }
      save_company_profile: { Args: { p_expected_user_id: string; p_company_id: string; p_fields: CompanyProfile }; Returns: undefined }
      student_resume: { Args: { p_expected_user_id: string }; Returns: StudentResume }
      save_student_resume: { Args: { p_expected_user_id: string; p_fields: StudentResume }; Returns: StudentResume }
      public_resume: { Args: { p_token: string }; Returns: ResumeCard | null }
      company_candidate: { Args: { p_expected_user_id: string; p_company_id: string; p_student_id: string }; Returns: CandidateDetails | null }
      cancel_company_invitation: { Args: { p_expected_user_id: string; p_company_id: string; p_invitation_id: string }; Returns: Invitation['status'] }
      remove_cancelled_company_invitation: { Args: { p_expected_user_id: string; p_company_id: string; p_invitation_id: string }; Returns: boolean }
      student_invitation_company: { Args: { p_expected_user_id: string; p_invitation_id: string }; Returns: InvitationCompany | null }
      company_candidates: { Args: { p_expected_user_id: string; p_company_id: string }; Returns: Candidate[] }
      set_candidate_favorite: { Args: { p_expected_user_id: string; p_company_id: string; p_student_id: string; p_favorite: boolean }; Returns: undefined }
      send_candidate_invitation: { Args: { p_expected_user_id: string; p_company_id: string; p_student_id: string; p_kind: Invitation['kind'] }; Returns: string }
      set_work_access: { Args: { p_expected_user_id: string; p_submission_id: string; p_company_id: string; p_shared: boolean; p_share_review: boolean }; Returns: undefined }
      save_draft_snapshot: {
        Args: { p_case_id: string; p_answer: string; p_expected_user_id: string; p_version: number | null; p_structured: AnswerSnapshot['structured']; p_previous_submission_id: string | null }
        Returns: DraftSave
      }
      submit_answer_snapshot: {
        Args: { p_case_id: string; p_answer: string; p_expected_user_id: string; p_request_id: string;
          p_structured: AnswerSnapshot['structured']; p_previous_submission_id: string | null; p_draft_version: number | null }
        Returns: string
      }
      case_activity: {
        Args: { p_expected_user_id: string }
        Returns: CaseActivity[]
      }
      submit_answer: {
        Args: { p_case_id: string; p_answer: string; p_expected_user_id: string; p_request_id: string }
        Returns: string
      }
      delete_own_submission: {
        Args: { p_expected_user_id: string; p_submission_id: string }
        Returns: undefined
      }
      student_portfolio: {
        Args: { p_expected_user_id: string; p_submission_id?: string }
        Returns: StudentWork[]
      }
      company_portfolio: {
        Args: { p_expected_user_id: string }
        Returns: CompanyWork[]
      }
      company_workspace: {
        Args: { p_expected_user_id: string }
        Returns: CompanyWorkspace[]
      }
      propose_case: {
        Args: { p_expected_user_id: string; p_company_id: string; p_title: string; p_role: string; p_brief: string; p_materials: string }
        Returns: CaseProposal
      }
      send_work_invitation_kind: {
        Args: { p_expected_user_id: string; p_company_id: string; p_portfolio_item_id: string; p_kind: Invitation['kind'] }
        Returns: string
      }
      company_invitations: {
        Args: { p_expected_user_id: string }
        Returns: CompanyInvitation[]
      }
      respond_work_invitation: {
        Args: { p_expected_user_id: string; p_invitation_id: string; p_status: 'accepted' | 'declined' }
        Returns: Invitation['status']
      }
      student_invitations: {
        Args: { p_expected_user_id: string }
        Returns: Invitation[]
      }
      set_portfolio_sharing: {
        Args: { p_expected_user_id: string; p_submission_id: string; p_company_id: string; p_shared: boolean }
        Returns: undefined
      }
    }
  }
}

export function getSupabaseConnection() {
  const config = getSupabaseConfig()
  if (config.mode !== 'supabase') return config
  try {
    const client = createClient<Database>(config.url, config.key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    })
    return { mode: 'supabase', client } as const
  } catch {
    return { mode: 'invalid' } as const
  }
}

export type JobLabSupabase = ReturnType<typeof createClient<Database>>

const catalogColumns = 'id, company_id, slug, title, role, duration_minutes, brief, expected_result, answer_instructions, published_at, source_kind, accepting_submissions, publication_paused, companies!inner(name,logo)'
const caseColumns = `${catalogColumns}, materials, answer_kind, ai_review_enabled` as const
const submissionColumns = 'id, case_id, answer, submitted_at, status, review, rubric_version, structured, previous_submission_id'
const profileColumns = 'display_name, direction, open_to_internship'

function mapProfile(row: ProfileFields): StudentProfile {
  return { displayName: row.display_name, direction: row.direction, openToInternship: row.open_to_internship }
}

type CatalogCase = Pick<Case, 'id' | 'slug' | 'title' | 'companyName' | 'role' | 'durationMinutes' | 'brief' | 'expectedResult' | 'companyId' | 'companyLogo' | 'sourceKind' | 'publishedAt' | 'acceptingSubmissions' | 'submittedCount' | 'context'>
type CatalogRow = Omit<CaseRow, 'materials' | 'answer_kind' | 'ai_review_enabled'> & { companies: { name: string; logo: string | null } }

function mapCatalogCase(row: CatalogRow, submittedCount?: number): CatalogCase {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    companyName: row.companies.name,
    companyId: row.company_id,
    companyLogo: row.companies.logo,
    sourceKind: row.source_kind,
    publishedAt: row.published_at,
    acceptingSubmissions: row.accepting_submissions,
    submittedCount,
    context: row.brief.split('\n\n')[0],
    role: row.role,
    durationMinutes: row.duration_minutes,
    brief: row.brief,
    expectedResult: row.expected_result ?? row.answer_instructions,
  }
}

function mapSubmission(row: Pick<SubmissionRow, 'id' | 'case_id' | 'answer' | 'submitted_at' | 'status' | 'review' | 'rubric_version' | 'structured' | 'previous_submission_id'>): Submission {
  const submission = { id: row.id, caseId: row.case_id, answer: row.answer, submittedAt: row.submitted_at, rubricVersion: row.rubric_version, structured: row.structured, previousSubmissionId: row.previous_submission_id }
  if (row.status !== 'ready') return { ...submission, status: row.status, review: null }
  if (!row.review) throw new Error('Ready submission is missing its review')
  return { ...submission, status: row.status, review: row.review }
}

export function createJobLabSource(client: JobLabSupabase, userId: string | null) {
  function currentUser() {
    if (!userId) throw new Error('An authenticated session is required')
    return userId
  }

  type Functions = Database['public']['Functions']
  async function accountRpc<Name extends keyof Functions>(name: Name, args: Functions[Name]['Args']) {
    const { data, error } = await client.rpc(name, args)
    if (error) throw error
    // The database contract above describes each JSON response from the SQL RPCs.
    return data as Functions[Name]['Returns']
  }

  async function fetchStudentWorks(submissionId?: string) {
    if (!userId) return []
    const { data, error } = await client.rpc('student_portfolio', {
      p_expected_user_id: userId,
      p_submission_id: submissionId,
    })
    if (error) throw error
    return data
  }

  const cases = createWorkspaceRead(async () => {
    const { data, error } = await client.from('cases').select(catalogColumns).order('title').order('id')
    if (error) throw error
    return data
  })
  const counts = createWorkspaceRead(async () => {
    const { data, error } = await client.rpc('catalog_counts')
    if (error) throw error
    return data
  })
  const activity = createWorkspaceRead(async () => {
    if (!userId) return []
    const { data, error } = await client.rpc('case_activity', { p_expected_user_id: userId })
    if (error) throw error
    return data
  })
  const works = createWorkspaceRead(() => fetchStudentWorks())
  const invitations = createWorkspaceRead(async () => {
    if (!userId) return []
    const { data, error } = await client.rpc('student_invitations', { p_expected_user_id: userId })
    if (error) throw error
    return data
  })
  const companyWorkspaces = createWorkspaceRead(async () => {
    if (!userId) return []
    return accountRpc('company_dashboard', { p_expected_user_id: userId })
  })
  const companyInvitations = createWorkspaceRead(async () => {
    if (!userId) return []
    return accountRpc('company_invitations', { p_expected_user_id: userId })
  })
  const candidatesByCompany = new Map<string, ReturnType<typeof candidateList>>()

  function candidateList(companyId: string) {
    return createWorkspaceRead(() => accountRpc('company_candidates', {
      p_expected_user_id: currentUser(), p_company_id: companyId,
    }))
  }

  function invalidateCompanyRecruiting(companyId: string) {
    companyInvitations.invalidate()
    candidatesByCompany.get(companyId)?.invalidate()
  }

  return {
    userId,
    async listCases(includeCounts = true) {
      const [rows, totals] = await Promise.all([cases.read(), includeCounts ? counts.read() : undefined])
      return rows.map((row) => mapCatalogCase(row, totals?.[row.id] ?? 0))
    },
    peekCases() {
      const totals = counts.peek()
      return cases.peek()?.map((row) => mapCatalogCase(row, totals?.[row.id]))
    },
    peekCaseActivity: activity.peek,
    peekStudentWorks: works.peek,
    peekInvitations: invitations.peek,
    async getCase(slug) {
      const { data, error } = await client.from('cases').select(caseColumns).eq('slug', slug).maybeSingle()
      if (error) throw error
      return data ? {
        ...mapCatalogCase(data),
        materials: data.materials,
        aiReviewEnabled: data.ai_review_enabled,
        answerFormat: { kind: data.answer_kind, instructions: data.answer_instructions },
      } : null
    },
    async getProfileRole() {
      if (!userId) return null
      const { data, error } = await client.from('profiles').select('role').eq('id', userId).single()
      if (error) throw error
      return data.role
    },
    async getStudentProfile() {
      if (!userId) throw new Error('A student session is required')
      const [{ data, error }, account] = await Promise.all([
        client.from('profiles').select(profileColumns).eq('id', userId).eq('role', 'student').single(),
        client.auth.getUser(),
      ])
      if (error) throw error
      if (account.error || account.data.user?.id !== userId) throw new Error('A student session is required')
      return { profile: mapProfile(data), email: account.data.user.email ?? null }
    },
    async saveStudentProfile(profile: StudentProfile) {
      if (!userId) throw new Error('A student session is required')
      const { data, error } = await client.from('profiles').update({
        display_name: profile.displayName.trim(),
        direction: profile.direction.trim(),
        open_to_internship: profile.openToInternship,
      }).eq('id', userId).select(profileColumns).single()
      if (error) throw error
      return mapProfile(data)
    },
    listStudentWorks(submissionId?: string) {
      return submissionId ? fetchStudentWorks(submissionId) : works.read()
    },
    async listCompanyWorks() {
      if (!userId) return []
      const { data, error } = await client.rpc('company_portfolio', { p_expected_user_id: userId })
      if (error) throw error
      return data
    },
    listCompanyWorkspaces: companyWorkspaces.read,
    peekCompanyWorkspaces: companyWorkspaces.peek,
    async proposeCase(companyId, proposal) {
      if (!userId) throw new Error('A company session is required')
      const { data, error } = await client.rpc('propose_case', {
        p_expected_user_id: userId,
        p_company_id: companyId,
        p_title: proposal.title,
        p_role: proposal.role,
        p_brief: proposal.brief,
        p_materials: proposal.materials,
      })
      if (error) throw error
      companyWorkspaces.invalidate()
      return data
    },
    async sendWorkInvitation(work, kind) {
      if (!userId) throw new Error('A company session is required')
      const { data, error } = await client.rpc('send_work_invitation_kind', {
        p_expected_user_id: userId,
        p_company_id: work.companyId,
        p_portfolio_item_id: work.portfolioItemId,
        p_kind: kind,
      })
      if (error) throw error
      invalidateCompanyRecruiting(work.companyId)
      return data
    },
    async setPortfolioSharing(work: Pick<StudentWork, 'submissionId' | 'companyId'>, shared: boolean, shareReview: boolean) {
      if (!userId) throw new Error('A student session is required')
      const { error } = await client.rpc('set_work_access', {
        p_expected_user_id: userId,
        p_submission_id: work.submissionId,
        p_company_id: work.companyId,
        p_shared: shared,
        p_share_review: shareReview,
      })
      if (error) throw error
      works.invalidate()
    },
    async recordCaseView(caseId: string) {
      await client.rpc('record_case_view', { p_case_id: caseId })
    },
    getCompanyCase(companyId: string, caseId: string, proposal = false) {
      return accountRpc('company_case', { p_expected_user_id: currentUser(), p_company_id: companyId, p_case_id: caseId, p_proposal: proposal })
    },
    listCompanyCaseWorks(companyId: string, caseId: string) {
      return accountRpc('company_case_works', { p_expected_user_id: currentUser(), p_company_id: companyId, p_case_id: caseId })
    },
    getCompanyWork(companyId: string, caseId: string, submissionId: string) {
      return accountRpc('company_work_detail', { p_expected_user_id: currentUser(), p_company_id: companyId, p_case_id: caseId, p_submission_id: submissionId })
    },
    async saveCompanyCase(companyId: string, caseId: string, fields: CompanyCaseSettings) {
      const saved = await accountRpc('save_company_case', { p_expected_user_id: currentUser(), p_company_id: companyId, p_case_id: caseId, p_fields: fields })
      cases.invalidate()
      companyWorkspaces.invalidate()
      return saved
    },
    async saveCompanyProfile(companyId: string, fields: CompanyProfile) {
      const saved = await accountRpc('save_company_profile', { p_expected_user_id: currentUser(), p_company_id: companyId, p_fields: fields })
      cases.invalidate()
      companyWorkspaces.invalidate()
      return saved
    },
    getStudentResume() {
      return accountRpc('student_resume', { p_expected_user_id: currentUser() })
    },
    saveStudentResume(fields: StudentResume) {
      return accountRpc('save_student_resume', { p_expected_user_id: currentUser(), p_fields: fields })
    },
    getPublicResume(token: string) {
      return accountRpc('public_resume', { p_token: token })
    },
    getCandidate(companyId: string, studentId: string) {
      return accountRpc('company_candidate', { p_expected_user_id: currentUser(), p_company_id: companyId, p_student_id: studentId })
    },
    async cancelInvitation(companyId: string, invitationId: string) {
      const status = await accountRpc('cancel_company_invitation', { p_expected_user_id: currentUser(), p_company_id: companyId, p_invitation_id: invitationId })
      invalidateCompanyRecruiting(companyId)
      return status
    },
    async removeCancelledInvitation(companyId: string, invitationId: string) {
      const removed = await accountRpc('remove_cancelled_company_invitation', {
        p_expected_user_id: currentUser(), p_company_id: companyId, p_invitation_id: invitationId,
      })
      if (!removed) throw new Error('Cancelled invitation is unavailable')
      companyInvitations.invalidate()
    },
    listCandidates(companyId: string) {
      let read = candidatesByCompany.get(companyId)
      if (!read) {
        read = candidateList(companyId)
        candidatesByCompany.set(companyId, read)
      }
      return read.read()
    },
    peekCandidates(companyId: string) {
      return candidatesByCompany.get(companyId)?.peek()
    },
    async setCandidateFavorite(companyId: string, studentId: string, favorite: boolean) {
      const saved = await accountRpc('set_candidate_favorite', { p_expected_user_id: currentUser(), p_company_id: companyId, p_student_id: studentId, p_favorite: favorite })
      candidatesByCompany.get(companyId)?.invalidate()
      return saved
    },
    async sendCandidateInvitation(companyId: string, studentId: string, kind: Invitation['kind']) {
      const id = await accountRpc('send_candidate_invitation', { p_expected_user_id: currentUser(), p_company_id: companyId, p_student_id: studentId, p_kind: kind })
      invalidateCompanyRecruiting(companyId)
      return id
    },
    async getDraft(caseId) {
      if (!userId) return null
      const { data, error } = await client.from('drafts')
        .select('case_id, answer, updated_at, version, structured, previous_submission_id').eq('student_id', userId).eq('case_id', caseId).maybeSingle()
      if (error) throw error
      return data ? { caseId: data.case_id, answer: data.answer, updatedAt: data.updated_at, version: data.version, structured: data.structured, previousSubmissionId: data.previous_submission_id } : null
    },
    async saveDraft(caseId, snapshot, version) {
      if (!userId) throw new Error('A student session is required')
      const { data, error } = await client.rpc('save_draft_snapshot', {
        p_case_id: caseId,
        p_answer: snapshot.answer,
        p_expected_user_id: userId,
        p_version: version,
        p_structured: snapshot.structured ?? null,
        p_previous_submission_id: snapshot.previousSubmissionId ?? null,
      })
      if (error) throw error
      activity.invalidate()
      return data
    },
    async submitAnswer(caseId, snapshot, requestId, draftVersion) {
      if (!userId) throw new Error('A student session is required')
      const args = { p_case_id: caseId, p_answer: snapshot.answer, p_expected_user_id: userId, p_request_id: requestId }
      const { data, error } = draftVersion === undefined
        ? await client.rpc('submit_answer', args)
        : await client.rpc('submit_answer_snapshot', {
          ...args,
          p_structured: snapshot.structured ?? null,
          p_previous_submission_id: snapshot.previousSubmissionId ?? null,
          p_draft_version: draftVersion,
        })
      if (error) throw error
      activity.invalidate()
      works.invalidate()
      counts.invalidate()
      return data
    },
    async deleteSubmission(submissionId: string) {
      await accountRpc('delete_own_submission', { p_expected_user_id: currentUser(), p_submission_id: submissionId })
      activity.invalidate()
      works.invalidate()
      counts.invalidate()
      invitations.invalidate()
    },
    listCaseActivity: activity.read,
    async requestReview(submissionId) {
      if (!userId) throw new Error('A student session is required')
      const { data, error } = await client.functions.invoke<ReviewResponse>('review-submission', {
        body: { submission_id: submissionId }, timeout: 95_000,
      })
      activity.invalidate()
      works.invalidate()
      if (error) throw error
      if (data?.status === 'processing' || (data?.status === 'ready' && Array.isArray(data.review?.criteria) && data.review.criteria.length > 0)) return data
      throw new ReviewResponseError('Review response is missing')
    },
    async getSubmission(submissionId, signal?: AbortSignal) {
      if (!userId) return null
      const query = client.from('submissions')
        .select(submissionColumns).eq('user_id', userId).eq('id', submissionId)
      const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle()
      if (error) throw error
      return data ? mapSubmission(data) : null
    },
    async getLatestSubmission(caseId) {
      if (!userId) return null
      const { data, error } = await client.from('submissions')
        .select(submissionColumns).eq('user_id', userId).eq('case_id', caseId)
        .order('submitted_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle()
      if (error) throw error
      return data ? mapSubmission(data) : null
    },
    async getPortfolioItem(submissionId) {
      const [work] = await fetchStudentWorks(submissionId)
      return work?.portfolioItem ?? null
    },
    listCompanyInvitations: companyInvitations.read,
    peekCompanyInvitations: companyInvitations.peek,
    async respondToInvitation(invitationId, status) {
      if (!userId) throw new Error('A student session is required')
      const { data, error } = await client.rpc('respond_work_invitation', {
        p_expected_user_id: userId, p_invitation_id: invitationId, p_status: status,
      })
      if (error) throw error
      invitations.invalidate()
      return data
    },
    listInvitations: invitations.read,
    getInvitationCompany(invitationId: string) {
      return accountRpc('student_invitation_company', { p_expected_user_id: currentUser(), p_invitation_id: invitationId })
    },
  } satisfies JobLabReader & Record<string, unknown> & {
    userId: string | null
    listCases(includeCounts?: boolean): Promise<CatalogCase[]>
    getProfileRole(): Promise<ProfileRole | null>
    getStudentProfile(): Promise<{ profile: StudentProfile; email: string | null }>
    saveStudentProfile(profile: StudentProfile): Promise<StudentProfile>
    listStudentWorks(submissionId?: string): Promise<StudentWork[]>
    listCompanyWorks(): Promise<CompanyWork[]>
    listCompanyWorkspaces(): Promise<CompanyWorkspace[]>
    proposeCase(companyId: string, proposal: CaseProposalInput): Promise<CaseProposal>
    listCompanyInvitations(): Promise<CompanyInvitation[]>
    respondToInvitation(invitationId: string, status: 'accepted' | 'declined'): Promise<Invitation['status']>
    sendWorkInvitation(work: Pick<CompanyWork, 'companyId' | 'portfolioItemId'>, kind: Invitation['kind']): Promise<string>
    setPortfolioSharing(work: Pick<StudentWork, 'submissionId' | 'companyId'>, shared: boolean, shareReview: boolean): Promise<void>
    listCaseActivity(): Promise<CaseActivity[]>
    saveDraft(caseId: string, snapshot: AnswerSnapshot, version: number | null): Promise<DraftSave>
    submitAnswer(caseId: string, snapshot: AnswerSnapshot, requestId: string, draftVersion?: number | null): Promise<string>
    requestReview(submissionId: string): Promise<ReviewResponse>
    getLatestSubmission(caseId: string): Promise<Submission | null>
  }
}

export type JobLabSource = ReturnType<typeof createJobLabSource>
