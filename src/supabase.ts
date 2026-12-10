import { createClient } from '@supabase/supabase-js'
import type { Case, CompanyWork, DraftSave, JobLabReader, Review, StudentProfile, StudentWork, Submission, SubmissionStatus } from './contracts'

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
  published_at: string | null
  ai_review_enabled: boolean
}

type SubmissionRow = {
  id: string
  user_id: string
  case_id: string
  answer: string
  submitted_at: string
  status: SubmissionStatus
  review: Review | null
  rubric_version: number | null
}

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
      companies: ReadTable<{ id: string; name: string }>
      profiles: Omit<ReadTable<{ id: string; role: ProfileRole } & ProfileFields>, 'Update'> & { Update: ProfileFields }
      drafts: ReadTable<{ id: string; student_id: string; case_id: string; answer: string; updated_at: string; version: number }>
      submissions: ReadTable<SubmissionRow>
    }
    Views: Record<never, never>
    Functions: {
      save_draft: {
        Args: { p_case_id: string; p_answer: string; p_expected_user_id: string; p_version: number | null }
        Returns: DraftSave
      }
      submit_answer: {
        Args: { p_case_id: string; p_answer: string; p_expected_user_id: string; p_request_id: string }
        Returns: string
      }
      student_portfolio: {
        Args: { p_expected_user_id: string; p_submission_id?: string }
        Returns: StudentWork[]
      }
      company_portfolio: {
        Args: { p_expected_user_id: string }
        Returns: CompanyWork[]
      }
      set_portfolio_sharing: {
        Args: { p_expected_user_id: string; p_submission_id: string; p_company_id: string; p_shared: boolean }
        Returns: undefined
      }
    }
  }
}

export function getSupabaseConnection() {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim()
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

  if (!url && !key) return { mode: 'demo' } as const

  if (url && key?.startsWith('sb_publishable_') && key.length > 'sb_publishable_'.length) {
    try {
      const client = createClient<Database>(url, key, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      })
      return { mode: 'supabase', client } as const
    } catch {
      return { mode: 'invalid' } as const
    }
  }

  return { mode: 'invalid' } as const
}

export type JobLabSupabase = ReturnType<typeof createClient<Database>>

const catalogColumns = 'id, slug, title, role, duration_minutes, brief, companies!inner(name)'
const caseColumns = `${catalogColumns}, materials, answer_instructions, ai_review_enabled` as const
const submissionColumns = 'id, case_id, answer, submitted_at, status, review, rubric_version'
const profileColumns = 'display_name, direction, open_to_internship'

function mapProfile(row: ProfileFields): StudentProfile {
  return { displayName: row.display_name, direction: row.direction, openToInternship: row.open_to_internship }
}

type CatalogCase = Pick<Case, 'id' | 'slug' | 'title' | 'companyName' | 'role' | 'durationMinutes' | 'brief'>
type CatalogRow = Omit<CaseRow, 'company_id' | 'published_at' | 'materials' | 'answer_instructions' | 'ai_review_enabled'> & { companies: { name: string } }

function mapCatalogCase(row: CatalogRow): CatalogCase {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    companyName: row.companies.name,
    role: row.role,
    durationMinutes: row.duration_minutes,
    brief: row.brief,
  }
}

function mapSubmission(row: Pick<SubmissionRow, 'id' | 'case_id' | 'answer' | 'submitted_at' | 'status' | 'review' | 'rubric_version'>): Submission {
  const submission = { id: row.id, caseId: row.case_id, answer: row.answer, submittedAt: row.submitted_at, rubricVersion: row.rubric_version }
  if (row.status !== 'ready') return { ...submission, status: row.status, review: null }
  if (!row.review) throw new Error('Ready submission is missing its review')
  return { ...submission, status: row.status, review: row.review }
}

export function createJobLabSource(client: JobLabSupabase, userId: string | null) {
  async function listStudentWorks(submissionId?: string) {
    if (!userId) return []
    const { data, error } = await client.rpc('student_portfolio', {
      p_expected_user_id: userId,
      p_submission_id: submissionId,
    })
    if (error) throw error
    return data
  }

  return {
    userId,
    async listCases() {
      const { data, error } = await client.from('cases').select(catalogColumns).order('title').order('id')
      if (error) throw error
      return data.map(mapCatalogCase)
    },
    async getCase(slug) {
      const { data, error } = await client.from('cases').select(caseColumns).eq('slug', slug).maybeSingle()
      if (error) throw error
      return data ? {
        ...mapCatalogCase(data),
        materials: data.materials,
        aiReviewEnabled: data.ai_review_enabled,
        answerFormat: { kind: 'text', instructions: data.answer_instructions },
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
    listStudentWorks,
    async listCompanyWorks() {
      if (!userId) return []
      const { data, error } = await client.rpc('company_portfolio', { p_expected_user_id: userId })
      if (error) throw error
      return data
    },
    async setPortfolioSharing(work: Pick<StudentWork, 'submissionId' | 'companyId'>, shared: boolean) {
      if (!userId) throw new Error('A student session is required')
      const { error } = await client.rpc('set_portfolio_sharing', {
        p_expected_user_id: userId,
        p_submission_id: work.submissionId,
        p_company_id: work.companyId,
        p_shared: shared,
      })
      if (error) throw error
    },
    async getDraft(caseId) {
      if (!userId) return null
      const { data, error } = await client.from('drafts')
        .select('case_id, answer, updated_at, version').eq('student_id', userId).eq('case_id', caseId).maybeSingle()
      if (error) throw error
      return data ? { caseId: data.case_id, answer: data.answer, updatedAt: data.updated_at, version: data.version } : null
    },
    async saveDraft(caseId, answer, version) {
      if (!userId) throw new Error('A student session is required')
      const { data, error } = await client.rpc('save_draft', {
        p_case_id: caseId,
        p_answer: answer,
        p_expected_user_id: userId,
        p_version: version,
      })
      if (error) throw error
      return data
    },
    async submitAnswer(caseId, answer, requestId) {
      if (!userId) throw new Error('A student session is required')
      const { data, error } = await client.rpc('submit_answer', {
        p_case_id: caseId,
        p_answer: answer,
        p_expected_user_id: userId,
        p_request_id: requestId,
      })
      if (error) throw error
      return data
    },
    async requestReview(submissionId) {
      if (!userId) throw new Error('A student session is required')
      const { error } = await client.functions.invoke('review-submission', { body: { submissionId } })
      if (error) throw error
    },
    async getSubmission(submissionId) {
      if (!userId) return null
      const { data, error } = await client.from('submissions')
        .select(submissionColumns).eq('user_id', userId).eq('id', submissionId).maybeSingle()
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
      const [work] = await listStudentWorks(submissionId)
      return work?.portfolioItem ?? null
    },
    async listInvitations() { return [] },
  } satisfies JobLabReader & {
    userId: string | null
    listCases(): Promise<CatalogCase[]>
    getProfileRole(): Promise<ProfileRole | null>
    getStudentProfile(): Promise<{ profile: StudentProfile; email: string | null }>
    saveStudentProfile(profile: StudentProfile): Promise<StudentProfile>
    listStudentWorks(submissionId?: string): Promise<StudentWork[]>
    listCompanyWorks(): Promise<CompanyWork[]>
    setPortfolioSharing(work: Pick<StudentWork, 'submissionId' | 'companyId'>, shared: boolean): Promise<void>
    saveDraft(caseId: string, answer: string, version: number | null): Promise<DraftSave>
    submitAnswer(caseId: string, answer: string, requestId: string): Promise<string>
    requestReview(submissionId: string): Promise<void>
    getLatestSubmission(caseId: string): Promise<Submission | null>
  }
}

export type JobLabSource = ReturnType<typeof createJobLabSource>
