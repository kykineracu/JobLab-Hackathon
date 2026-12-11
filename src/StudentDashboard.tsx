import { useCallback, useState } from 'react'
import { ArrowRight, CheckCircle2, ChevronRight, Clock3, FileText, FolderOpen, Mail, Trophy } from 'lucide-react'
import { Button } from './components/ui/button'
import { Progress } from './components/ui/progress'
import { Skeleton } from './components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs'
import { useWorkspaceLoad } from './use-workspace-load'
import { cases as demoCases } from './catalog'
import { loadDashboardData, peekDashboardData } from './dashboard-data'
import { demoInvitation, demoWork } from './demo-data'
import { listDemoActivity } from './demo-workspace'
import type { Case, StudentProfile, StudentWork, SubmissionStatus } from './contracts'
import { currentDraft, hasUnsubmittedDraft, studentLevel } from './student-progress'
import { workDate } from './SubmissionReview'
import type { JobLabSource } from './supabase'
import { caseLink, catalogLink, reviewLink, solutionLink, studentInvitationsLink } from './urls'
import './student-dashboard.css'

type ActivityRow = {
  id: string
  title: string
  companyName: string
  href: string
  action: string
  label: string
  date?: string
  score?: StudentWork['score']
}

const reviewStatus: Record<SubmissionStatus, string> = {
  pending: 'В очереди на разбор',
  processing: 'Идёт разбор',
  ready: 'Разбор готов',
  failed: 'Ошибка разбора',
}

function WorkList({ rows, empty, completed = false }: { rows: ActivityRow[]; empty: string; completed?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  if (!rows.length) return <p className="dashboard-empty">{empty}</p>
  const Icon = completed ? CheckCircle2 : FileText

  return <>
    <ul className="dashboard-work-list">
      {(expanded ? rows : rows.slice(0, 3)).map((row) => <li key={row.id}>
        <div className="dashboard-work-icon"><Icon size={19} aria-hidden="true" /></div>
        <div className="dashboard-work-copy">
          <h3>{row.title}</h3>
          <p>{row.companyName}{row.date && <> · <time dateTime={row.date}>{workDate.format(new Date(row.date))}</time></>}</p>
          <p className="dashboard-work-status">{row.label}{row.score && ' · ' + row.score.earned + ' из ' + row.score.possible + ' баллов'}</p>
        </div>
        <Button asChild variant="ghost"><a href={row.href} aria-label={row.action + ' — ' + row.title}>{row.action}<ChevronRight aria-hidden="true" /></a></Button>
      </li>)}
    </ul>
    {rows.length > 3 && <Button variant="outline" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Свернуть список' : 'Показать ещё ' + (rows.length - 3)}
    </Button>}
  </>
}

const directionGroups = [/аналит|данн/i, /маркет/i, /дизайн|\bUX\b/i, /разработ|программ|javascript/i]

function directionMatch(role: string, preferred: string) {
  if (!preferred) return 0
  if (role.toLocaleLowerCase('ru') === preferred.toLocaleLowerCase('ru')) return 2
  return Number(directionGroups.some((pattern) => pattern.test(role) && pattern.test(preferred)))
}

function NextCase({ item }: { item?: Pick<Case, 'title' | 'slug' | 'role' | 'companyName'> }) {
  return <section className="dashboard-next" aria-labelledby="dashboard-next-heading">
    <div>
      <p className="dashboard-next-label"><FolderOpen size={17} aria-hidden="true" /> {item ? 'Продолжить работу' : 'Практика'}</p>
      <h2 id="dashboard-next-heading">{item?.title ?? 'Выберите следующий кейс'}</h2>
      <p className="dashboard-next-meta">{item ? [item.role, item.companyName].join(' · ') : 'Выберите задачу по своему направлению и подготовьте решение.'}</p>
      <Button asChild className="dashboard-next-action"><a href={item ? caseLink(item.slug) : catalogLink}>
        {item ? 'Продолжить задание' : 'Открыть каталог'} <ArrowRight aria-hidden="true" />
      </a></Button>
    </div>
  </section>
}

export function StudentDashboard({ source, profile }: {
  source?: JobLabSource
  profile?: Pick<StudentProfile, 'displayName' | 'direction'>
}) {
  const load = useCallback(async () => {
    if (!source) return { cases: demoCases, activity: listDemoActivity(demoCases), works: [demoWork], invitations: [demoInvitation] }
    return loadDashboardData(source)
  }, [source])
  const initialData = useCallback(() => source && peekDashboardData(source), [source])
  const { data, error, reload } = useWorkspaceLoad(load, Boolean(source), initialData)
  const name = profile?.displayName.trim()

  return <div className="student-dashboard">
    <header className="dashboard-heading">
      <h1>Dashboard</h1>
      <p>{name ? 'Привет, ' + name + '!' : 'Ваш прогресс и задания для практики'}</p>
    </header>
    {error ? <div className="dashboard-panel" role="alert">
      <p>Не удалось загрузить дашборд.</p><Button variant="outline" onClick={reload}>Повторить</Button>
    </div> : null}
    {data ? <DashboardContents data={data} direction={profile?.direction.trim() ?? ''} source={source} />
      : !error && <div role="status"><span className="sr-only">Загружаем данные</span><Skeleton className="loading-panel" /></div>}
  </div>
}

function DashboardContents({ data, direction, source }: {
  data: {
    cases: Awaited<ReturnType<JobLabSource['listCases']>>
    activity: Awaited<ReturnType<JobLabSource['listCaseActivity']>>
    works: StudentWork[]
    invitations: Awaited<ReturnType<JobLabSource['listInvitations']>>
  }
  direction: string
  source?: JobLabSource
}) {
  const byCase = new Map(data.activity.map((entry) => [entry.caseId, entry]))
  const cases = data.cases.map((item) => {
    const activity = byCase.get(item.id)
    const draft = currentDraft(item.id, activity, source?.userId)
    return { item, draft: hasUnsubmittedDraft(draft, activity?.submission) ? draft : null, submission: activity?.submission }
  })
  const drafts = cases.filter(({ draft }) => draft)
    .sort((left, right) => (right.draft?.updatedAt ?? '').localeCompare(left.draft?.updatedAt ?? ''))
  const current = drafts.find(({ item }) => item.acceptingSubmissions !== false)?.item
  const attempted = new Set(data.works.map((work) => work.caseId))

  const completed: ActivityRow[] = data.works.map((work) => ({
    id: work.submissionId, title: work.title, companyName: work.companyName, date: work.submittedAt, score: work.score,
    href: work.status === 'pending' ? solutionLink(work.submissionId) : reviewLink(work.submissionId),
    action: work.status === 'pending' ? 'К решению' : 'К разбору',
    label: work.status === 'pending' ? 'Отправлено без ИИ-разбора' : reviewStatus.ready,
  }))
  const knownSubmissions = new Set(completed.map((row) => row.id))
  const reviewedCases = new Set(data.works.filter((work) => work.status !== 'pending').map((work) => work.caseId))
  const submitted: ActivityRow[] = []
  for (const { item, submission } of cases) {
    if (!submission) continue
    attempted.add(item.id)
    if (submission.status === 'ready' || byCase.get(item.id)?.completed) reviewedCases.add(item.id)
    if (knownSubmissions.has(submission.id)) continue
    const row = {
      id: submission.id, title: item.title, companyName: item.companyName, date: submission.submittedAt,
      href: caseLink(item.slug, submission.id),
      action: submission.status === 'ready' ? 'К разбору' : 'К отправке',
      label: !source && submission.status === 'pending' ? 'Сохранено в браузере' : reviewStatus[submission.status],
    }
    if (submission.status === 'ready' || !source) completed.push(row)
    else submitted.push(row)
  }
  const mostRecentFirst = (left: ActivityRow, right: ActivityRow) => (right.date ?? '').localeCompare(left.date ?? '')
  completed.sort(mostRecentFirst)
  submitted.sort(mostRecentFirst)

  const { level, nextMilestone } = studentLevel(reviewedCases.size)
  const invitations = data.invitations.filter((item) => item.status === 'sent').length
  const recommended = cases.filter(({ item, draft }) => !draft && !attempted.has(item.id) && item.acceptingSubmissions !== false)
    .map(({ item }) => ({ item, match: directionMatch(item.role, direction) }))
    .sort((left, right) => right.match - left.match
      || Number(right.item.sourceKind === 'company') - Number(left.item.sourceKind === 'company')
      || left.item.durationMinutes - right.item.durationMinutes
      || left.item.title.localeCompare(right.item.title, 'ru'))
    .slice(0, 3)

  return <>
    <div className="dashboard-overview">
      <NextCase item={current} />
      <section className="dashboard-panel dashboard-level" aria-labelledby="dashboard-level-heading">
        <div className="dashboard-level-heading">
          <span className="dashboard-level-icon"><Trophy size={23} aria-hidden="true" /></span>
          <div><h2 id="dashboard-level-heading">Ваш уровень</h2><strong>Уровень {level}</strong></div>
        </div>
        {nextMilestone ? <div className="dashboard-level-progress">
          <div><span>До уровня {level + 1}</span><strong>{reviewedCases.size} из {nextMilestone}</strong></div>
          <Progress value={reviewedCases.size} max={nextMilestone} aria-label={'Кейсы с разбором для уровня ' + (level + 1)} />
          <p>Учитываются кейсы с готовым разбором.</p>
        </div> : <p className="dashboard-level-max">Максимальный уровень · Кейсов с разбором: {reviewedCases.size}</p>}
        {invitations > 0 && <a className="dashboard-invitations" href={studentInvitationsLink}>
          <Mail size={17} aria-hidden="true" /> Новые приглашения <strong>{invitations}</strong><ChevronRight size={16} aria-hidden="true" />
        </a>}
      </section>
    </div>

    <section className="dashboard-panel dashboard-work" aria-labelledby="dashboard-work-heading">
      <h2 id="dashboard-work-heading">Мои задания</h2>
      <Tabs defaultValue="completed">
        <TabsList aria-label="Статус заданий" className="dashboard-work-tabs">
          <TabsTrigger value="completed">Завершённые <span>{completed.length}</span></TabsTrigger>
          <TabsTrigger value="drafts">Черновики <span>{drafts.length}</span></TabsTrigger>
          <TabsTrigger value="submitted">Отправлены <span>{submitted.length}</span></TabsTrigger>
        </TabsList>
        <TabsContent value="completed"><WorkList rows={completed} empty="У вас пока нет завершённых заданий." completed /></TabsContent>
        <TabsContent value="drafts"><WorkList empty="Начните решать кейс, и черновик появится здесь." rows={drafts.map(({ item, draft }) => ({
          id: item.id, title: item.title, companyName: item.companyName, href: caseLink(item.slug), date: draft?.updatedAt,
          action: item.acceptingSubmissions === false ? 'Открыть' : 'Продолжить',
          label: item.acceptingSubmissions === false ? 'Приём решений закрыт' : 'В работе',
        }))} /></TabsContent>
        <TabsContent value="submitted"><WorkList rows={submitted} empty="Сейчас нет решений, ожидающих разбора." /></TabsContent>
      </Tabs>
    </section>

    <section className="dashboard-recommendations" aria-labelledby="dashboard-recommendations-heading">
      <div className="dashboard-section-heading">
        <h2 id="dashboard-recommendations-heading">Рекомендованные проекты</h2>
        <Button variant="outline" asChild><a href={catalogLink}>Все кейсы <ArrowRight aria-hidden="true" /></a></Button>
      </div>
      {recommended.length ? <ul className="dashboard-projects">
        {recommended.map(({ item, match }) => <li key={item.id}>
          <a className="dashboard-panel dashboard-project" href={caseLink(item.slug)}>
            <p className="dashboard-project-role">{item.role}</p>
            <h3>{item.title}</h3>
            <p className="dashboard-project-meta"><Clock3 size={15} aria-hidden="true" /> {item.durationMinutes} мин
              <span>· {match ? 'По вашему направлению' : item.companyName}</span>
              <ArrowRight className="dashboard-project-arrow" size={18} aria-hidden="true" />
            </p>
          </a>
        </li>)}
      </ul> : <p className="dashboard-panel dashboard-empty">Пока нет новых кейсов для рекомендации.</p>}
    </section>
  </>
}
