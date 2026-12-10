import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeft, ArrowRight, BarChart3, BriefcaseBusiness, Check, Clock3, FileText, Grid2X2, Layers3, Megaphone, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { cases as demoCases } from './catalog'
import type { Case } from './contracts'
import { demoCase, demoReader, demoSubmission } from './demo-data'
import type { JobLabSource } from './supabase'
import { loadWorkspace, type Workspace } from './workspace'

const icons = [BarChart3, Layers3, Megaphone]
const date = new Intl.DateTimeFormat('ru-KG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bishkek' })
const statuses = { ready: 'Разбор готов', pending: 'В очереди', processing: 'Идёт разбор', failed: 'Разбор завершился ошибкой' }
const caseLink = (slug: string) => '#кейсы/' + slug
const catalogLink = '#кейсы'

type DraftAccess = 'demo' | 'guest' | 'loading' | 'student' | 'company' | 'error'
const draftMessages = {
  guest: 'Войдите, чтобы начать работу над черновиком.',
  loading: 'Загружаем профиль…',
  company: 'Черновики доступны студентам.',
  error: 'Не удалось загрузить профиль. Обновите страницу.',
}

function Catalog({ cases, demo, query, setQuery }: {
  cases: Case[]
  demo: boolean
  query: string
  setQuery: (value: string) => void
}) {
  const [role, setRole] = useState('all')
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
          <p>Попробуйте новую роль на задаче компании. На каждый кейс уйдёт от 20 до 30 минут.</p>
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
          <div className="filters" role="group" aria-label="Фильтр по роли">
            {['all', ...roles].map((value) => (
              <button key={value} type="button" aria-pressed={value === role} onClick={() => setRole(value)}>{value === 'all' ? 'Все роли' : value}</button>
            ))}
          </div>
          {shown.length ? <div className="case-grid">{shown.map((item) => {
            const Icon = icons[cases.indexOf(item) % icons.length]
            return <Card key={item.id} className="case-card">
              <div className="case-caption"><span className="case-icon"><Icon size={22} aria-hidden="true" /></span><span>{item.role}</span></div>
              <h3>{item.title}</h3>
              <p>{item.brief}</p>
              <div className="case-facts"><span>{item.companyName}</span><span><Clock3 size={15} aria-hidden="true" />{item.durationMinutes} мин</span></div>
              <Button asChild variant="outline" className="case-action"><a href={caseLink(item.slug)} aria-label={'Открыть кейс: ' + item.title}>Открыть кейс <ArrowRight /></a></Button>
            </Card>
          })}</div> : <Card className="panel empty"><p>По этому запросу кейсов нет.</p><Button variant="outline" onClick={() => { setRole('all'); setQuery('') }}>Сбросить фильтры</Button></Card>}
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

function Editor({ item, initialTab, source, draftAccess }: {
  item: Case
  initialTab: string
  source?: JobLabSource
  draftAccess: DraftAccess
}) {
  const [result, setResult] = useState<{ workspace: Workspace } | { error: true } | null>(null)
  useEffect(() => {
    let active = true
    const load = source ? loadWorkspace(source, item.slug)
      : item.id === demoCase.id ? loadWorkspace(demoReader, item.slug, demoSubmission.id)
        : Promise.resolve({ jobCase: item, draft: null, submission: null, portfolioItem: null, invitations: [] })
    void load.then((workspace) => {
      if (active) setResult(workspace ? { workspace } : { error: true })
    }).catch(() => { if (active) setResult({ error: true }) })
    return () => { active = false }
  }, [item, source])

  return <>
    <a className="back-link" href={catalogLink}><ArrowLeft size={18} aria-hidden="true" /> Все кейсы</a>
    <div className="intro editor-intro">
      <p className="context">{item.role}</p>
      <h1>{item.title}</h1>
      <div className="editor-meta"><span><BriefcaseBusiness size={17} aria-hidden="true" />{item.companyName}</span><span><Clock3 size={17} aria-hidden="true" />{item.durationMinutes} мин</span></div>
    </div>
    {!result ? <div className="editor-grid" role="status"><span className="sr-only">Загружаем кейс</span><Skeleton className="loading-panel" /><Skeleton className="loading-panel" /></div>
      : 'error' in result ? <p role="alert">Не удалось загрузить кейс.</p>
        : <EditorContents workspace={result.workspace} initialTab={initialTab} source={source} draftAccess={draftAccess} />}
  </>
}

function EditorContents({ workspace, initialTab, source, draftAccess }: {
  workspace: Workspace
  initialTab: string
  source?: JobLabSource
  draftAccess: DraftAccess
}) {
  const { jobCase, draft, submission, portfolioItem, invitations } = workspace
  const storageKey = 'joblab:draft:' + jobCase.id
  const [answer, setAnswer] = useState(() => {
    if (source) return draft?.answer ?? ''
    try { return localStorage.getItem(storageKey) ?? draft?.answer ?? '' }
    catch { return draft?.answer ?? '' }
  })
  const [feedback, setFeedback] = useState('')
  const [preview, setPreview] = useState(false)
  const [saving, setSaving] = useState(false)
  const canSave = draftAccess === 'student' || draftAccess === 'demo'

  async function saveDraft() {
    if (!canSave || saving) return
    setSaving(true)
    setFeedback('')
    try {
      if (source) {
        await source.saveDraft(jobCase.id, answer)
        setFeedback('Черновик сохранён.')
      } else {
        localStorage.setItem(storageKey, answer)
        setFeedback('Черновик сохранён на этом устройстве.')
      }
    } catch {
      setFeedback('Не удалось сохранить черновик. Попробуйте ещё раз.')
    } finally {
      setSaving(false)
    }
  }

  return <div className="editor-grid">
    <Card className="panel brief-panel">
      <h2>Задание</h2>
      <p>{jobCase.brief}</p>
      <h3>Материалы кейса</h3>
      {jobCase.materials.map((material) => <div className="material" key={material.id}><h4>{material.title}</h4><p>{material.content}</p></div>)}
    </Card>
    <Tabs defaultValue={initialTab} className="editor-tabs">
      <TabsList aria-label="Работа над кейсом" className="workspace-tabs"><TabsTrigger value="answer">Решение</TabsTrigger><TabsTrigger value="review">Разбор</TabsTrigger></TabsList>
      <TabsContent value="answer">
        <Card className="panel answer-panel">
          <h2><label htmlFor="answer">Ваш ответ</label></h2>
          <p id="answer-help">{jobCase.answerFormat.instructions}</p>
          <Textarea id="answer" aria-describedby="answer-help" value={answer} readOnly={!canSave || saving} onChange={(event) => { setAnswer(event.target.value); setFeedback('') }} placeholder="Напишите решение здесь…" />
          <div className="answer-actions">
            <Button disabled={!canSave || saving} onClick={() => { void saveDraft() }}>{saving ? 'Сохраняем…' : 'Сохранить черновик'}</Button>
            <Dialog open={preview} onOpenChange={setPreview}>
              <DialogTrigger asChild><Button variant="outline" disabled={!answer.trim()}>Предпросмотр</Button></DialogTrigger>
              <DialogContent showCloseButton={false} className="preview-dialog">
                <DialogTitle>Предпросмотр ответа</DialogTitle>
                <DialogDescription>{jobCase.title}</DialogDescription>
                <p className="answer-text">{answer}</p>
                <DialogClose asChild><Button variant="outline">Закрыть</Button></DialogClose>
              </DialogContent>
            </Dialog>
          </div>
          <p className="save-status" role="status">{draftAccess === 'student' || draftAccess === 'demo' ? feedback : draftMessages[draftAccess]}</p>
        </Card>
      </TabsContent>
      <TabsContent value="review">
        <Card className="panel review-panel">
          <h2>ИИ-разбор</h2>
          {submission ? <>
            <p className="muted">{statuses[submission.status]} · <time dateTime={submission.submittedAt}>{date.format(new Date(submission.submittedAt))}</time></p>
            <details><summary>Отправленный ответ</summary><p className="answer-text">{submission.answer}</p></details>
            {submission.status === 'ready' && <>
              <ul className="criteria" aria-label="Оценки по критериям">{submission.review.criteria.map(({ id, score, evidence, comment }) => <li key={id}><strong>{score}/5</strong><div>{comment}{evidence && <blockquote>{evidence}</blockquote>}</div></li>)}</ul>
              {submission.review.strength && <p><strong>Сильная сторона.</strong> {submission.review.strength}</p>}
              <p><strong>Что улучшить.</strong> {submission.review.gap}</p>
              <p><strong>Следующий шаг.</strong> {submission.review.nextStep}</p>
            </>}
          </> : <p>Решение ещё не отправлено.</p>}
          {portfolioItem && <div className="material"><h3>Портфолио</h3><p>{portfolioItem.sharedWithCompany ? 'Работа открыта компании «' + jobCase.companyName + '».' : 'Работа видна только вам.'}</p><p className="muted">Добавлено <time dateTime={portfolioItem.createdAt}>{date.format(new Date(portfolioItem.createdAt))}</time></p></div>}
          {invitations.length > 0 && <div className="material"><h3>Приглашения</h3>{invitations.map((invite) => <p key={invite.id}>{invite.kind === 'interview' ? 'Собеседование' : 'Стажировка'} · {invite.companyName} · {{ sent: 'Отправлено', accepted: 'Принято', declined: 'Отклонено' }[invite.status]} · <time dateTime={invite.createdAt}>{date.format(new Date(invite.createdAt))}</time></p>)}</div>}
        </Card>
      </TabsContent>
    </Tabs>
  </div>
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
  const [catalog, setCatalog] = useState<Case[] | 'error' | null>(source ? null : demoCases)
  const content = useRef<HTMLElement>(null)
  const [, slug, tab] = route.split('/')
  const item = Array.isArray(catalog) ? catalog.find((entry) => entry.slug === slug) : undefined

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
        <a href={catalogLink} aria-current={!tab ? 'page' : undefined}><Grid2X2 size={18} aria-hidden="true" /> Кейсы</a>
        {!source && <a href={caseLink(demoCase.slug) + '/review'} aria-current={tab === 'review' ? 'page' : undefined}><BarChart3 size={19} aria-hidden="true" /> Моя практика</a>}
      </nav>
    </aside>
    <div className="app-body">
      <header className="topbar">
        {slug ? <span className="topbar-label">Рабочее пространство</span> : <label className="search"><Search size={19} aria-hidden="true" /><span className="sr-only">Поиск по кейсам</span><input type="search" placeholder="Поиск по кейсам" value={query} onChange={(event) => setQuery(event.target.value)} /></label>}
        {accountControl ?? <span className="student"><span className="student-badge" aria-hidden="true">С</span><span>Студент</span></span>}
      </header>
      <main id="main-content" className="main-content" ref={content} tabIndex={-1}>
        {catalog === null ? <div role="status"><span className="sr-only">Загружаем каталог</span><Skeleton className="loading-panel" /></div>
          : catalog === 'error' ? <p role="alert">Не удалось загрузить каталог. Обновите страницу.</p>
            : item ? <Editor key={route} item={item} initialTab={tab === 'review' ? 'review' : 'answer'} source={source} draftAccess={draftAccess} />
              : slug ? <><h1>Кейс не найден</h1><a className="back-link" href={catalogLink}>Вернуться в каталог</a></>
                : <Catalog cases={catalog} demo={!source} query={query} setQuery={setQuery} />}
      </main>
    </div>
  </div>
}
