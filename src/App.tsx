import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeft, ArrowRight, BarChart3, BriefcaseBusiness, Check, Clock3, FileText, Grid2X2, Layers3, Megaphone, Search, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { cases as demoCases } from './catalog'
import { demoCase, demoReader, demoSubmission } from './demo-data'
import { CompanyPortfolio, PortfolioReview, StudentPortfolio, companyWorksLink, profileLink } from './Portfolio'
import { SubmissionReview, workDate as date } from './SubmissionReview'
import type { JobLabSource } from './supabase'
import { useCaseAnswer } from './use-case-answer'
import { loadWorkspace, type Workspace } from './workspace'

const icons = [BarChart3, Layers3, Megaphone]
const statuses = { ready: 'Разбор готов', pending: 'В очереди', processing: 'Идёт разбор', failed: 'Разбор завершился ошибкой' }
const caseLink = (slug: string) => '#кейсы/' + encodeURIComponent(slug)
const catalogLink = '#кейсы'

type DraftAccess = 'demo' | 'guest' | 'loading' | 'student' | 'company' | 'error'
const draftMessages = {
  guest: 'Войдите, чтобы начать работу над черновиком.',
  loading: 'Загружаем профиль…',
  company: 'Черновики доступны студентам.',
  error: 'Не удалось загрузить профиль. Обновите страницу.',
}
const saveMessages = {
  idle: '',
  waiting: 'Есть изменения. Скоро сохраним черновик.',
  saving: 'Сохраняем черновик…',
  saved: 'Черновик сохранён.',
  error: 'Не удалось сохранить черновик.',
  conflict: 'На сервере есть другая версия. Ваш текст сохранён в редакторе.',
}

const mobileLayout = window.matchMedia('(max-width: 760px)')
function subscribeToLayout(listener: () => void) {
  mobileLayout.addEventListener('change', listener)
  return () => mobileLayout.removeEventListener('change', listener)
}
const isMobileLayout = () => mobileLayout.matches

function Catalog({ source, query, setQuery }: {
  source?: JobLabSource
  query: string
  setQuery: (value: string) => void
}) {
  const [catalog, setCatalog] = useState<Awaited<ReturnType<JobLabSource['listCases']>> | 'error' | null>(source ? null : demoCases)
  const [role, setRole] = useState('all')
  const demo = !source

  useEffect(() => {
    if (!source) return
    let active = true
    void source.listCases().then((cases) => {
      if (active) setCatalog(cases)
    }).catch(() => {
      if (active) setCatalog('error')
    })
    return () => { active = false }
  }, [source])

  if (catalog === null) return <Loading label="Загружаем каталог" />
  if (catalog === 'error') return <p role="alert">Не удалось загрузить каталог. Обновите страницу.</p>

  const cases = catalog
  const key = query.trim().toLocaleLowerCase('ru')
  const roles = [...new Set(cases.map((item) => item.role))]
  const shown = cases.filter((item) => (role === 'all' || item.role === role)
    && [item.title, item.companyName, item.role, item.brief].some((value) => value.toLocaleLowerCase('ru').includes(key)))

  return (
    <div className={demo ? 'catalog-layout' : undefined}>
      <section className="catalog-main">
        <div className="intro">
          <p className="context">Практика</p>
          <h1>Каталог кейсов</h1>
          <p>Выберите роль и решите задачу компании или учебный кейс.</p>
        </div>
        {demo && <div className="featured">
          <div>
            <p className="context"><FileText size={16} /> Ваш черновик</p>
            <h2>{demoCase.title}</h2>
            <p>{demoCase.companyName} · {demoCase.role}</p>
            <Button asChild className="resume"><a href={caseLink(demoCase.slug)}>Продолжить <ArrowRight /></a></Button>
          </div>
          <div className="featured-art" aria-hidden="true"><span /><span /><span /><span /><span /><span /></div>
        </div>}
        <section className="cases-section" aria-labelledby="cases-heading">
          <div className="section-heading"><h2 id="cases-heading">Кейсы для практики</h2><span className="muted" aria-live="polite">Найдено: {shown.length}</span></div>
          {cases.length > 0 && <div className="filters" role="group" aria-label="Фильтр по роли">
            {['all', ...roles].map((value) => (
              <button key={value} type="button" aria-pressed={value === role} onClick={() => setRole(value)}>{value === 'all' ? 'Все роли' : value}</button>
            ))}
          </div>}
          {shown.length ? <div className="case-grid">{shown.map((item) => {
            const Icon = icons[cases.indexOf(item) % icons.length]
            return <Card key={item.id} className="case-card">
              <div className="case-caption"><span className="case-icon"><Icon size={22} aria-hidden="true" /></span><span>{item.role}</span></div>
              <h3>{item.title}</h3>
              <p>{item.brief}</p>
              <div className="case-facts"><span>{item.companyName}</span><span><Clock3 size={15} aria-hidden="true" />{item.durationMinutes} мин</span></div>
              <Button asChild variant="outline" className="case-action"><a href={caseLink(item.slug)} aria-label={'Открыть кейс: ' + item.title}>Открыть кейс <ArrowRight /></a></Button>
            </Card>
          })}</div> : <Card className="panel empty">
            {cases.length === 0 ? <p>Опубликованных кейсов пока нет.</p>
              : <><p>По этому запросу кейсов нет.</p><Button variant="outline" onClick={() => { setRole('all'); setQuery('') }}>Сбросить фильтры</Button></>}
          </Card>}
        </section>
      </section>
      {demo && <aside className="catalog-aside" aria-label="Сводка практики">
        <Card className="panel progress-panel">
          <span className="case-icon"><BarChart3 size={23} aria-hidden="true" /></span>
          <h2>Моя практика</h2>
          <div className="progress-copy"><strong>1 из {cases.length}</strong><span>Разобрано кейсов</span></div>
          <Progress value={1} max={cases.length} aria-label="Разобранные кейсы" getValueLabel={(value, max) => value + " из " + max} />
          <div className="status-line"><Check size={16} aria-hidden="true" /> Есть готовый разбор</div>
          <Button asChild variant="outline"><a href={caseLink(demoCase.slug) + '/review'}>Открыть разбор</a></Button>
        </Card>
        <p className="demo-note">Демонстрационные данные</p>
      </aside>}
    </div>
  )
}

function Loading({ label, detail = false }: { label: string; detail?: boolean }) {
  return <div role="status" className={detail ? 'editor-grid' : undefined}>
    <span className="sr-only">{label}</span>
    <Skeleton className="loading-panel" />
    {detail && <Skeleton className="loading-panel" />}
  </div>
}

function Editor({ slug, initialTab, source, draftAccess }: {
  slug: string
  initialTab: string
  source?: JobLabSource
  draftAccess: DraftAccess
}) {
  const [result, setResult] = useState<{ workspace: Workspace | null } | { error: true } | null>(null)
  useEffect(() => {
    let active = true
    const item = source ? undefined : demoCases.find((entry) => entry.slug === slug)
    const load = source ? loadWorkspace(source, slug)
      : item?.id === demoCase.id ? loadWorkspace(demoReader, slug, demoSubmission.id)
        : Promise.resolve(item ? { jobCase: item, draft: null, submission: null, portfolioItem: null, invitations: [] } : null)
    void load.then((workspace) => {
      if (active) setResult({ workspace })
    }).catch(() => { if (active) setResult({ error: true }) })
    return () => { active = false }
  }, [slug, source])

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
  const { jobCase, draft, portfolioItem, invitations } = workspace
  const [preview, setPreview] = useState(false)
  const [tab, setTab] = useState(initialTab)
  const mobile = useSyncExternalStore(subscribeToLayout, isMobileLayout)
  const canEdit = draftAccess === 'student' || draftAccess === 'demo'
  const editor = useCaseAnswer(jobCase.id, draft, workspace.submission, canEdit, Boolean(jobCase.aiReviewEnabled), source)
  const { answer, submission, pending, sending, status, submitError } = editor
  const codeCase = jobCase.materials.some((material) => material.format === 'code')
  const materials = <Card className="panel brief-panel">
    <h2>Задание</h2>
    <p className="case-copy">{jobCase.brief}</p>
    <h3>Материалы кейса</h3>
    {jobCase.materials.map((material) => <div className="material" key={material.id}>
      <h4>{material.title}</h4>
      {material.format === 'code' ? <pre className="case-code"><code>{material.content}</code></pre>
        : <p className="case-copy">{material.content}</p>}
    </div>)}
  </Card>

  return <>
  <div className="intro editor-intro">
    <p className="context">{jobCase.role}</p>
    <h1>{jobCase.title}</h1>
    <div className="editor-meta"><span><BriefcaseBusiness size={17} aria-hidden="true" />{jobCase.companyName}</span><span><Clock3 size={17} aria-hidden="true" />{jobCase.durationMinutes} мин</span></div>
  </div>
  <div className="editor-grid">
    {!mobile && materials}
    <Tabs value={!mobile && tab === 'materials' ? 'answer' : tab} onValueChange={setTab} className="editor-tabs">
      <TabsList aria-label="Работа над кейсом" className="workspace-tabs">
        {mobile && <TabsTrigger value="materials">Материалы</TabsTrigger>}
        <TabsTrigger value="answer">Решение</TabsTrigger>
        <TabsTrigger value="review">Разбор</TabsTrigger>
      </TabsList>
      {mobile && <TabsContent value="materials">{materials}</TabsContent>}
      <TabsContent value="answer">
        <Card className="panel answer-panel">
          <form className="answer-form" onSubmit={(event) => { event.preventDefault(); void editor.submit() }}>
          <h2><label htmlFor="answer">Ваш ответ</label></h2>
          <p id="answer-help" className="case-copy">{jobCase.answerFormat.instructions}</p>
          <Textarea id="answer" aria-describedby={submitError ? 'answer-help submit-error' : 'answer-help'} value={answer}
            aria-invalid={Boolean(submitError && !answer.trim()) || undefined}
            className={codeCase ? 'code-input' : undefined} spellCheck={codeCase ? false : undefined}
            autoCapitalize={codeCase ? 'off' : undefined}
            readOnly={!canEdit || Boolean(pending) || sending} onChange={(event) => editor.changeAnswer(event.target.value)}
            placeholder={codeCase ? 'Напишите функцию здесь…' : 'Напишите решение здесь…'} />
          <p className="save-status" role="status">{canEdit ? saveMessages[status] : draftMessages[draftAccess]}</p>
          {status === 'conflict' && canEdit && <div className="answer-actions">
            <Button type="button" variant="outline" disabled={Boolean(pending)} onClick={editor.restore}>Восстановить серверную версию</Button>
            <Button type="button" variant="outline" onClick={editor.retryConflict}>Повторить сохранение</Button>
          </div>}
          {status === 'error' && canEdit && <Button type="button" variant="outline" onClick={editor.save}>Повторить сохранение</Button>}
          {submitError && <p id="submit-error" role="alert">{submitError}</p>}
          {submission && <p className="submission-receipt" role="status">Отправка принята. ID <code>{submission.id}</code></p>}
          <div className="answer-actions">
            <Button type="submit" disabled={!canEdit || sending || (!pending && submission?.answer === answer)}>
              {sending ? 'Отправляем…' : pending ? 'Повторить отправку' : 'Отправить решение'}
            </Button>
            <Dialog open={preview} onOpenChange={setPreview}>
              <DialogTrigger asChild><Button type="button" variant="outline" disabled={!answer.trim()}>Предпросмотр</Button></DialogTrigger>
              <DialogContent showCloseButton={false} className="preview-dialog">
                <DialogTitle>Предпросмотр ответа</DialogTitle>
                <DialogDescription>{jobCase.title}</DialogDescription>
                <p className="answer-text">{answer}</p>
                <DialogClose asChild><Button variant="outline">Закрыть</Button></DialogClose>
              </DialogContent>
            </Dialog>
          </div>
          </form>
        </Card>
      </TabsContent>
      <TabsContent value="review">
        <Card className="panel review-panel">
          <h2>ИИ-разбор</h2>
          {submission && jobCase.aiReviewEnabled && canEdit && editor.reviewError && <p role="alert">{editor.reviewError}</p>}
          {submission && jobCase.aiReviewEnabled && canEdit && submission.status !== 'ready' &&
            (editor.reviewError || submission.status === 'failed') &&
            <Button type="button" variant="outline" disabled={editor.reviewing}
              onClick={() => { void editor.requestReview() }}>Повторить разбор</Button>}
          {submission ? <>
            <p className="muted" role="status">{editor.reviewing ? statuses.processing
                : !source && submission.status === 'pending'
                  ? 'Ответ сохранён в браузере. Для ИИ-разбора войдите в JobLab с подключённым Supabase.'
                : !jobCase.aiReviewEnabled && submission.status === 'pending'
                  ? 'Ответ сохранён. Для этого кейса ИИ-разбор недоступен.'
                  : statuses[submission.status]} · <time dateTime={submission.submittedAt}>{date.format(new Date(submission.submittedAt))}</time></p>
            <details><summary>Отправленный ответ</summary><p className="answer-text">{submission.answer}</p></details>
            {submission.status === 'ready' && <SubmissionReview submission={submission} />}
          </> : <p>Решение ещё не отправлено.</p>}
          {portfolioItem && submission?.id === workspace.submission?.id && <div className="material"><h3>Портфолио</h3><p>{portfolioItem.sharedWithCompany ? 'Работа открыта компании «' + jobCase.companyName + '».' : 'Работа видна только вам.'}</p><p className="muted">Добавлено <time dateTime={portfolioItem.createdAt}>{date.format(new Date(portfolioItem.createdAt))}</time></p></div>}
          {invitations.length > 0 && <div className="material"><h3>Приглашения</h3>{invitations.map((invite) => <p key={invite.id}>{invite.kind === 'interview' ? 'Собеседование' : 'Стажировка'} · {invite.companyName} · {{ sent: 'Отправлено', accepted: 'Принято', declined: 'Отклонено' }[invite.status]} · <time dateTime={invite.createdAt}>{date.format(new Date(invite.createdAt))}</time></p>)}</div>}
        </Card>
      </TabsContent>
    </Tabs>
  </div>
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
  const [section, page, detail] = route.split('/')
  const slug = section === catalogLink ? page : undefined
  const isProfile = section === profileLink
  const isCompanyWorks = section === companyWorksLink
  const canViewProfile = draftAccess === 'student' || draftAccess === 'demo'
  const canViewCompanyWorks = source && draftAccess === 'company'

  useEffect(() => {
    function navigate() {
      setRoute(getRoute())
      window.scrollTo(0, 0)
      content.current?.focus({ preventScroll: true })
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  return <div className="app-shell">
    <a className="skip" href="#main-content" onClick={(event) => { event.preventDefault(); content.current?.focus() }}>К содержанию</a>
    <aside className="sidebar">
      <a href={catalogLink} className="brand"><span><BriefcaseBusiness size={21} aria-hidden="true" /></span>JobLab</a>
      <nav aria-label="Основная навигация">
        <a href={catalogLink} aria-current={!isProfile && !isCompanyWorks ? 'page' : undefined}><Grid2X2 size={18} aria-hidden="true" /> Кейсы</a>
        {canViewProfile && <a href={profileLink} aria-current={isProfile ? 'page' : undefined}><UserRound size={18} aria-hidden="true" /> Профиль</a>}
        {canViewCompanyWorks && <a href={companyWorksLink} aria-current={isCompanyWorks ? 'page' : undefined}><FileText size={18} aria-hidden="true" /> Работы студентов</a>}
      </nav>
    </aside>
    <div className="app-body">
      <header className="topbar">
        {slug || isProfile || isCompanyWorks ? <span className="topbar-label">Рабочее пространство</span> : <label className="search"><Search size={19} aria-hidden="true" /><span className="sr-only">Поиск по кейсам</span><input type="search" placeholder="Поиск по кейсам" value={query} onChange={(event) => setQuery(event.target.value)} /></label>}
        {accountControl ?? <span className="student"><span className="student-badge" aria-hidden="true">С</span><span>Студент</span></span>}
      </header>
      <main id="main-content" className="main-content" ref={content} tabIndex={-1}>
        {isProfile || isCompanyWorks ? (
          draftAccess === 'loading' ? <Loading label="Загружаем профиль" />
            : isProfile && canViewProfile ? (
              page === 'разбор' && detail ? <PortfolioReview key={detail} submissionId={detail} source={source} />
                : <StudentPortfolio source={source} />
            ) : isCompanyWorks && canViewCompanyWorks ? <CompanyPortfolio source={source} />
              : <p>{draftAccess === 'guest' ? 'Войдите в пилотный аккаунт, чтобы открыть раздел.'
                : draftAccess === 'error' ? draftMessages.error : 'Раздел недоступен для вашего аккаунта.'}</p>
        ) : slug ? <Editor key={route} slug={slug} initialTab={detail === 'review' ? 'review' : 'answer'} source={source} draftAccess={draftAccess} />
          : <Catalog key={source ? 'public' : 'demo'} source={source} query={query} setQuery={setQuery} />}
      </main>
    </div>
  </div>
}
