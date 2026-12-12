import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, BriefcaseBusiness, Check, Clock3, FileText, FolderOpen, Grid2X2, GraduationCap, LayoutDashboard, LibraryBig, List, Mail, PanelLeftClose, PanelLeftOpen, Search, SlidersHorizontal, UsersRound } from 'lucide-react'
import { ToggleGroup } from 'radix-ui'
import { Button } from '@/components/ui/button'
import { CatalogSelect } from '@/components/ui/catalog-select'
import { Card } from '@/components/ui/card'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Toaster } from '@/components/ui/sonner'
import { Brand, BrandImage, ThemeToggle } from '@/components/ui/brand'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { toast } from 'sonner'
import { companyCaseBrand } from './company-catalog'
import { UnitEconomicsSource } from './components/cases/UnitEconomics'
import './company-cases.css'
import { AnswerFields } from './components/cases/AnswerFields'
import { AnswerView } from './components/cases/AnswerView'
import { answerChecklist, initialSnapshot, sameSnapshot } from './answer-formats'
import { demoReceipts, getDemoDraft, getDemoSubmission, listDemoActivity } from './demo-workspace'
import type { Case, CaseActivity, Submission } from './contracts'
import { cases as demoCases } from './catalog'
import { demoProfile, demoSubmission } from './demo-data'
import { loadDashboardData } from './dashboard-data'
import { PortfolioReview, StudentPortfolio, WorkSharing } from './Portfolio'
import { useWorkspaceLoad } from './use-workspace-load'
import { ProfileImage, ResumeCard } from './Resume'
import { StudentDashboard } from './StudentDashboard'
import { currentDraft, hasUnsubmittedDraft } from './student-progress'
import { AttemptComparison, SubmissionReview, workDate as date } from './SubmissionReview'
import { getFallbackReview } from './review-fallback'
import { DeleteSubmissionButton } from './DeleteSubmissionButton'
import type { JobLabSource } from './supabase'
import { useCaseAnswer } from './use-case-answer'
import { useCatalogMotion } from './use-catalog-motion'
import { loadWorkspace, type Workspace } from './workspace'
import { caseLink, catalogLink, companyLink, companyWorksLink, dashboardLink, profileLink, publicResumeLink, studentInvitationsLink, studentWorksLink } from './urls'

const CaseFunnel = lazy(() => import('./components/cases/Funnel').then(({ CaseFunnel }) => ({ default: CaseFunnel })))
const CompanyPortfolio = lazy(() => import('./Company').then(({ CompanyPortfolio }) => ({ default: CompanyPortfolio })))

function trainingCover(role: string) {
  if (/разработ|javascript/i.test(role)) return 'javascript'
  if (/начинающий маркетолог/i.test(role)) return 'junior-marketing'
  if (/маркет/i.test(role)) return 'marketing'
  if (/дизайн/i.test(role)) return 'design'
  return 'analytics'
}
const statuses = { ready: 'Разбор готов', pending: 'В очереди', processing: 'Идёт разбор', failed: 'Разбор завершился ошибкой' }

export type DraftAccess = 'demo' | 'guest' | 'loading' | 'student' | 'company' | 'unassigned' | 'error'
const draftMessages = {
  guest: 'Войдите, чтобы начать работу над черновиком.',
  loading: 'Загружаем профиль…',
  company: 'Черновики доступны студентам.',
  unassigned: 'Черновики доступны студентам.',
  error: 'Не удалось загрузить профиль. Обновите страницу.',
}
const saveMessages = {
  idle: '',
  waiting: 'Есть изменения. Скоро сохраним черновик.',
  saving: 'Сохраняем черновик…',
  saved: 'Черновик сохранён.',
  error: 'Не удалось сохранить черновик.',
  conflict: 'На сервере есть другая версия. Ваш ответ сохранён в редакторе.',
}

const mobileLayout = window.matchMedia('(max-width: 760px)')
function subscribeToLayout(listener: () => void) {
  mobileLayout.addEventListener('change', listener)
  return () => mobileLayout.removeEventListener('change', listener)
}
const isMobileLayout = () => mobileLayout.matches
const sidebarPreferenceKey = 'joblab-sidebar-collapsed'

const practiceStates = { all: 'Весь прогресс', new: 'Новые', draft: 'В работе', submitted: 'Отправленные', ready: 'С разбором' }

type CatalogState = keyof typeof practiceStates
type CatalogCase = Awaited<ReturnType<JobLabSource['listCases']>>[number]

function Catalog({ source, query, setQuery, student, company }: {
  source?: JobLabSource
  query: string
  setQuery: (value: string) => void
  student: boolean
  company: boolean
}) {
  const [catalog, setCatalog] = useState<CatalogCase[] | 'error' | null>(() => source ? source.peekCases() ?? null : demoCases.map((item) => ({
    ...item, submittedCount: demoReceipts(item.id).length + Number(item.id === demoSubmission.caseId),
  })))
  const [activity, setActivity] = useState<CaseActivity[] | 'error'>(() => source
    ? (student ? source.peekCaseActivity() : undefined) ?? [] : listDemoActivity(demoCases))
  const [role, setRole] = useState('all')
  const [filter, setFilter] = useState<CatalogState>('all')
  const [origin, setOrigin] = useState('all')
  const [availability, setAvailability] = useState('all')
  const [sort, setSort] = useState('new')
  const [revision, setRevision] = useState(0)
  const [view, setView] = useState('grid')
  const mobile = useSyncExternalStore(subscribeToLayout, isMobileLayout)
  const results = useRef<HTMLDivElement>(null)
  const casesHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (!source) return
    let active = true
    void source.listCases().then((cases) => { if (active) setCatalog(cases) })
      .catch(() => { if (active) setCatalog((current) => current ?? 'error') })
    if (student) void source.listCaseActivity().then((entries) => { if (active) setActivity(entries) })
      .catch(() => { if (active) setActivity('error') })
    return () => { active = false }
  }, [source, student, revision])

  const cases = Array.isArray(catalog) ? catalog : []
  const byCase = new Map((activity === 'error' ? [] : activity).map((item) => [item.caseId, item]))
  const entries = cases.map((item) => {
    const activity = byCase.get(item.id)
    const draft = student || !source ? currentDraft(item.id, activity, source?.userId) : activity?.draft
    const submission = activity?.submission
    const state: CatalogState = hasUnsubmittedDraft(draft, submission)
      ? 'draft' : submission?.status === 'ready' ? 'ready' : submission ? 'submitted' : 'new'
    return { item, draft, state, submission }
  })
  const recent = entries.filter(({ item, state }) => state === 'draft' && item.acceptingSubmissions !== false)
    .sort((left, right) => (right.draft?.updatedAt ?? '').localeCompare(left.draft?.updatedAt ?? ''))[0]
  const complete = entries.filter(({ item }) => byCase.get(item.id)?.completed).length
  const key = query.trim().toLocaleLowerCase('ru')
  const roles = [...new Set(cases.map((item) => item.role))]
  const sourceOf = (item: CatalogCase) => item.sourceKind ?? 'training'
  const available = (item: CatalogCase) => item.acceptingSubmissions !== false
  const shown = entries.filter(({ item, state }) => (role === 'all' || item.role === role) &&
    (origin === 'all' || origin === sourceOf(item)) && (filter === 'all' || filter === state) &&
    (availability === 'all' || available(item) === (availability === 'open')) &&
    [item.title, item.companyName, item.role, companyCaseBrand(item)?.industry ?? '', item.brief, item.expectedResult ?? ''].some((value) => value.toLocaleLowerCase('ru').includes(key)))
    .sort(({ item: left }, { item: right }) => {
      const newest = (right.publishedAt ?? '').localeCompare(left.publishedAt ?? '')
      const order = sort === 'popular' ? (right.submittedCount ?? 0) - (left.submittedCount ?? 0)
        : sort === 'short' ? left.durationMinutes - right.durationMinutes : newest
      return order || newest || left.title.localeCompare(right.title, 'ru') || left.id.localeCompare(right.id)
    })
  const sections = [
    { kind: 'company', title: 'Кейсы от компаний Кыргызстана' },
    { kind: 'training', title: 'Учебные кейсы для практики' },
  ].map((group) => ({ ...group, entries: shown.filter(({ item }) => sourceOf(item) === group.kind) }))

  const layoutKey = (mobile ? 'mobile' : view) + ':' + shown.map(({ item }) => item.id).join(',')
  useCatalogMotion(results, layoutKey, Array.isArray(catalog))

  if (catalog === null) return <Loading label="Загружаем каталог" />
  if (catalog === 'error') return <div role="alert"><p>Не удалось загрузить каталог.</p>
    <Button variant="outline" onClick={() => { setCatalog(null); setRevision((value) => value + 1) }}>Повторить</Button></div>

  function reset() { setRole('all'); setOrigin('all'); setAvailability('all'); setFilter('all'); setSort('new'); setQuery('') }

  const filters = <div className="catalog-filters" role="group" aria-label="Фильтры каталога">
    <SlidersHorizontal className="filters-mark" size={18} aria-hidden="true" />
    <CatalogSelect label="Все роли" value={role} openBelow={company} options={[{ value: 'all', label: 'Все роли' }, ...roles.map((value) => ({ value, label: value }))]} onChange={setRole} />
    <CatalogSelect label="Источник кейса" value={origin} openBelow={company} options={[
      { value: 'all', label: 'Все источники' }, { value: 'company', label: 'Реальная компания' }, { value: 'training', label: 'Учебный кейс' },
    ]} onChange={setOrigin} />
    <CatalogSelect label="Статус приёма" value={availability} openBelow={company} options={[
      { value: 'all', label: 'Все статусы' }, { value: 'open', label: 'Открыт для решений' }, { value: 'closed', label: 'Приём закрыт' },
    ]} onChange={setAvailability} />
    {(student || !source) && <CatalogSelect label="Мой прогресс" value={filter}
      options={(Object.keys(practiceStates) as CatalogState[]).map((value) => ({ value, label: practiceStates[value] }))} onChange={setFilter} />}
    <CatalogSelect label="Сортировка" value={sort} openBelow={company} options={[
      { value: 'new', label: 'Сначала новые' }, { value: 'popular', label: 'Популярные' }, { value: 'short', label: 'Короче по времени' },
    ]} onChange={setSort} />
    {(role !== 'all' || origin !== 'all' || availability !== 'all' || filter !== 'all' || query || sort !== 'new')
      && <Button type="button" variant="ghost" onClick={reset}>Сбросить фильтры</Button>}
  </div>

  return <div className="catalog-page">
    <div className="intro catalog-intro">
      <div>
        <h1>Каталог кейсов</h1>
        <p>{company ? 'Посмотрите опубликованные задания компаний и учебные кейсы.' : 'Задачи компаний и учебные кейсы для первых работ в портфолио.'}</p>
        {!mobile && catalog.length > 0 && filters}
      </div>
      {(student || !source) && catalog.length > 0 && activity !== 'error' && <div className="catalog-progress">
        <span>С разбором <strong>{complete} из {catalog.length}</strong></span>
        <Progress value={complete} max={catalog.length} aria-label="Кейсы с готовым разбором" />
      </div>}
    </div>
    {activity === 'error' && <p role="alert">Не удалось загрузить ваш прогресс. Обновите страницу.</p>}
    {mobile && !company && !recent && catalog.length > 0 && !key && <section className="practice-banner" aria-labelledby="practice-heading">
      <div className="practice-banner-content">
        <h2 id="practice-heading">Попробуйте себя в новой роли</h2>
        <Button type="button" onClick={() => casesHeading.current?.focus()}>К списку кейсов <ArrowDown /></Button>
      </div>
      <img src={import.meta.env.BASE_URL + 'images/practice-desk.webp'} alt="" width="920" height="613" />
    </section>}
    {recent && <section className="featured">
      <div><p className="context"><FileText size={16} aria-hidden="true" /> Продолжить работу</p>
        <h2>{recent.item.title}</h2>
        <Button asChild className="resume" data-glass-tone="soft"><a href={caseLink(recent.item.slug)}>Продолжить <ArrowRight /></a></Button>
      </div>
      <div className="featured-art" aria-hidden="true"><span /><span /><span /><span /><span /><span /></div>
    </section>}
    <section className="cases-section" aria-labelledby="cases-heading">
      <div className="section-heading">
        <h2 id="cases-heading" ref={casesHeading} tabIndex={-1}>Кейсы для практики</h2>
        <div className="catalog-view">
          <span className="muted" aria-live="polite">Найдено: {shown.length}</span>
          {!mobile && shown.length > 0 && <ToggleGroup.Root className="view-toggle" type="single" value={view}
            onValueChange={(value) => { if (value) setView(value) }} aria-label="Вид каталога">
            <ToggleGroup.Item data-glass-tone="selection" value="grid" aria-label="Сетка"><Grid2X2 size={18} aria-hidden="true" /></ToggleGroup.Item>
            <ToggleGroup.Item data-glass-tone="selection" value="list" aria-label="Список"><List size={20} aria-hidden="true" /></ToggleGroup.Item>
          </ToggleGroup.Root>}
        </div>
        <div className="mobile-filters">
          <Sheet>
            <SheetTrigger asChild><Button variant="outline"><SlidersHorizontal aria-hidden="true" />Фильтры</Button></SheetTrigger>
            <SheetContent className="filter-sheet">
              <SheetTitle>Фильтры каталога</SheetTitle>
              <SheetDescription>Выберите параметры поиска.</SheetDescription>
              {filters}
              <SheetClose asChild><Button>Показать кейсы</Button></SheetClose>
            </SheetContent>
          </Sheet>
        </div>
      </div>
      {shown.length ? <div className="portfolio-stack" ref={results}>{sections.filter((group) => group.entries.length > 0).map((group) =>
        <section key={group.kind} className="portfolio-stack" aria-labelledby={'source-' + group.kind}>
          <h3 id={'source-' + group.kind}>{group.title}</h3>
          <div className="case-grid" data-view={mobile ? undefined : view}>{group.entries.map(({ item, state, submission }) => {
            const companyCase = group.kind === 'company'
            const brand = companyCaseBrand(item)
            const cover = companyCase ? undefined : trainingCover(item.role)
            const open = available(item)
            const previous = open && state === 'draft' ? undefined : submission?.id
            const action = company ? 'Открыть кейс' : open && state === 'draft' ? 'Продолжить'
              : submission?.status === 'ready' ? 'Открыть разбор' : submission ? 'Открыть решение' : 'Начать'
            return <Card key={item.id} className="case-card" data-company-case={companyCase || undefined}>
              {cover && <img className="case-cover" data-cover={cover} src={import.meta.env.BASE_URL + 'images/training/' + cover + '.jpg'}
                alt="" width={736} height={414} loading="lazy" decoding="async" />}
              <div className="case-card-content">
                <div className="case-caption">
                  <span className="source-mark">
                    {group.kind === 'training' ? <span className="case-icon" data-training="true"><GraduationCap size={22} aria-hidden="true" /></span>
                      : item.companyLogo || !brand ? <ProfileImage name={item.companyName} image={item.companyLogo} />
                        : <img className="company-case-logo" src={brand.logo} alt="" width={48} height={48} loading="lazy" />}
                    <span><strong>{companyCase ? item.companyName : 'Учебный кейс'}</strong>
                      {brand && <span>{brand.industry}</span>}</span>
                  </span>
                  <span className="case-duration"><Clock3 size={15} aria-hidden="true" />{item.durationMinutes} мин</span>
                </div>
                <p className="case-role">{item.role}</p>
                <h4>{item.title}</h4>
                <p>{item.context ?? item.brief}</p>
                {!companyCase && <p><strong>Нужно сделать:</strong>{' '}{item.expectedResult ?? item.brief}</p>}
                {!source && submission?.id === demoSubmission.id && <p className="demo-note">Пример разбора</p>}
                <div className="case-status-row"><span className="status-badge" data-closed={!open}>{open ? 'Открыт для решений' : 'Приём закрыт'}</span>
                  {!!item.submittedCount && <span>Решений отправлено: {item.submittedCount}</span>}
                </div>
                <div className="case-footer">
                  {!company && !open && !previous ? <>
                    <Button type="button" className="case-action" disabled aria-describedby={'closed-' + item.id}>Начать</Button>
                    <span id={'closed-' + item.id}>Компания закрыла приём решений.</span>
                  </> : <Button asChild className="case-action" data-glass-tone={state === 'draft' ? 'soft' : undefined}>
                    <a href={caseLink(item.slug, previous)} aria-label={action + ': ' + item.title}>{action} <ArrowRight /></a>
                  </Button>}
                </div>
              </div>
            </Card>
          })}</div>
        </section>)}</div> : <Card className="panel empty">
        <p>{catalog.length ? 'По этому запросу кейсов нет.' : 'Опубликованных кейсов пока нет.'}</p>
        {catalog.length > 0 && <Button variant="outline" onClick={reset}>Сбросить фильтры</Button>}
      </Card>}
    </section>
  </div>
}

function Loading({ label, detail = false }: { label: string; detail?: boolean }) {
  return <div role="status" className={detail ? 'editor-grid' : undefined}>
    <span className="sr-only">{label}</span>
    <Skeleton className="loading-panel" />
    {detail && <Skeleton className="loading-panel" />}
  </div>
}

function Editor({ slug, initialTab, submissionId, source, draftAccess }: {
  slug: string
  initialTab: string
  submissionId?: string
  source?: JobLabSource
  draftAccess: DraftAccess
}) {
  const readOnly = draftAccess === 'company'
  const [result, setResult] = useState<{ workspace: Workspace | null } | { error: true } | null>(null)
  useEffect(() => {
    let active = true
    const item = source ? undefined : demoCases.find((entry) => entry.slug === slug)
    const load = source ? readOnly
      ? source.getCase(slug).then((jobCase) => jobCase ? { jobCase, draft: null, submission: null } : null)
      : loadWorkspace(source, slug, submissionId)
      : Promise.resolve(item ? {
        jobCase: item, draft: getDemoDraft(item.id), submission: getDemoSubmission(item.id, submissionId),
      } : null)
    void load.then((workspace) => { if (active) setResult({ workspace }) })
      .catch(() => { if (active) setResult({ error: true }) })
    return () => { active = false }
  }, [slug, submissionId, source, readOnly])

  useEffect(() => {
    if (source && draftAccess === 'student' && result && 'workspace' in result && result.workspace && !submissionId) {
      void source.recordCaseView(result.workspace.jobCase.id).catch(() => {})
    }
  }, [draftAccess, result, source, submissionId])

  return <>
    <a className="back-link" href={catalogLink}><ArrowLeft size={18} aria-hidden="true" /> Все кейсы</a>
    {!result ? <Loading label="Загружаем кейс" detail />
      : 'error' in result ? <p role="alert">Не удалось загрузить кейс. Обновите страницу или вернитесь в каталог.</p>
        : result.workspace ? (readOnly
          ? <><CasePreviewHeading jobCase={result.workspace.jobCase} /><CaseMaterials jobCase={result.workspace.jobCase} /></>
          : <EditorContents workspace={result.workspace} initialTab={initialTab} source={source} draftAccess={draftAccess} />)
          : <div className="intro editor-intro"><h1>Кейс не найден</h1><p>Проверьте ссылку или выберите опубликованный кейс в каталоге.</p></div>}
  </>
}

function CaseMaterials({ jobCase }: { jobCase: Case }) {
  return <Card className="panel brief-panel">
    <h2>Задание</h2>
    <h3>Контекст и цель</h3><p className="case-copy">{jobCase.brief}</p>
    <h3>Ожидаемый результат</h3><p className="case-copy">{jobCase.expectedResult ?? jobCase.answerFormat.instructions}</p>
    {jobCase.answerFormat.kind === 'unit-economics' && <UnitEconomicsSource />}
    <h3>Материалы и ограничения</h3>
    <Accordion type="multiple" defaultValue={jobCase.materials.slice(0, 1).map(({ id }) => id)}>
      {jobCase.materials.map((material) => <AccordionItem key={material.id} value={material.id}>
        <AccordionTrigger>{material.title}</AccordionTrigger>
        <AccordionContent>
          {material.format === 'code' ? <pre className="case-code"><code>{material.content}</code></pre>
            : <p className="case-copy">{material.id === 'funnel' && jobCase.slug === 'mobile-checkout-funnel'
              ? material.content.split('\n\n')[0] : material.content}</p>}
          {material.id === 'funnel' && jobCase.slug === 'mobile-checkout-funnel' &&
            <Suspense fallback={<Skeleton className="funnel-placeholder" />}><CaseFunnel /></Suspense>}
        </AccordionContent>
      </AccordionItem>)}
    </Accordion>
  </Card>
}

function CompanyCaseBanner({ jobCase }: { jobCase: Case }) {
  const brand = companyCaseBrand(jobCase)
  return brand ? <img className="company-case-banner" src={brand.banner} alt="" /> : null
}

function CasePreviewHeading({ jobCase }: { jobCase: Case }) {
  return <><CompanyCaseBanner jobCase={jobCase} /><div className="intro editor-intro"><p>{jobCase.role}</p><h1>{jobCase.title}</h1>
    <p>{jobCase.companyName}{jobCase.durationMinutes > 0 && ' · ' + jobCase.durationMinutes + ' мин'}</p></div></>
}

function StudentCasePreview({ jobCase }: { jobCase: Case }) {
  const mobile = useSyncExternalStore(subscribeToLayout, isMobileLayout)
  const [tab, setTab] = useState('materials')
  const materials = <CaseMaterials jobCase={jobCase} />
  const answer = <Card className="panel answer-panel">
    <h2>Ваш ответ</h2>
    <p className="case-copy">{jobCase.answerFormat.instructions}</p>
    <fieldset className="preview-fields" disabled>
      <AnswerFields jobCase={jobCase} snapshot={initialSnapshot(jobCase, null)} disabled onChange={() => {}} />
    </fieldset>
  </Card>
  return <>
    <div className="preview-banner" role="status">Режим предпросмотра — вы видите кейс так, как его видит студент. Отправка решения недоступна.</div>
    <CasePreviewHeading jobCase={jobCase} />
    {mobile ? <Tabs value={tab} onValueChange={setTab} className="editor-tabs">
      <TabsList aria-label="Предпросмотр кейса" className="workspace-tabs">
        <TabsTrigger value="materials">Задание</TabsTrigger><TabsTrigger value="answer">Решение</TabsTrigger>
      </TabsList>
      <TabsContent value="materials">{materials}</TabsContent>
      <TabsContent value="answer">{answer}</TabsContent>
    </Tabs> : <div className="editor-grid">{materials}{answer}</div>}
  </>
}

function EditorContents({ workspace, initialTab, source, draftAccess }: {
  workspace: Workspace
  initialTab: string
  source?: JobLabSource
  draftAccess: DraftAccess
}) {
  const { jobCase, draft } = workspace
  const [preview, setPreview] = useState(false)
  const [replaceDraft, setReplaceDraft] = useState(false)
  const [tab, setTab] = useState(initialTab)
  const [comparison, setComparison] = useState<Submission | null>(null)
  const mobile = useSyncExternalStore(subscribeToLayout, isMobileLayout)
  const canEdit = draftAccess === 'student' || draftAccess === 'demo'
  const closed = jobCase.acceptingSubmissions === false
  const editor = useCaseAnswer(jobCase, draft, workspace.submission, canEdit, source)
  const { snapshot, submission, pending, sending, status, submitError } = editor
  const previewSnapshot = pending ?? snapshot
  const checklist = answerChecklist(previewSnapshot)
  const complete = Boolean(pending) || checklist.every(({ complete }) => complete)
  const example = !source && submission?.id === demoSubmission.id
  const fallback = !editor.reviewing && getFallbackReview(jobCase, submission, editor.reviewUnavailable)
  const previousId = submission?.previousSubmissionId
  const previous = comparison?.id === previousId ? comparison : null

  useEffect(() => {
    if (!previousId) return
    let active = true
    const load = source ? source.getSubmission(previousId) : Promise.resolve(getDemoSubmission(jobCase.id, previousId))
    void load.then((entry) => { if (active) setComparison(entry) }).catch(() => { if (active) setComparison(null) })
    return () => { active = false }
  }, [jobCase.id, previousId, source])

  async function send() {
    if ((!closed || pending) && await editor.submit()) {
      setPreview(false)
      setTab('review')
      toast.success(source ? 'Решение отправлено' : 'Решение сохранено в браузере')
    } else {
      setPreview(false)
    }
  }

  function revise() {
    if (!submission) return
    editor.changeAnswer(initialSnapshot(jobCase, {
      answer: submission.answer, structured: submission.structured, previousSubmissionId: submission.id,
    }))
    setReplaceDraft(false)
    setTab('answer')
  }

  const materials = <CaseMaterials jobCase={jobCase} />

  return <>
    <CompanyCaseBanner jobCase={jobCase} />
    <div className="intro editor-intro">
      <p className="context">{jobCase.role}</p><h1>{jobCase.title}</h1>
      <div className="editor-meta"><span><BriefcaseBusiness size={17} aria-hidden="true" />{jobCase.companyName}</span><span><Clock3 size={17} aria-hidden="true" />{jobCase.durationMinutes} мин</span></div>
    </div>
    <div className="editor-grid">
      {!mobile && materials}
      <Tabs value={!mobile && tab === 'materials' ? 'answer' : tab} onValueChange={setTab} className="editor-tabs">
        <TabsList aria-label="Работа над кейсом" className="workspace-tabs">
          {mobile && <TabsTrigger data-glass-tone="selection" value="materials">Задание</TabsTrigger>}
          <TabsTrigger data-glass-tone="selection" value="answer">Решение</TabsTrigger>
          <TabsTrigger data-glass-tone="selection" value="review">Разбор</TabsTrigger>
        </TabsList>
        {mobile && <TabsContent value="materials">{materials}</TabsContent>}
        <TabsContent value="answer">
          <Card className="panel answer-panel">
            <form className="answer-form" noValidate onSubmit={(event) => { event.preventDefault(); if (canEdit && (!closed || pending)) setPreview(true) }}>
              <h2>Ваш ответ</h2>
              {snapshot.previousSubmissionId && <p className="muted">Доработка предыдущей попытки</p>}
              <p id="answer-help" className="case-copy">{jobCase.answerFormat.instructions}</p>
              <AnswerFields jobCase={jobCase} snapshot={previewSnapshot} disabled={!canEdit || closed || Boolean(pending) || sending} onChange={editor.changeAnswer} />
              <p className="save-status" role="status">{closed ? 'Приём решений закрыт. Сохранённые работы доступны во вкладке «Разбор».' : canEdit ? saveMessages[status] : draftMessages[draftAccess]}</p>
              {status === 'conflict' && canEdit && !closed && <div className="answer-actions">
                <Button type="button" variant="outline" disabled={Boolean(pending)} onClick={editor.restore}>Восстановить серверную версию</Button>
                <Button type="button" variant="outline" onClick={editor.retryConflict}>Повторить сохранение</Button>
              </div>}
              {status === 'error' && canEdit && !closed && <Button type="button" variant="outline" onClick={editor.save}>Повторить сохранение</Button>}
              {submitError && <p role="alert">{submitError}</p>}
              {submission && <p className="submission-receipt">Последняя отправка · <time dateTime={submission.submittedAt}>{date.format(new Date(submission.submittedAt))}</time></p>}
              <div className="answer-actions">
                <Dialog open={preview} onOpenChange={(open) => { if (!sending) setPreview(open) }}>
                  <DialogTrigger asChild><Button type="button" disabled={!canEdit || sending || (closed && !pending) || (!pending && sameSnapshot(snapshot, submission))}>
                    {pending ? 'Повторить отправку' : 'Предпросмотр и отправка'}
                  </Button></DialogTrigger>
                  <DialogContent className="preview-dialog" showCloseButton={false}>
                    <DialogTitle>Предпросмотр решения</DialogTitle>
                    <DialogDescription>{jobCase.title}</DialogDescription>
                    <ul className="submission-checklist" aria-label="Комплектность ответа">
                      {checklist.map(({ label, complete }) => <li key={label}>
                        {complete ? <Check size={16} aria-hidden="true" /> : <span aria-hidden="true">○</span>}
                        <span className="sr-only">{complete ? 'Готово: ' : 'Заполните: '}</span>{label}
                      </li>)}
                    </ul>
                    <AnswerView snapshot={previewSnapshot} />
                    <div className="answer-actions">
                      <Button type="button" data-glass-tone="prominent" disabled={!complete || sending || (!pending && status === 'conflict')}
                        onClick={() => { void send() }}>{sending ? 'Отправляем…' : 'Отправить решение'}</Button>
                      <DialogClose asChild><Button type="button" variant="outline" disabled={sending}>К редактированию</Button></DialogClose>
                    </div>
                  </DialogContent>
                </Dialog>
              </div>
            </form>
          </Card>
        </TabsContent>
        <TabsContent value="review">
          <Card className="panel review-panel">
            <h2>{jobCase.aiReviewEnabled || example ? 'ИИ-разбор' : 'Проверка решения'}</h2>
            {!jobCase.aiReviewEnabled && !example && <p>Самопроверка по требованиям из задания.</p>}
            {submission && submission.status !== 'ready' && jobCase.aiReviewEnabled && canEdit && editor.reviewError && !fallback && <p role="alert">{editor.reviewError}</p>}
            {source && submission && jobCase.aiReviewEnabled && canEdit && submission.status !== 'ready' &&
              (editor.reviewing || editor.reviewError || submission.status === 'failed') &&
              <Button type="button" variant="outline" data-glass-tone="soft" disabled={editor.reviewing}
                onClick={() => { void editor.requestReview() }}>{editor.reviewing ? 'Запрашиваем разбор…' : 'Повторить разбор'}</Button>}
            {submission ? <>
              <p className="muted" role="status">
                {fallback ? 'ИИ-разбор недоступен' : submission.status === 'pending' && !source
                  ? 'Ответ сохранён в браузере.' : submission.status === 'pending' && !jobCase.aiReviewEnabled
                    ? 'Ответ сохранён.' : submission.status === 'pending' && editor.reviewError
                      ? 'Разбор не запущен' : editor.reviewing ? 'Идёт разбор' : statuses[submission.status]} · <time dateTime={submission.submittedAt}>{date.format(new Date(submission.submittedAt))}</time>
              </p>
              {fallback && <section className="review-stage review-next" aria-labelledby="fallback-review-heading">
                <h3 id="fallback-review-heading">Что проверить в решении</h3>
                <p className="muted">Рекомендации по условиям кейса. Баллы появятся после ИИ-проверки.</p>
                {fallback.calculation && <p>{fallback.calculation}</p>}
                <ul>{fallback.checks.map((check) => <li key={check}>{check}</li>)}</ul>
                <p><strong>Следующий шаг.</strong> {fallback.nextStep}</p>
              </section>}
              {submission.status === 'ready' ? <SubmissionReview key={submission.id} submission={submission} previous={previous} example={example} />
                : <><details className="material submitted-answer"><summary>Отправленное решение</summary><AnswerView snapshot={submission} /></details>
                  {previous && <AttemptComparison earlier={previous} current={submission} />}</>}
              {source && canEdit && <DeleteSubmissionButton key={submission.id} source={source}
                submissionId={submission.id} returnTo={catalogLink} />}
              {previous && <a href={caseLink(jobCase.slug, previous.id)}>Открыть предыдущую попытку</a>}
              {(submission.status === 'ready' || (!jobCase.aiReviewEnabled && submission.status === 'pending')) && source && canEdit &&
                <WorkSharing key={submission.id} submissionId={submission.id} source={source} />}
              {canEdit && !closed && !pending && !sending && status !== 'conflict' &&
                <div className="answer-actions"><Button type="button" variant="outline" onClick={() => {
                  const hasNewDraft = status !== 'idle' && !sameSnapshot(snapshot, submission)
                  if (hasNewDraft) setReplaceDraft(true)
                  else revise()
                }}>Доработать решение</Button></div>}
            </> : <p>Решение ещё не отправлено или недоступно.</p>}
          </Card>
        </TabsContent>
      </Tabs>
    </div>
    <Dialog open={replaceDraft} onOpenChange={setReplaceDraft}>
      <DialogContent>
        <DialogTitle>Заменить текущий черновик?</DialogTitle>
        <DialogDescription>В черновик будет скопирована выбранная отправка. Сданные работы и разборы сохранятся.</DialogDescription>
        <div className="answer-actions">
          <DialogClose asChild><Button type="button" variant="outline">Отмена</Button></DialogClose>
          <Button type="button" onClick={revise}>Доработать эту попытку</Button>
        </div>
      </DialogContent>
    </Dialog>
  </>
}

function getRoute() {
  try { return decodeURI(window.location.hash) }
  catch { return window.location.hash }
}
function PublicResume({ source, token }: { source?: JobLabSource; token?: string }) {
  const load = useCallback(() => source && token && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(token)
    ? source.getPublicResume(token) : Promise.resolve(null), [source, token])
  const { data, error, reload } = useWorkspaceLoad(load)
  return <main className="public-resume">
    <header className="public-resume-toolbar"><Brand href={catalogLink} /><ThemeToggle /></header>
    {error ? <Card className="panel"><p role="alert">Не удалось загрузить резюме.</p>
      <Button variant="outline" onClick={reload}>Повторить</Button></Card>
      : data === undefined ? <Loading label="Загружаем резюме" /> : data
        ? <Card className="panel"><ResumeCard resume={data} heading="h1" /></Card>
        : <Card className="panel"><h1>Резюме недоступно</h1><p>Проверьте ссылку или попросите студента открыть доступ.</p></Card>}
  </main>
}

export function App({ source, draftAccess = 'demo', accountControl }: {
  source?: JobLabSource
  draftAccess?: DraftAccess
  accountControl?: ReactNode
}) {
  const [route, setRoute] = useState(getRoute)
  const [query, setQuery] = useState('')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem(sidebarPreferenceKey) === 'true' }
    catch { return false }
  })
  const content = useRef<HTMLElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const focusSearch = useRef(false)
  const [section, page, detail, submissionId] = route.split('/')
  const slug = section === catalogLink ? page : undefined
  const isProfile = section === profileLink
  const isCompanyWorks = section === companyWorksLink
  const isPublicResume = section === publicResumeLink
  const isCompany = draftAccess === 'company'
  const isCompanyCatalog = isCompany && section === catalogLink
  const isLoadingRole = draftAccess === 'loading'
  const canViewProfile = draftAccess === 'student' || draftAccess === 'demo'
  const isDashboard = section === dashboardLink
  const isCatalog = (!isCompany || isCompanyCatalog) && !slug && !isProfile && !isDashboard && !isCompanyWorks && !isLoadingRole
  const companyId = isCompanyWorks ? detail : undefined
  const loadResume = useCallback(() => draftAccess === 'student' && source && !isPublicResume
    ? source.getStudentResume() : Promise.resolve(null), [draftAccess, source, isPublicResume])
  const { data: resume, reload: reloadResume } = useWorkspaceLoad(loadResume)
  const studentProfile = !source ? demoProfile : resume ?? undefined

  useEffect(() => {
    if (isCompany && !isCompanyWorks && !isPublicResume && !isCompanyCatalog) window.location.replace(companyLink())
  }, [isCompany, isCompanyWorks, isPublicResume, isCompanyCatalog])

  useEffect(() => {
    if (isCatalog && focusSearch.current) {
      searchInput.current?.focus()
      focusSearch.current = false
    }
  }, [isCatalog])

  function openSearch() {
    if (isCatalog) {
      searchInput.current?.focus()
    } else {
      focusSearch.current = true
      window.location.hash = catalogLink
    }
  }

  function toggleSidebar() {
    const next = !sidebarCollapsed
    setSidebarCollapsed(next)
    try { localStorage.setItem(sidebarPreferenceKey, String(next)) }
    catch { /* The sidebar still changes for the current page. */ }
  }

  useEffect(() => {
    function navigate() {
      setRoute(getRoute())
      window.scrollTo(0, 0)
      content.current?.focus({ preventScroll: true })
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  if (isPublicResume) return <PublicResume key={route} source={source} token={page} />

  const companyNav = [
    { path: 'обзор', label: 'Кабинет компании', mobile: 'Кабинет', Icon: LayoutDashboard },
    { path: 'кейсы', label: 'Мои кейсы', mobile: 'Мои кейсы', Icon: FolderOpen },
    { path: 'кандидаты', label: 'Пул кандидатов', mobile: 'Кандидаты', Icon: UsersRound },
    { path: 'приглашения', label: 'Приглашения', mobile: 'Приглашения', Icon: Mail },
  ]
  const studentNav = [
    ...(canViewProfile ? [{ path: dashboardLink, label: 'Dashboard', active: isDashboard, Icon: LayoutDashboard }] : []),
    { path: catalogLink, label: 'Кейсы', active: isCatalog || Boolean(slug), Icon: FolderOpen },
    ...(canViewProfile ? [{ path: studentInvitationsLink, label: 'Приглашения', active: route === studentInvitationsLink, Icon: Mail }] : []),
  ]
  const sidebarToggleLabel = sidebarCollapsed ? 'Развернуть сайдбар' : 'Свернуть сайдбар'
  const profileActive = isProfile && page !== 'приглашения'
  const avatarLink = canViewProfile && <a className="student-profile-link" href={profileLink}
    aria-label="Профиль" aria-current={profileActive ? 'page' : undefined}>
    <ProfileImage name={studentProfile?.displayName ?? ''} image={resume?.avatar} />
  </a>

  function links(mobile: boolean) {
    if (isLoadingRole) return null
    const activeCompanyPage = isCompanyWorks && page !== 'предложения' ? page || 'обзор' : 'обзор'
    const items = isCompany ? [
      ...companyNav.map((item) => ({
        ...item,
        path: companyLink(item.path, companyId),
        active: isCompanyWorks && item.path === activeCompanyPage,
      })),
      { path: catalogLink, label: 'Каталог кейсов', mobile: 'Каталог', active: isCompanyCatalog, Icon: LibraryBig },
    ] : studentNav.map((item) => ({ ...item, mobile: item.label }))

    return items.map(({ path, label, mobile: short, active, Icon }) => {
      function prepare() {
        if (!source || draftAccess !== 'student' || active) return
        if (path === dashboardLink) void loadDashboardData(source).catch(() => {})
        if (path === catalogLink) void source.listCases().catch(() => {})
        if (path === studentInvitationsLink) void source.listInvitations().catch(() => {})
      }
      const link = <a key={path} href={path} aria-label={mobile ? undefined : label} aria-current={active ? 'page' : undefined}
        onPointerEnter={prepare} onFocus={prepare}>
        <Icon size={mobile ? 20 : 18} aria-hidden="true" /><span>{mobile ? short : label}</span>
      </a>
      if (mobile) return link
      return <Tooltip key={path} delayDuration={180}>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        {sidebarCollapsed && <TooltipContent side="right" sideOffset={10}>{label}</TooltipContent>}
      </Tooltip>
    })
  }

  return <TooltipProvider><Toaster /><div className="app-shell" data-sidebar-collapsed={sidebarCollapsed}>
    <a className="skip" href="#main-content" onClick={(event) => { event.preventDefault(); content.current?.focus() }}>К содержанию</a>
    <aside className="sidebar">
      <Brand href={isCompany ? companyLink('обзор', companyId) : canViewProfile ? dashboardLink : catalogLink} />
      <button type="button" className="brand sidebar-brand" aria-label={sidebarToggleLabel} title={sidebarToggleLabel}
        aria-controls="sidebar-navigation" aria-expanded={!sidebarCollapsed} onClick={toggleSidebar}>
        <BrandImage alt="" />
        {sidebarCollapsed ? <PanelLeftOpen size={21} aria-hidden="true" /> : <PanelLeftClose size={21} aria-hidden="true" />}
      </button>
      <nav id="sidebar-navigation" aria-label="Основная навигация">{links(false)}</nav>
      {canViewProfile && <div className="sidebar-profile">
        <Tooltip delayDuration={180}>
          <TooltipTrigger asChild>{avatarLink}</TooltipTrigger>
          <TooltipContent side="right" sideOffset={10}>Профиль студента</TooltipContent>
        </Tooltip>
      </div>}
    </aside>
    <div className="app-body">
      <header className="topbar">
        <span className="topbar-label">{isCompanyCatalog ? 'Каталог' : isCatalog ? 'Практика' : isCompany ? 'Работодателю' : 'Рабочее пространство'}</span>
        {isCatalog && <label className="search"><Search size={19} aria-hidden="true" /><span className="sr-only">Поиск по кейсам</span><input ref={searchInput} type="search" placeholder="Поиск по кейсам" value={query} onChange={(event) => setQuery(event.target.value)} /></label>}
        <div className="topbar-account"><ThemeToggle />{accountControl}</div>
      </header>
      <main id="main-content" className="main-content" ref={content} tabIndex={-1}>
        <Suspense fallback={<Loading label="Загружаем раздел" />}>
        {isLoadingRole ? <Loading label="Загружаем профиль" />
          : isCompany && source && !isCompanyCatalog ? <CompanyPortfolio route={isCompanyWorks ? route.split('/').slice(1) : []} source={source}
            renderPreview={(jobCase) => <StudentCasePreview key={jobCase.id} jobCase={jobCase} />} />
            : isDashboard && canViewProfile ? <StudentDashboard source={source} profile={studentProfile} />
            : isProfile && canViewProfile ? ((page === 'разбор' || page === 'решение') && detail
              ? <PortfolioReview key={detail + page} submissionId={detail} source={source} solutionOnly={page === 'решение'} />
              : <StudentPortfolio key={page || 'profile'} source={source} showWorks={route === studentWorksLink}
                invitationsOnly={page === 'приглашения'} onResumeSave={reloadResume} />)
              : isProfile || isDashboard || isCompanyWorks ? <p>{draftAccess === 'guest'
                ? 'Войдите в пилотный аккаунт, чтобы открыть раздел.'
                : draftAccess === 'error' ? draftMessages.error : 'Раздел недоступен для вашего аккаунта.'}</p>
                : slug ? <Editor key={route} slug={slug} initialTab={detail === 'review' ? 'review' : 'answer'} submissionId={detail === 'review' ? submissionId : undefined} source={source} draftAccess={draftAccess} />
                  : <Catalog key={draftAccess} student={draftAccess === 'student'} company={isCompany} source={source} query={query} setQuery={setQuery} />}
        </Suspense>
      </main>
    </div>
    <nav className="mobile-nav" data-company={isCompany || undefined} data-student={canViewProfile || undefined} aria-label="Навигация на телефоне">
      {links(true)}
      {!isCompany && !isLoadingRole && <button type="button" onClick={openSearch}><Search size={20} aria-hidden="true" /><span>Поиск</span></button>}
      {avatarLink}
    </nav>
  </div></TooltipProvider>
}
