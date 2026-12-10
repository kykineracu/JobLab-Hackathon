import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, BarChart3, BriefcaseBusiness, Check, Clock3, Code2, FileText, Grid2X2, Layers3, List, Megaphone, Search, SlidersHorizontal, UserRound } from 'lucide-react'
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
import { TooltipProvider } from '@/components/ui/tooltip'
import { toast } from 'sonner'
import { AnswerFields } from './components/cases/AnswerFields'
import { AnswerView } from './components/cases/AnswerView'
import { answerChecklist, initialSnapshot, sameSnapshot } from './answer-formats'
import { demoDraftKey, getDemoDraft, getDemoSubmission, listDemoActivity, readStored } from './demo-workspace'
import type { AnswerSnapshot, CaseActivity, Submission } from './contracts'
import { cases as demoCases } from './catalog'
import { demoSubmission } from './demo-data'
import { CompanyPortfolio, PortfolioReview, ReadyWorkSharing, StudentPortfolio } from './Portfolio'
import { AttemptComparison, SubmissionReview, workDate as date } from './SubmissionReview'
import type { JobLabSource } from './supabase'
import { useCaseAnswer } from './use-case-answer'
import { useCatalogMotion } from './use-catalog-motion'
import { loadWorkspace, type Workspace } from './workspace'
import { caseLink, catalogLink, companyWorksLink, profileLink } from './urls'

const CaseFunnel = lazy(() => import('./components/cases/Funnel').then(({ CaseFunnel }) => ({ default: CaseFunnel })))

function rolePresentation(role: string) {
  if (/разработ|javascript/i.test(role)) return { Icon: Code2, cover: 'code' }
  if (/маркет/i.test(role)) return { Icon: Megaphone, cover: 'marketing' }
  if (/дизайн/i.test(role)) return { Icon: Layers3, cover: 'design' }
  return { Icon: BarChart3, cover: 'analytics' }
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

const practiceStates = { all: 'Все статусы', new: 'Новые', draft: 'В работе', submitted: 'Отправленные', ready: 'С разбором' }

type CatalogState = keyof typeof practiceStates
type CatalogCase = Awaited<ReturnType<JobLabSource['listCases']>>[number]

function Catalog({ source, query, setQuery, student }: {
  source?: JobLabSource
  query: string
  setQuery: (value: string) => void
  student: boolean
}) {
  const [catalog, setCatalog] = useState<CatalogCase[] | 'error' | null>(source ? null : demoCases)
  const [activity, setActivity] = useState<CaseActivity[] | 'error'>(() => source ? [] : listDemoActivity(demoCases))
  const [role, setRole] = useState('all')
  const [filter, setFilter] = useState<CatalogState>('all')
  const [company, setCompany] = useState('')
  const [view, setView] = useState('grid')
  const mobile = useSyncExternalStore(subscribeToLayout, isMobileLayout)
  const results = useRef<HTMLDivElement>(null)
  const casesHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (!source) return
    let active = true
    void source.listCases().then((cases) => { if (active) setCatalog(cases) })
      .catch(() => { if (active) setCatalog('error') })
    if (student) void source.listCaseActivity().then((entries) => { if (active) setActivity(entries) })
      .catch(() => { if (active) setActivity('error') })
    return () => { active = false }
  }, [source, student])

  const cases = Array.isArray(catalog) ? catalog : []
  const byCase = new Map((activity === 'error' ? [] : activity).map((item) => [item.caseId, item]))
  const entries = cases.map((item) => {
    const activity = byCase.get(item.id)
    const local = student || !source
      ? readStored<AnswerSnapshot & { updatedAt?: string }>(demoDraftKey(item.id) + ':' + (source?.userId ?? 'demo'), 'sessionStorage')
      : null
    const draft = local ?? activity?.draft
    const submission = activity?.submission
    const state: CatalogState = draft?.answer.trim() && !sameSnapshot(draft, submission)
      ? 'draft' : submission?.status === 'ready' ? 'ready' : submission ? 'submitted' : 'new'
    return { item, draft, state, submission }
  })
  const recent = entries.filter(({ state }) => state === 'draft')
    .sort((left, right) => (right.draft?.updatedAt ?? '').localeCompare(left.draft?.updatedAt ?? ''))[0]
  const complete = entries.filter(({ item }) => byCase.get(item.id)?.completed).length
  const key = query.trim().toLocaleLowerCase('ru')
  const roles = [...new Set(cases.map((item) => item.role))]
  const companies = [...new Set(cases.map((item) => item.companyName))]
  const shown = entries.filter(({ item, state }) => (role === 'all' || item.role === role) &&
    (!company || item.companyName === company) && (filter === 'all' || filter === state) &&
    [item.title, item.companyName, item.role, item.brief].some((value) => value.toLocaleLowerCase('ru').includes(key)))

  const layoutKey = (mobile ? 'mobile' : view) + ':' + shown.map(({ item }) => item.id).join(',')
  useCatalogMotion(results, layoutKey, Array.isArray(catalog))

  if (catalog === null) return <Loading label="Загружаем каталог" />
  if (catalog === 'error') return <p role="alert">Не удалось загрузить каталог. Обновите страницу.</p>

  function reset() { setRole('all'); setCompany(''); setFilter('all'); setQuery('') }

  const filters = <div className="catalog-filters" role="group" aria-label="Фильтры каталога">
    <SlidersHorizontal className="filters-mark" size={18} aria-hidden="true" />
    <CatalogSelect label="Все роли" value={role} options={[{ value: 'all', label: 'Все роли' }, ...roles.map((value) => ({ value, label: value }))]} onChange={setRole} />
    <CatalogSelect label="Все источники" value={company ? 'source:' + company : 'all'} options={[{ value: 'all', label: 'Все источники' }, ...companies.map((label) => ({ value: 'source:' + label, label }))]} onChange={(value) => setCompany(value === 'all' ? '' : value.slice('source:'.length))} />
    {(student || !source) && <CatalogSelect label="Все статусы" value={filter}
      options={(Object.keys(practiceStates) as CatalogState[]).map((value) => ({ value, label: practiceStates[value] }))} onChange={setFilter} />}
    {(role !== 'all' || company || filter !== 'all' || query) && <Button type="button" variant="ghost" onClick={reset}>Сбросить</Button>}
  </div>

  return <div className="catalog-page">
    <div className="intro catalog-intro">
      <div>
        <h1>Каталог кейсов</h1>
        <p>Задачи компаний и учебные кейсы для первых работ в портфолио.</p>
        {!mobile && catalog.length > 0 && filters}
      </div>
      {(student || !source) && catalog.length > 0 && activity !== 'error' && <div className="catalog-progress">
        <span>С разбором <strong>{complete} из {catalog.length}</strong></span>
        <Progress value={complete} max={catalog.length} aria-label="Кейсы с готовым разбором" />
      </div>}
    </div>
    {activity === 'error' && <p role="alert">Не удалось загрузить ваш прогресс. Обновите страницу.</p>}
    {mobile && !recent && catalog.length > 0 && !key && <section className="practice-banner" aria-labelledby="practice-heading">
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
      {shown.length ? <div className="case-grid" ref={results} data-view={mobile ? undefined : view}>{shown.map(({ item, state, submission }) => {
        const { Icon, cover } = rolePresentation(item.role)
        const artwork = item.slug === 'mobile-funnel' ? 'funnel' : item.slug === 'delivery-price' ? 'delivery' : cover
        const action = state === 'draft' ? 'Продолжить' : submission ? 'Открыть разбор' : 'Начать'
        return <Card key={item.id} className="case-card">
          {!mobile && <div className="case-cover" data-cover={artwork} aria-hidden="true" />}
          <div className="case-card-content">
            <div className="case-caption"><span className="case-icon"><Icon size={22} aria-hidden="true" /></span><span className="case-duration"><Clock3 size={15} aria-hidden="true" />{item.durationMinutes} мин</span></div>
            <p className="case-role">{item.role}</p>
            <h3>{item.title}</h3>
            <p>{item.expectedResult ?? item.brief}</p>
            {!source && submission?.id === demoSubmission.id && <p className="demo-note">Пример разбора</p>}
            <div className="case-footer">
              <span>{item.companyName}</span>
              <Button asChild className="case-action" data-glass-tone={state === 'draft' ? 'soft' : undefined}><a href={caseLink(item.slug, state === 'draft' ? undefined : submission?.id)}
                aria-label={action + ': ' + item.title}>{action} <ArrowRight /></a></Button>
            </div>
          </div>
        </Card>
      })}</div> : <Card className="panel empty">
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
  const [result, setResult] = useState<{ workspace: Workspace | null } | { error: true } | null>(null)
  useEffect(() => {
    let active = true
    const item = source ? undefined : demoCases.find((entry) => entry.slug === slug)
    const load = source ? loadWorkspace(source, slug, submissionId)
      : Promise.resolve(item ? {
        jobCase: item, draft: getDemoDraft(item.id), submission: getDemoSubmission(item.id, submissionId),
      } : null)
    void load.then((workspace) => { if (active) setResult({ workspace }) })
      .catch(() => { if (active) setResult({ error: true }) })
    return () => { active = false }
  }, [slug, submissionId, source])

  return <>
    <a className="back-link" href={catalogLink}><ArrowLeft size={18} aria-hidden="true" /> Все кейсы</a>
    {!result ? <Loading label="Загружаем кейс" detail />
      : 'error' in result ? <p role="alert">Не удалось загрузить кейс. Обновите страницу или вернитесь в каталог.</p>
        : result.workspace ? <EditorContents workspace={result.workspace} initialTab={initialTab} source={source} draftAccess={draftAccess} />
          : <div className="intro editor-intro"><h1>Кейс не найден</h1><p>Проверьте ссылку или выберите опубликованный кейс в каталоге.</p></div>}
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
  const editor = useCaseAnswer(jobCase, draft, workspace.submission, canEdit, source)
  const { snapshot, submission, pending, sending, status, submitError } = editor
  const previewSnapshot = pending ?? snapshot
  const checklist = answerChecklist(previewSnapshot)
  const complete = Boolean(pending) || checklist.every(({ complete }) => complete)
  const example = !source && submission?.id === demoSubmission.id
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
    if (await editor.submit()) {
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

  const materials = <Card className="panel brief-panel">
    <h2>Задание</h2>
    <h3>Контекст и цель</h3><p className="case-copy">{jobCase.brief}</p>
    <h3>Ожидаемый результат</h3><p className="case-copy">{jobCase.expectedResult ?? jobCase.answerFormat.instructions}</p>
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

  return <>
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
            <form className="answer-form" noValidate onSubmit={(event) => { event.preventDefault(); setPreview(true) }}>
              <h2>Ваш ответ</h2>
              {snapshot.previousSubmissionId && <p className="muted">Доработка предыдущей попытки</p>}
              <p id="answer-help" className="case-copy">{jobCase.answerFormat.instructions}</p>
              <AnswerFields jobCase={jobCase} snapshot={previewSnapshot} disabled={!canEdit || Boolean(pending) || sending} onChange={editor.changeAnswer} />
              <p className="save-status" role="status">{canEdit ? saveMessages[status] : draftMessages[draftAccess]}</p>
              {status === 'conflict' && canEdit && <div className="answer-actions">
                <Button type="button" variant="outline" disabled={Boolean(pending)} onClick={editor.restore}>Восстановить серверную версию</Button>
                <Button type="button" variant="outline" onClick={editor.retryConflict}>Повторить сохранение</Button>
              </div>}
              {status === 'error' && canEdit && <Button type="button" variant="outline" onClick={editor.save}>Повторить сохранение</Button>}
              {submitError && <p role="alert">{submitError}</p>}
              {submission && <p className="submission-receipt">Последняя отправка · <time dateTime={submission.submittedAt}>{date.format(new Date(submission.submittedAt))}</time></p>}
              <div className="answer-actions">
                <Dialog open={preview} onOpenChange={(open) => { if (!sending) setPreview(open) }}>
                  <DialogTrigger asChild><Button type="button" disabled={!canEdit || sending || (!pending && sameSnapshot(snapshot, submission))}>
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
            {submission && jobCase.aiReviewEnabled && canEdit && editor.reviewError && <p role="alert">{editor.reviewError}</p>}
            {source && submission && jobCase.aiReviewEnabled && canEdit && submission.status !== 'ready' &&
              (editor.reviewError || submission.status === 'failed') &&
              <Button type="button" variant="outline" data-glass-tone="soft" disabled={editor.reviewing}
                onClick={() => { void editor.requestReview() }}>Повторить разбор</Button>}
            {submission ? <>
              <p className="muted" role="status">{submission.status === 'pending' && !source
                ? 'Ответ сохранён в браузере.' : submission.status === 'pending' && !jobCase.aiReviewEnabled
                  ? 'Ответ сохранён.' : statuses[submission.status]} · <time dateTime={submission.submittedAt}>{date.format(new Date(submission.submittedAt))}</time></p>
              {submission.status === 'ready' ? <SubmissionReview key={submission.id} submission={submission} previous={previous} example={example} />
                : <><details className="material"><summary>Отправленное решение</summary><AnswerView snapshot={submission} /></details>
                  {previous && <AttemptComparison earlier={previous} current={submission} />}</>}
              {previous && <a href={caseLink(jobCase.slug, previous.id)}>Открыть предыдущую попытку</a>}
              {submission.status === 'ready' && source && canEdit &&
                <ReadyWorkSharing key={submission.id} submissionId={submission.id} source={source} />}
              {canEdit && !pending && !sending && status !== 'conflict' &&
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
export function App({ source, draftAccess = 'demo', accountControl }: {
  source?: JobLabSource
  draftAccess?: DraftAccess
  accountControl?: ReactNode
}) {
  const [route, setRoute] = useState(getRoute)
  const [query, setQuery] = useState('')
  const content = useRef<HTMLElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const focusSearch = useRef(false)
  const [section, page, detail, submissionId] = route.split('/')
  const slug = section === catalogLink ? page : undefined
  const isProfile = section === profileLink
  const isCompanyWorks = section === companyWorksLink
  const canViewProfile = draftAccess === 'student' || draftAccess === 'demo'
  const canViewCompanyWorks = source && draftAccess === 'company'
  const isCatalog = !slug && !isProfile && !isCompanyWorks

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

  useEffect(() => {
    function navigate() {
      setRoute(getRoute())
      window.scrollTo(0, 0)
      content.current?.focus({ preventScroll: true })
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  return <TooltipProvider><Toaster /><div className="app-shell">
    <a className="skip" href="#main-content" onClick={(event) => { event.preventDefault(); content.current?.focus() }}>К содержанию</a>
    <aside className="sidebar">
      <a href={catalogLink} className="brand"><span><BriefcaseBusiness size={21} aria-hidden="true" /></span>JobLab</a>
      <nav aria-label="Основная навигация">
        <a href={catalogLink} aria-current={!isProfile && !isCompanyWorks ? 'page' : undefined}><Grid2X2 size={18} aria-hidden="true" /> Кейсы</a>
        {canViewProfile && <a href={profileLink} aria-current={isProfile ? 'page' : undefined}><UserRound size={18} aria-hidden="true" /> Профиль</a>}
        {canViewCompanyWorks && <a href={companyWorksLink} aria-current={isCompanyWorks ? 'page' : undefined}><FileText size={18} aria-hidden="true" /> Кабинет компании</a>}
      </nav>
    </aside>
    <div className="app-body">
      <header className="topbar">
        <span className="topbar-label">{isCatalog ? 'Практика' : isCompanyWorks ? 'Работодателю' : 'Рабочее пространство'}</span>
        {isCatalog && <label className="search"><Search size={19} aria-hidden="true" /><span className="sr-only">Поиск по кейсам</span><input ref={searchInput} type="search" placeholder="Поиск по кейсам" value={query} onChange={(event) => setQuery(event.target.value)} /></label>}
        <div className="topbar-account">{accountControl ?? <span className="student"><span className="student-badge" aria-hidden="true">С</span><span>Студент</span></span>}</div>
      </header>
      <main id="main-content" className="main-content" ref={content} tabIndex={-1}>
        {isProfile || isCompanyWorks ? (
          draftAccess === 'loading' ? <Loading label="Загружаем профиль" />
            : isProfile && canViewProfile ? (
              (page === 'разбор' || page === 'решение') && detail
                ? <PortfolioReview key={detail + page} submissionId={detail} source={source} solutionOnly={page === 'решение'} />
                : <StudentPortfolio source={source} />
            ) : isCompanyWorks && canViewCompanyWorks ? <CompanyPortfolio source={source} />
              : <p>{draftAccess === 'guest' ? 'Войдите в пилотный аккаунт, чтобы открыть раздел.'
                : draftAccess === 'error' ? draftMessages.error : 'Раздел недоступен для вашего аккаунта.'}</p>
        ) : slug ? <Editor key={route} slug={slug} initialTab={detail === 'review' ? 'review' : 'answer'} submissionId={detail === 'review' ? submissionId : undefined} source={source} draftAccess={draftAccess} />
          : <Catalog key={draftAccess} student={draftAccess === 'student'} source={source} query={query} setQuery={setQuery} />}
      </main>
    </div>
    <nav className="mobile-nav" aria-label="Навигация на телефоне">
      <a href={catalogLink} aria-current={isCatalog ? 'page' : undefined} data-section={slug ? 'catalog' : undefined}><Grid2X2 size={20} aria-hidden="true" /><span>Кейсы</span></a>
      <button type="button" onClick={openSearch}><Search size={20} aria-hidden="true" /><span>Поиск</span></button>
      {canViewProfile && <a href={profileLink} aria-current={isProfile ? 'page' : undefined}><UserRound size={20} aria-hidden="true" /><span>Профиль</span></a>}
      {canViewCompanyWorks && <a href={companyWorksLink} aria-current={isCompanyWorks ? 'page' : undefined}><FileText size={20} aria-hidden="true" /><span>Компания</span></a>}
    </nav>
  </div></TooltipProvider>
}
