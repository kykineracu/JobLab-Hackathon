import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, BriefcaseBusiness, ClipboardList, Clock3, FileText, Mail, Trophy } from 'lucide-react'
import type { FormEvent } from 'react'
import { Button } from './components/ui/button'
import { Card } from './components/ui/card'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './components/ui/dialog'
import { Skeleton } from './components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs'
import { Textarea } from './components/ui/textarea'
import { AnswerView } from './components/cases/AnswerView'
import { caseLink, reviewLink, solutionLink, studentWorksLink } from './urls'
import type { Invitation, StudentProfile, StudentResume, StudentWork, Submission } from './contracts'
import { demoInvitation, demoProfile, demoSubmission, demoWork } from './demo-data'
import { SubmissionReview, criterionLabels, workDate } from './SubmissionReview'
import type { JobLabSource } from './supabase'
import { ResumeForm } from './Resume'
import { studentLevel } from './student-progress'
import { useWorkspaceLoad } from './use-workspace-load'
import { DeleteSubmissionButton } from './DeleteSubmissionButton'
import './student-profile.css'
import './work-detail.css'

function ProfileFields({ profile, email, source }: { profile: StudentProfile; email: string | null; source?: JobLabSource }) {
  const [fields, setFields] = useState(profile)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')

  function change(next: Partial<StudentProfile>) {
    setFields((current) => ({ ...current, ...next }))
    setStatus('idle')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!source || status === 'saving') return
    setStatus('saving')
    try {
      setFields(await source.saveStudentProfile(fields))
      setStatus('saved')
    } catch {
      setStatus('error')
    }
  }

  return <Card className="panel">
    <h2>Данные профиля</h2>
    <form className="profile-form" onSubmit={save} aria-busy={status === 'saving'}>
      <label>Имя<input autoComplete="name" value={fields.displayName} maxLength={100}
        readOnly={!source || status === 'saving'} onChange={(event) => change({ displayName: event.target.value })} /></label>
      <label>Направление<input value={fields.direction} maxLength={100}
        readOnly={!source || status === 'saving'} onChange={(event) => change({ direction: event.target.value })} /></label>
      <label className="internship-switch">
        <input type="checkbox" role="switch" checked={fields.openToInternship}
          disabled={!source || status === 'saving'} onChange={(event) => change({ openToInternship: event.target.checked })} />
        Открыт к стажировке
      </label>
      <p className="muted">Компании видят эту карточку вместе с работами, которыми вы с ними поделились.</p>
      {email && <p className="profile-email"><strong>Почта</strong> {email} <span className="muted">· Видна только вам</span></p>}
      {source && <div className="answer-actions"><Button type="submit" disabled={status === 'saving'}>
        {status === 'saving' ? 'Сохраняем…' : 'Сохранить профиль'}
      </Button></div>}
      {status === 'saved' && <p role="status">Профиль сохранён.</p>}
      {status === 'error' && <p role="alert">Не удалось сохранить профиль. Попробуйте ещё раз.</p>}
    </form>
  </Card>
}

function Sharing({ work, source }: { work: StudentWork; source: JobLabSource }) {
  const [shared, setShared] = useState(work.portfolioItem?.sharedWithCompany ?? false)
  const [reviewShared, setReviewShared] = useState(work.portfolioItem?.reviewShared ?? false)
  const hasReview = work.status !== 'pending'
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const updating = useRef(false)

  async function update(next: boolean) {
    if (updating.current) return
    updating.current = true
    setBusy(true)
    setError(false)
    try {
      await source.setPortfolioSharing(work, next, next && hasReview)
      setShared(next)
      setReviewShared(next && hasReview)
      setConfirm(false)
    } catch {
      setError(true)
    } finally {
      updating.current = false
      setBusy(false)
    }
  }

  return <>
    <p className="muted" role="status">{shared
      ? (reviewShared ? 'Ответ и разбор доступны компании «' : 'Ответ доступен компании «') + work.companyName + '».'
      : 'Работа доступна только вам. Вы можете открыть доступ компании «' + work.companyName + '».'}</p>
    <div className="answer-actions">
      {shared && <Button variant="outline" disabled={busy} onClick={() => { void update(false) }}>Отозвать доступ</Button>}
      {(!shared || (hasReview && !reviewShared)) && <Dialog open={confirm} onOpenChange={(open) => {
          if (!busy) { setConfirm(open); setError(false) }
        }}>
          <DialogTrigger asChild><Button variant="outline">{shared ? 'Поделиться ИИ-разбором' : 'Поделиться с компанией'}</Button></DialogTrigger>
          <DialogContent className="preview-dialog" showCloseButton={false}>
            <DialogTitle>{shared ? 'Открыть ИИ-разбор компании' : 'Поделиться работой с компанией'} «{work.companyName}»?</DialogTitle>
            <DialogDescription>Компания получит решение кейса «{work.title}», дату отправки, имя, направление и статус стажировки.{hasReview && ' Она также увидит итоговый балл, оценки по критериям и рекомендации ИИ.'} Почта аккаунта доступна только вам.</DialogDescription>
            {error && <p role="alert">Не удалось открыть доступ. Обновите страницу и попробуйте ещё раз.</p>}
            <div className="answer-actions">
              <Button disabled={busy} onClick={() => { void update(true) }}>{busy ? 'Открываем доступ…' : 'Поделиться'}</Button>
              <DialogClose asChild><Button variant="outline" disabled={busy}>Отмена</Button></DialogClose>
            </div>
          </DialogContent>
        </Dialog>}
    </div>
    {error && !confirm && <p role="alert">Не удалось отозвать доступ. Попробуйте ещё раз.</p>}
  </>
}

export function WorkSharing({ submissionId, source }: { submissionId: string; source: JobLabSource }) {
  const [work, setWork] = useState<StudentWork | null | undefined>(undefined)
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    void source.listStudentWorks(submissionId).then(([work]) => { if (active) setWork(work ?? null) })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [source, submissionId])
  if (error) return <p role="alert">Не удалось загрузить настройки доступа. Обновите страницу.</p>
  if (work === undefined) return <p role="status">Загружаем настройки доступа…</p>
  if (!work) return null
  return <section className="attempt-comparison"><h3>Доступ компании</h3><Sharing work={work} source={source} /></section>
}

function WorkAnswer({ work, showAnswer = true }: { work: StudentWork; showAnswer?: boolean }) {
  const [open, setOpen] = useState(false)
  return <>
    <p className="muted">{work.companyName} · <time dateTime={work.submittedAt}>{workDate.format(new Date(work.submittedAt))}</time></p>
    {work.brief && <p className="case-copy">{work.brief}</p>}
    {showAnswer && <details className="material submitted-answer" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Отправленное решение</summary>{open && <AnswerView snapshot={work} />}
    </details>}
  </>
}

type StudentData = { profile?: StudentProfile; email?: string | null; works: StudentWork[]; invitations: Invitation[]; resume?: StudentResume; roles?: string[] }
const demoData: StudentData = { profile: demoProfile, email: null, works: [demoWork], invitations: [demoInvitation] }
const invitationStatus = { sent: 'Получено', accepted: 'Принято', declined: 'Отклонено', cancelled: 'Отменено компанией' }

export const companyInvitationStatus = { ...invitationStatus, sent: 'Отправлено', cancelled: 'Отменено' }
export const invitationTitle = { interview: 'Приглашение на знакомство', internship: 'Приглашение на стажировку' }

function InvitationCompanyDetails({ invitationId, source }: { invitationId: string; source: JobLabSource }) {
  const load = useCallback(() => source.getInvitationCompany(invitationId), [invitationId, source])
  const { data, error, reload } = useWorkspaceLoad(load)
  if (error) return <div role="alert">
    <p>Не удалось загрузить профиль компании.</p>
    <Button type="button" variant="outline" onClick={reload}>Повторить</Button>
  </div>
  if (data === undefined) return <p role="status">Загружаем профиль компании…</p>
  if (!data) return <p>Профиль по этому приглашению недоступен.</p>

  const summary = [data.industry, data.city].filter(Boolean).join(' · ')
  const contact = data.contact
  const phone = contact?.phone.replace(/[().\s-]/g, '')
  return <div className="grid gap-3">
    <h3>{data.name}</h3>
    {summary && <p className="muted">{summary}</p>}
    {data.description && <p className="whitespace-pre-line break-words">{data.description}</p>}
    {data.website && <a className="text-primary underline" href={data.website} target="_blank" rel="noopener noreferrer">Открыть сайт компании</a>}
    {contact ? <div className="grid gap-1">
      <h4>Контакт для связи</h4>
      {contact.name && <p>{contact.name}</p>}
      {contact.email && <p>Email: <a className="text-primary underline break-all"
        href={'mailto:' + encodeURIComponent(contact.email).replace('%40', '@')}>{contact.email}</a></p>}
      {contact.phone && <p>Телефон: {phone && /^\+?\d{5,20}$/.test(phone)
        ? <a className="text-primary underline" href={'tel:' + phone}>{contact.phone}</a> : contact.phone}</p>}
    </div> : <p className="muted">Компания пока не открыла контакт для этого приглашения.</p>}
  </div>
}

function StudentInvitation({ invitation, source, onResponse, hidden, onToggleHidden }: {
  invitation: Invitation
  source?: JobLabSource
  onResponse: (id: string, status: Invitation['status']) => void
  hidden: boolean
  onToggleHidden: (id: string) => void
}) {
  const request = useRef(false)
  const [status, setStatus] = useState<'idle' | 'sending' | 'error'>('idle')
  async function respond(next: 'accepted' | 'declined') {
    if (!source || request.current) return
    request.current = true
    setStatus('sending')
    try {
      const saved = await source.respondToInvitation(invitation.id, next)
      onResponse(invitation.id, saved)
      setStatus('idle')
    } catch {
      setStatus('error')
    } finally {
      request.current = false
    }
  }
  return <article className="material student-invitation">
    <div className="invitation-header"><div>
      <h3>{invitationTitle[invitation.kind]}</h3>
      <p>{invitation.companyName}{invitation.caseTitle && ' · ' + invitation.caseTitle}</p>
    </div><span className="status-badge" data-invitation-state={invitation.status}>{invitationStatus[invitation.status]}</span></div>
    <p className="muted">Получено · <time dateTime={invitation.createdAt}>{workDate.format(new Date(invitation.createdAt))}</time></p>
    {invitation.status === 'accepted' && <p className="invitation-next-step">Вы приняли приглашение. Компания видит ваш ответ.</p>}
    {invitation.status === 'sent' && <p className="invitation-next-step">Ответьте на приглашение, чтобы компания увидела ваше решение.</p>}
    {invitation.status === 'declined' && <p className="invitation-next-step">Вы отклонили приглашение. Компания видит ваш ответ.</p>}
    {invitation.status === 'cancelled' && <p className="invitation-next-step">Компания отменила это приглашение.</p>}
    {source && invitation.status === 'sent' && <div className="answer-actions">
      <Button type="button" disabled={status === 'sending'} onClick={() => { void respond('accepted') }}>Принять</Button>
      <Button type="button" variant="outline" disabled={status === 'sending'} onClick={() => { void respond('declined') }}>Отклонить</Button>
    </div>}
    {invitation.status !== 'sent' && <div className="answer-actions">
      {source && invitation.status === 'accepted' && <Dialog>
        <DialogTrigger asChild><Button type="button">Компания и контакты</Button></DialogTrigger>
        <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto">
          <DialogTitle>Компания и контакты</DialogTitle>
          <DialogDescription>Сведения о компании, которая отправила приглашение.</DialogDescription>
          <InvitationCompanyDetails invitationId={invitation.id} source={source} />
          <DialogClose asChild><Button type="button" variant="outline">Закрыть</Button></DialogClose>
        </DialogContent>
      </Dialog>}
      <Button className="invitation-hide" type="button" variant="outline" onClick={() => onToggleHidden(invitation.id)}>{hidden ? 'Вернуть в список' : 'Скрыть приглашение'}</Button>
    </div>}
    {status === 'error' && <p role="alert">Не удалось сохранить ответ. Попробуйте ещё раз.</p>}
  </article>
}

export function PortfolioLoading() {
  return <div role="status"><span className="sr-only">Загружаем данные</span><Skeleton className="loading-panel" /></div>
}

export function StudentPortfolio({ source, invitationsOnly = false, showWorks = false, onResumeSave }: {
  source?: JobLabSource; invitationsOnly?: boolean; showWorks?: boolean; onResumeSave?: () => void
}) {
  const [data, setData] = useState<StudentData | null>(() => {
    if (!source) return demoData
    const invitations = invitationsOnly ? source.peekInvitations() : undefined
    return invitations ? { works: [], invitations } : null
  })
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)
  const storageKey = 'joblab:hidden-invitations:' + (source?.userId ?? 'demo')
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
      return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []
    } catch { return [] }
  })
  const [showHidden, setShowHidden] = useState(false)

  function toggleHidden(id: string) {
    const next = hiddenIds.includes(id) ? hiddenIds.filter((item) => item !== id) : [...hiddenIds, id]
    setHiddenIds(next)
    try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* Still hide it for this session. */ }
  }

  useEffect(() => {
    if (!source) return
    let active = true
    let request = 0
    function load() {
      if (!source) return
      const current = ++request
      if (invitationsOnly) {
        void source.listInvitations().then((invitations) => {
          if (!active || request !== current) return
          setData({ works: [], invitations })
          setError(false)
        }).catch(() => { if (active && request === current) setError(true) })
        return
      }
      void Promise.all([source.getStudentProfile(), source.listStudentWorks(), source.listInvitations(), source.getStudentResume(),
        source.listCases().catch(() => [])]).then(([account, works, invitations, resume, cases]) => {
        if (active && request === current) {
          setData({ ...account, works, invitations, resume, roles: [...new Set(cases.map((item) => item.role))] })
          setError(false)
        }
      }).catch(() => { if (active && request === current) setError(true) })
    }
    load()
    window.addEventListener('focus', load)
    const refresh = invitationsOnly ? window.setInterval(() => { if (!document.hidden) load() }, 10_000) : undefined
    return () => { active = false; window.removeEventListener('focus', load); window.clearInterval(refresh) }
  }, [source, revision, invitationsOnly])

  const completed = new Set(data?.works.filter((work) => work.status !== 'pending').map((work) => work.caseId)).size
  const { level } = studentLevel(completed)
  const hiddenInvitations = data?.invitations.filter((invitation) => hiddenIds.includes(invitation.id) && invitation.status !== 'sent') ?? []
  const visibleInvitations = data?.invitations.filter((invitation) => !hiddenIds.includes(invitation.id) || invitation.status === 'sent') ?? []

  const invitationList = data && <Card className="panel">
    {!invitationsOnly && <h2>Приглашения</h2>}
    {data.invitations.length === 0 && <p className="muted">Приглашений пока нет.</p>}
    {data.invitations.length > 0 && visibleInvitations.length === 0 && <p className="muted">Все обработанные приглашения скрыты.</p>}
    {[...visibleInvitations, ...(showHidden ? hiddenInvitations : [])].map((invitation) => <StudentInvitation key={invitation.id} invitation={invitation} source={source}
      hidden={hiddenIds.includes(invitation.id) && invitation.status !== 'sent'} onToggleHidden={toggleHidden}
      onResponse={(id, status) => {
        setData((current) => current && ({
          ...current,
          invitations: current.invitations.map((entry) => entry.id === id ? { ...entry, status } : entry),
        }))
        setRevision((value) => value + 1)
      }} />)}
    {hiddenInvitations.length > 0 && <div className="invitation-hidden-controls">
      <Button type="button" variant="outline" onClick={() => setShowHidden((value) => !value)}>{showHidden ? 'Скрыть обработанные' : `Показать скрытые (${hiddenInvitations.length})`}</Button>
      <p className="muted">Скрытые приглашения сохраняются только в этом браузере.</p>
    </div>}
  </Card>

  return <div className={invitationsOnly ? undefined : 'student-profile-page'}>
    <div className="intro"><h1>{invitationsOnly ? 'Приглашения' : 'Профиль студента'}</h1>
      {!source && <p>Демонстрационный профиль</p>}
      {!invitationsOnly && data && <div className="student-profile-progress">
        <strong><Trophy size={16} aria-hidden="true" /> Уровень {level}</strong>
        <p>Кейсов с готовым разбором: {completed}</p>
      </div>}
    </div>
    {error && <p role="alert">{invitationsOnly ? 'Не удалось загрузить приглашения.' : 'Не удалось загрузить профиль.'} <Button variant="outline" onClick={() => setRevision((value) => value + 1)}>Повторить</Button></p>}
    {!data ? !error && <PortfolioLoading /> : invitationsOnly ? invitationList : <Tabs defaultValue={showWorks ? 'works' : 'resume'} className="student-profile-tabs">
        <TabsList className="student-profile-tab-list" aria-label="Разделы профиля">
          <TabsTrigger value="resume"><FileText aria-hidden="true" />{source && data.resume ? 'Резюме' : 'Данные профиля'}</TabsTrigger>
          <TabsTrigger value="works"><ClipboardList aria-hidden="true" />Завершённые работы</TabsTrigger>
          <TabsTrigger value="invitations"><Mail aria-hidden="true" />Приглашения</TabsTrigger>
        </TabsList>
        <TabsContent value="resume" forceMount className="student-profile-tab-panel">
          {source && data.resume
            ? <ResumeForm resume={data.resume} email={data.email ?? null} source={source} roles={data.roles ?? []} onSave={onResumeSave} />
            : <ProfileFields profile={data.profile ?? demoProfile} email={data.email ?? null} />}
        </TabsContent>
        <TabsContent value="works" forceMount className="student-profile-tab-panel">
          <section className="portfolio-stack student-profile-works" aria-labelledby="completed-works">
            <h2 id="completed-works">Завершённые работы</h2>
            {data.works.length === 0 && <Card className="panel"><p>Здесь появятся разобранные работы и отправленные решения кейсов без ИИ.</p></Card>}
            {data.works.map((work) => {
              const skills = [...new Set(work.skillCriteria.filter((id) => Object.hasOwn(criterionLabels, id)).map((id) => criterionLabels[id]))]
              return <Card className="panel student-profile-work" key={work.submissionId}>
                <header>
                  <h3>{work.title}</h3>
                  {work.score && <p className="status-badge">{work.score.earned} из {work.score.possible} баллов</p>}
                  {work.status === 'pending' && <p className="status-badge" data-closed="true">Без ИИ-разбора</p>}
                </header>
                <WorkAnswer work={work} showAnswer={false} />
                {skills.length > 0 && <div><h4>Примеры навыков</h4><ul className="work-skills">{skills.map((skill) => <li key={skill}>{skill}</li>)}</ul></div>}
                <div className="answer-actions">
                  <Button asChild variant="outline"><a href={solutionLink(work.submissionId)} aria-label={'Открыть решение работы «' + work.title + '»'}>Открыть решение</a></Button>
                  {work.status !== 'pending' && <Button asChild variant="outline"><a href={reviewLink(work.submissionId)} aria-label={'Открыть разбор работы «' + work.title + '»'}>Открыть разбор</a></Button>}
                </div>
                {source && <div className="student-profile-sharing"><Sharing work={work} source={source} /></div>}
              </Card>
            })}
          </section>
        </TabsContent>
        <TabsContent value="invitations" forceMount className="student-profile-tab-panel">
          {invitationList}
        </TabsContent>
      </Tabs>}
  </div>
}

export function PortfolioReview({ submissionId, source, solutionOnly = false }: {
  submissionId: string; source?: JobLabSource; solutionOnly?: boolean
}) {
  const [data, setData] = useState<{ submission: Submission; work: StudentWork; previous: Submission | null } | null | undefined>(undefined)
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      if (!source) return submissionId === demoSubmission.id ? { submission: demoSubmission, work: demoWork, previous: null } : null
      const [submission, [work]] = await Promise.all([source.getSubmission(submissionId), source.listStudentWorks(submissionId)])
      if (!submission || !work) return null
      const previous = !solutionOnly && submission.previousSubmissionId
        ? await source.getSubmission(submission.previousSubmissionId) : null
      return { submission, work, previous }
    }
    void load().then((result) => { if (active) setData(result) }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [source, submissionId, solutionOnly])

  const hasReview = data?.submission.status === 'ready'
  return <div className="work-detail">
    <a className="back-link work-detail-back" href={studentWorksLink}>
      <ArrowLeft size={18} aria-hidden="true" /> К завершённым работам
    </a>
    <header className="work-detail-header">
      <h1>{solutionOnly ? 'Решение работы' : 'Разбор работы'}</h1>
      {data && <>
        <p className="work-detail-title">{data.work.title}</p>
        <ul className="work-detail-meta">
          <li><BriefcaseBusiness size={17} aria-hidden="true" /> {data.work.companyName}</li>
          <li><Clock3 size={17} aria-hidden="true" /> <time dateTime={data.work.submittedAt}>{workDate.format(new Date(data.work.submittedAt))}</time></li>
          {data.work.status === 'pending' && <li className="status-badge" data-closed="true">Без ИИ-разбора</li>}
        </ul>
        {source && <DeleteSubmissionButton source={source} submissionId={submissionId} returnTo={studentWorksLink} />}
      </>}
    </header>
    {error ? <p className="work-detail-panel" role="alert">
      {solutionOnly ? 'Не удалось загрузить решение. Обновите страницу.' : 'Не удалось загрузить разбор. Обновите страницу.'}
    </p> : data === undefined ? <PortfolioLoading />
      : data ? <>
        {hasReview && <nav className="work-detail-nav" aria-label="Разделы работы">
          <a href={solutionLink(submissionId)} aria-current={solutionOnly ? 'page' : undefined}>
            <FileText size={17} aria-hidden="true" /> Решение
          </a>
          <a href={reviewLink(submissionId)} aria-current={solutionOnly ? undefined : 'page'}>
            <ClipboardList size={17} aria-hidden="true" /> Разбор
          </a>
        </nav>}
        {solutionOnly ? <section className="work-detail-panel work-detail-solution" aria-labelledby="work-solution-heading">
          <h2 id="work-solution-heading">Отправленное решение</h2>
          <AnswerView snapshot={data.submission} />
        </section> : data.submission.status === 'ready' ? <>
          <SubmissionReview submission={data.submission} previous={data.previous} example={!source} portfolio />
          {(source || data.work.caseSlug) && <section className="work-detail-panel" aria-labelledby="work-access-heading">
            <h2 id="work-access-heading">{source ? 'Доступ к работе' : 'Попытка в кейсе'}</h2>
            {source && <Sharing work={data.work} source={source} />}
            {data.work.caseSlug && <div className="answer-actions">
              <Button asChild variant="outline"><a href={caseLink(data.work.caseSlug, data.submission.id)}>Открыть попытку в кейсе</a></Button>
            </div>}
          </section>}
        </> : <p className="work-detail-panel">Разбор недоступен.</p>}
      </> : <p className="work-detail-panel">{solutionOnly ? 'Решение недоступно.' : 'Разбор недоступен.'}</p>}
  </div>
}

export function CaseProposalForm({ companyId, source, onSubmitted }: {
  companyId: string; source: JobLabSource; onSubmitted: () => void
}) {
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'invalid' | 'error'>('idle')
  const busy = status === 'sending'

  async function propose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const proposal = {
      title: String(fields.get('title')).trim(),
      role: String(fields.get('role')).trim(),
      brief: String(fields.get('brief')).trim(),
      materials: String(fields.get('materials')).trim(),
    }
    if (!proposal.title || !proposal.role || !proposal.brief) {
      setStatus('invalid')
      return
    }
    setStatus('sending')
    try {
      await source.proposeCase(companyId, proposal)
      form.reset()
      setStatus('sent')
      onSubmitted()
    } catch {
      setStatus('error')
    }
  }

  return <Card className="panel company-proposal">
    <div className="company-panel-heading">
      <span className="case-icon"><ClipboardList size={20} aria-hidden="true" /></span>
      <h2>Предложить кейс</h2>
    </div>
    <form className="profile-form" onSubmit={propose} aria-busy={busy}>
      <label>Название<input name="title" required maxLength={160} readOnly={busy} /></label>
      <label>Роль<input name="role" required maxLength={100} readOnly={busy} /></label>
      <label>Описание<Textarea name="brief" required maxLength={6000} readOnly={busy} /></label>
      <label>Материалы<Textarea name="materials" maxLength={12000} readOnly={busy} aria-describedby="proposal-materials-help" /></label>
      <p className="muted" id="proposal-materials-help">Вставьте текст или ссылки на материалы, если они есть.</p>
      <div className="answer-actions"><Button type="submit" data-glass-tone="prominent" disabled={busy}>{busy ? 'Отправляем…' : 'Отправить на проверку'}</Button></div>
      {status === 'sent' && <p role="status">Кейс отправлен на проверку.</p>}
      {status === 'invalid' && <p role="alert">Заполните название, роль и описание.</p>}
      {status === 'error' && <p role="alert">Не удалось отправить кейс. Попробуйте ещё раз.</p>}
    </form>
  </Card>
}
