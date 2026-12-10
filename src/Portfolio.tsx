import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { BookOpen, Building2, ClipboardList, Files, RefreshCw, Send } from 'lucide-react'
import { Button } from './components/ui/button'
import { Card } from './components/ui/card'
import { CatalogSelect } from './components/ui/catalog-select'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './components/ui/dialog'
import { Skeleton } from './components/ui/skeleton'
import { Textarea } from './components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from './components/ui/tooltip'
import { AnswerView } from './components/cases/AnswerView'
import { caseLink, profileLink, reviewLink, solutionLink } from './urls'
import type { CompanyInvitation, CompanyWork, CompanyWorkspace, Invitation, StudentProfile, StudentWork, Submission } from './contracts'
import { demoCase, demoInvitation, demoPortfolioItem, demoSubmission } from './demo-data'
import { SubmissionReview, criterionLabels, workDate } from './SubmissionReview'
import type { JobLabSource } from './supabase'

const demoProfile: StudentProfile = {
  displayName: 'Айдана',
  direction: 'Аналитика продукта',
  openToInternship: false,
}

const demoWork: StudentWork = {
  submissionId: demoSubmission.id,
  caseId: demoCase.id,
  companyId: 'demo-company',
  title: demoCase.title,
  companyName: demoCase.companyName,
  submittedAt: demoSubmission.submittedAt,
  answer: demoSubmission.answer,
  brief: demoCase.brief,
  caseSlug: demoCase.slug,
  skillCriteria: ['comparison'],
  score: { earned: 6, possible: 10 },
  portfolioItem: demoPortfolioItem,
}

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
      await source.setPortfolioSharing(work, next)
      setShared(next)
      setConfirm(false)
    } catch {
      setError(true)
    } finally {
      updating.current = false
      setBusy(false)
    }
  }

  return <>
    <p className="muted" role="status">{shared ? 'Доступ есть у компании «' + work.companyName + '».' : 'Работа доступна только вам.'}</p>
    <div className="answer-actions">
      {shared
        ? <Button variant="outline" disabled={busy} onClick={() => { void update(false) }}>Отозвать доступ</Button>
        : <Dialog open={confirm} onOpenChange={(open) => {
          if (!busy) { setConfirm(open); setError(false) }
        }}>
          <DialogTrigger asChild><Button variant="outline">Поделиться с компанией</Button></DialogTrigger>
          <DialogContent className="preview-dialog" showCloseButton={false}>
            <DialogTitle>Поделиться работой с «{work.companyName}»?</DialogTitle>
            <DialogDescription>Компания получит решение кейса «{work.title}», дату отправки, имя, направление и статус стажировки. Личный разбор и почта останутся доступны вам.</DialogDescription>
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

export function ReadyWorkSharing({ submissionId, source }: { submissionId: string; source: JobLabSource }) {
  const [work, setWork] = useState<StudentWork | null | undefined>(undefined)
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    void source.listStudentWorks(submissionId).then(([work]) => { if (active) setWork(work ?? null) })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [source, submissionId])
  if (error) return <p role="alert">Не удалось загрузить настройки доступа. Обновите страницу.</p>
  if (!work) return null
  return <section className="attempt-comparison"><h3>Доступ компании</h3><Sharing work={work} source={source} /></section>
}

function WorkAnswer({ work, showAnswer = true }: { work: StudentWork | CompanyWork; showAnswer?: boolean }) {
  const [open, setOpen] = useState(false)
  return <>
    <p className="muted">{work.companyName} · <time dateTime={work.submittedAt}>{workDate.format(new Date(work.submittedAt))}</time></p>
    {work.brief && <p className="case-copy">{work.brief}</p>}
    {showAnswer && <details className="material" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Отправленное решение</summary>{open && <AnswerView snapshot={work} />}
    </details>}
  </>
}

type StudentData = { profile: StudentProfile; email: string | null; works: StudentWork[]; invitations: Invitation[] }
const demoData: StudentData = { profile: demoProfile, email: null, works: [demoWork], invitations: [demoInvitation] }
const invitationStatus = { sent: 'Получено', accepted: 'Принято', declined: 'Отклонено' }

const companyInvitationStatus = { ...invitationStatus, sent: 'Отправлено' }
const invitationTitle = { interview: 'Приглашение на знакомство', internship: 'Приглашение на стажировку' }

function StudentInvitation({ invitation, source, onResponse }: {
  invitation: Invitation
  source?: JobLabSource
  onResponse: (id: string, status: Invitation['status']) => void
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
  return <article className="material">
    <h3>{invitationTitle[invitation.kind]}</h3>
    <p>{invitation.companyName} · {invitation.caseTitle}</p>
    <p className="muted" role="status">{invitationStatus[invitation.status]} · <time dateTime={invitation.createdAt}>{workDate.format(new Date(invitation.createdAt))}</time></p>
    {source && invitation.status === 'sent' && <div className="answer-actions">
      <Button type="button" disabled={status === 'sending'} onClick={() => { void respond('accepted') }}>Принять</Button>
      <Button type="button" variant="outline" disabled={status === 'sending'} onClick={() => { void respond('declined') }}>Отклонить</Button>
    </div>}
    {status === 'error' && <p role="alert">Не удалось сохранить ответ. Попробуйте ещё раз.</p>}
  </article>
}

function PortfolioLoading() {
  return <div role="status"><span className="sr-only">Загружаем данные</span><Skeleton className="loading-panel" /></div>
}

export function StudentPortfolio({ source }: { source?: JobLabSource }) {
  const [data, setData] = useState<StudentData | null>(source ? null : demoData)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!source) return
    let active = true
    let request = 0
    function load() {
      if (!source) return
      const current = ++request
      void Promise.all([source.getStudentProfile(), source.listStudentWorks(), source.listInvitations()]).then(([account, works, invitations]) => {
        if (active && request === current) {
          setData({ ...account, works, invitations })
          setError(false)
        }
      }).catch(() => { if (active && request === current) setError(true) })
    }
    load()
    window.addEventListener('focus', load)
    return () => { active = false; window.removeEventListener('focus', load) }
  }, [source])

  const completed = new Set(data?.works.map((work) => work.caseId)).size
  const level = completed >= 6 ? 3 : completed >= 3 ? 2 : 1

  return <>
    <div className="intro"><h1>Профиль студента</h1>{!source && <p>Демонстрационный профиль</p>}</div>
    {error ? <p role="alert">Не удалось загрузить профиль. Обновите страницу.</p>
      : !data ? <PortfolioLoading /> : <div className="portfolio-layout">
        <div className="portfolio-stack">
          <ProfileFields profile={data.profile} email={data.email} source={source} />
          <Card className="panel">
            <h2>Уровень {level}</h2>
            <p>Кейсов с готовым разбором: <strong>{completed}</strong></p>
            <p className="muted">Уровень 1 — до 2 кейсов, уровень 2 — от 3, уровень 3 — от 6.</p>
          </Card>
          <Card className="panel">
            <h2>Приглашения</h2>
            {data.invitations.length === 0 && <p className="muted">Приглашений пока нет.</p>}
            {data.invitations.map((invitation) => <StudentInvitation key={invitation.id} invitation={invitation} source={source}
              onResponse={(id, status) => setData((current) => current && ({
                ...current,
                invitations: current.invitations.map((entry) => entry.id === id ? { ...entry, status } : entry),
              }))} />)}
          </Card>
        </div>
        <section className="portfolio-stack" aria-labelledby="completed-works">
          <h2 id="completed-works">Завершённые работы</h2>
          {data.works.length === 0 && <Card className="panel"><p>Работа появится здесь после готовности разбора.</p></Card>}
          {data.works.map((work) => {
            const skills = [...new Set(work.skillCriteria.filter((id) => Object.hasOwn(criterionLabels, id)).map((id) => criterionLabels[id]))]
            return <Card className="panel" key={work.submissionId}>
              <h3>{work.title}</h3>
              <WorkAnswer work={work} showAnswer={false} />
              {work.score && <p><strong>{work.score.earned} из {work.score.possible} баллов</strong></p>}
              {skills.length > 0 && <div><h4>Примеры навыков</h4><ul className="work-skills">{skills.map((skill) => <li key={skill}>{skill}</li>)}</ul></div>}
              <div className="answer-actions">
                <Button asChild variant="outline"><a href={solutionLink(work.submissionId)} aria-label={'Открыть решение работы «' + work.title + '»'}>Открыть решение</a></Button>
                <Button asChild variant="outline"><a href={reviewLink(work.submissionId)} aria-label={'Открыть разбор работы «' + work.title + '»'}>Открыть разбор</a></Button>
              </div>
              {source && <Sharing work={work} source={source} />}
            </Card>
          })}
        </section>
      </div>}
  </>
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
      const previous = submission.previousSubmissionId ? await source.getSubmission(submission.previousSubmissionId) : null
      return { submission, work, previous }
    }
    void load().then((result) => { if (active) setData(result) }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [source, submissionId])

  return <>
    <a className="back-link" href={profileLink}>К профилю</a>
    <div className="intro editor-intro"><h1>{solutionOnly ? 'Решение работы' : 'Разбор работы'}</h1>{data && <p>{data.work.title}</p>}</div>
    {error ? <p role="alert">Не удалось загрузить разбор. Обновите страницу.</p>
      : data === undefined ? <PortfolioLoading />
        : data?.submission.status === 'ready' && solutionOnly
          ? <Card className="panel portfolio-review">
            <AnswerView snapshot={data.submission} />
            <Button asChild variant="outline"><a href={reviewLink(data.submission.id)}>Открыть разбор</a></Button>
          </Card>
          : data?.submission.status === 'ready' ? <Card className="panel portfolio-review">
            <SubmissionReview submission={data.submission} previous={data.previous} example={!source} />
            {source && <Sharing work={data.work} source={source} />}
            {data.work.caseSlug && <Button asChild variant="outline"><a href={caseLink(data.work.caseSlug, data.submission.id)}>Открыть попытку в кейсе</a></Button>}
          </Card>
          : <p>Разбор недоступен.</p>}
  </>
}

function CaseProposalForm({ companyId, source, onSubmitted }: {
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

function CompanyWorkCard({ work, source, onInvite }: { work: CompanyWork; source: JobLabSource; onInvite: () => void }) {
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const request = useRef(false)

  async function invite(kind: Invitation['kind']) {
    if (request.current) return
    request.current = true
    setStatus('sending')
    try {
      await source.sendWorkInvitation(work, kind)
      setStatus('sent')
      onInvite()
    } catch {
      setStatus('error')
    } finally {
      request.current = false
    }
  }

  return <Card className="panel">
    <div className="material">
      <h4>{work.author.displayName || 'Студент JobLab'}</h4>
      {work.author.direction && <p>{work.author.direction}</p>}
      <p>{work.author.openToInternship ? 'Открыт к стажировке' : 'Готовность к стажировке выключена'}</p>
    </div>
    <WorkAnswer work={work} />
    {work.invitationId || status === 'sent'
      ? <p role="status">Приглашение · {companyInvitationStatus[work.invitationStatus ?? 'sent']}</p>
      : work.author.openToInternship && <div className="answer-actions">
        <Button type="button" disabled={status === 'sending'} onClick={() => { void invite('interview') }}>Пригласить на знакомство</Button>
        <Button type="button" variant="outline" disabled={status === 'sending'} onClick={() => { void invite('internship') }}>Пригласить на стажировку</Button>
      </div>}
    {status === 'sending' && <p role="status">Отправляем приглашение…</p>}
    {status === 'error' && <p role="alert">Не удалось отправить приглашение. Обновите кабинет и проверьте доступ к работе и готовность автора.</p>}
  </Card>
}

export function CompanyPortfolio({ source }: { source: JobLabSource }) {
  const [data, setData] = useState<{ companies: CompanyWorkspace[]; works: CompanyWork[]; invitations: CompanyInvitation[] } | null>(null)
  const [companyId, setCompanyId] = useState('')
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    let request = 0
    async function loadWorks() {
      const current = ++request
      try {
        const [companies, works, invitations] = await Promise.all([source.listCompanyWorkspaces(), source.listCompanyWorks(), source.listCompanyInvitations()])
        if (active && current === request) { setData({ companies, works, invitations }); setError(false) }
      } catch {
        if (active && current === request) { setData(null); setError(true) }
      }
    }
    void loadWorks()
    window.addEventListener('focus', loadWorks)
    const interval = window.setInterval(() => { if (!document.hidden) void loadWorks() }, 10_000)
    return () => {
      active = false
      window.removeEventListener('focus', loadWorks)
      window.clearInterval(interval)
    }
  }, [source, revision])

  const company = data?.companies.find(({ id }) => id === companyId) ?? data?.companies[0]
  const companyWorks = data?.works.filter((work) => work.companyId === company?.id) ?? []

  const invitations = data?.invitations.filter((entry) => entry.companyId === company?.id) ?? []
  const trainingCompany = company && [
    '7a010000-0000-4000-8000-000000000001',
    '7a010000-0000-4000-8000-000000000002',
    '7a010000-0000-4000-8000-000000000003',
  ].includes(company.id)

  return <div className="company-dashboard">
    <header className="company-overview">
      <div className="company-overview-title">
        <span className="case-icon company-mark"><Building2 size={24} aria-hidden="true" /></span>
        <div>
          <h1>Кабинет компании</h1>
          {company && <div className="company-name">
            <p>{company.name}</p>
            {trainingCompany && <span>Тестовая компания</span>}
          </div>}
        </div>
      </div>
      {company && <dl className="company-metrics">
        <div><BookOpen size={18} aria-hidden="true" /><dt>Опубликованные кейсы</dt><dd>{company.cases.length}</dd></div>
        <div><Files size={18} aria-hidden="true" /><dt>Открытые работы</dt><dd>{companyWorks.length}</dd></div>
        <div><Send size={18} aria-hidden="true" /><dt>Приглашения</dt><dd>{invitations.length}</dd></div>
      </dl>}
    </header>
    {error ? <p role="alert">Не удалось загрузить кабинет. <Button variant="outline" onClick={() => setRevision((value) => value + 1)}>Повторить</Button></p>
      : !data ? <PortfolioLoading />
        : !company ? <p>У этого аккаунта нет доступа к кабинету компании.</p>
          : <div className="portfolio-layout company-columns">
            <div className="portfolio-stack">
              {data.companies.length > 1 && <Card className="panel profile-form">
                <CatalogSelect label="Компания" value={company.id}
                  options={data.companies.map(({ id, name }) => ({ value: id, label: name }))}
                  onChange={setCompanyId} />
              </Card>}
              <CaseProposalForm key={company.id} companyId={company.id} source={source} onSubmitted={() => setRevision((value) => value + 1)} />
              <Card className="panel">
                <div className="company-panel-heading">
                  <span className="case-icon"><Send size={18} aria-hidden="true" /></span><h2>Приглашения</h2>
                </div>
                {invitations.length === 0 ? <p className="muted">Приглашений пока нет.</p>
                  : <ul className="portfolio-stack">{invitations.map((invitation) => <li key={invitation.id} className="material">
                    <strong>{invitationTitle[invitation.kind]}</strong>
                    <p>{invitation.caseTitle} · {companyInvitationStatus[invitation.status]}</p>
                  </li>)}</ul>}
              </Card>
              <Card className="panel">
                <div className="company-panel-heading">
                  <span className="case-icon"><ClipboardList size={18} aria-hidden="true" /></span><h2>Предложения</h2>
                </div>
                {company.proposals.length === 0 ? <p className="muted">Предложений пока нет.</p>
                  : <ul className="portfolio-stack">{company.proposals.map((proposal) => <li key={proposal.id}>
                    <strong>{proposal.title}</strong><br /><span className="muted">{proposal.status === 'published' ? 'Опубликован' : 'На проверке'}</span>
                  </li>)}</ul>}
              </Card>
            </div>
            <section className="portfolio-stack" aria-labelledby="company-published-cases">
              <div className="section-heading company-cases-heading">
                <h2 id="company-published-cases">Опубликованные кейсы</h2>
                <Tooltip><TooltipTrigger asChild><Button variant="outline" onClick={() => setRevision((value) => value + 1)}><RefreshCw aria-hidden="true" /> Обновить</Button></TooltipTrigger>
                  <TooltipContent>Проверить доступ и ответы на приглашения</TooltipContent>
                </Tooltip>
              </div>
              {company.cases.length === 0 && <Card className="panel"><p>У компании пока нет опубликованных кейсов.</p></Card>}
              {company.cases.map((item) => {
                const works = companyWorks.filter((work) => work.caseId === item.id)
                return <Card className="panel company-case" key={item.id}>
                  <div className="company-case-heading">
                    <span className="case-icon"><BookOpen size={20} aria-hidden="true" /></span>
                    <div><p className="company-case-role">{item.role}</p><h3>{item.title}</h3></div>
                  </div>
                  <div className="company-case-meta"><Files size={16} aria-hidden="true" /><span>Открытые работы</span><strong>{works.length}</strong></div>
                  {works.length === 0 ? <p className="muted">Студенты пока не поделились работами по этому кейсу.</p>
                    : works.map((work) => <CompanyWorkCard key={work.portfolioItemId} work={work} source={source} onInvite={() => setRevision((value) => value + 1)} />)}
                </Card>
              })}
            </section>
          </div>}
  </div>
}
