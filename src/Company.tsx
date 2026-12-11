import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, BookOpen, FileText, Star } from 'lucide-react'
import type { FormEvent, ReactNode } from 'react'
import { Button } from './components/ui/button'
import { Card } from './components/ui/card'
import { Textarea } from './components/ui/textarea'
import { AnswerView } from './components/cases/AnswerView'
import { CaseProposalForm, companyInvitationStatus, invitationTitle, PortfolioLoading } from './Portfolio'
import { ImageField, ProfileImage, ResumeCard } from './Resume'
import { SubmissionReview, workDate } from './SubmissionReview'
import type { ActivityScore } from './company-filters'
import { byScore, matchesCompanyWork, uniqueOptions } from './company-filters'
import type { Case, Candidate, CompanyCase, CompanyCaseSettings, CompanyCaseWork, CompanyInvitation, CompanyProfile, CompanyWorkspace, Invitation } from './contracts'
import type { JobLabSource } from './supabase'
import { candidateLink, catalogLink, companyCaseLink, companyLink } from './urls'

export function useWorkspaceLoad<T>(load: () => Promise<T>, refresh = false) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    let sequence = 0
    function run() {
      const request = ++sequence
      void load().then((next) => {
        if (!active || request !== sequence) return
        setData(next)
        setError(false)
      }).catch(() => {
        if (!active || request !== sequence) return
        setData(undefined)
        setError(true)
      })
    }
    run()
    const update = () => { if (!document.hidden) run() }
    if (refresh) window.addEventListener('focus', update)
    const timer = refresh ? window.setInterval(update, 10_000) : undefined
    return () => {
      active = false
      window.removeEventListener('focus', update)
      window.clearInterval(timer)
    }
  }, [load, refresh, revision])

  return { data, error, reload: () => setRevision((value) => value + 1) }
}

function LoadError({ retry }: { retry: () => void }) {
  return <div className="panel" role="alert"><p>Не удалось загрузить данные. Проверьте доступ и попробуйте снова.</p>
    <Button variant="outline" onClick={retry}>Повторить</Button></div>
}

function CaseStatus({ item }: { item: CompanyCase }) {
  return <span className="status-badge" data-closed={!item.acceptingSubmissions || item.publicationPaused}>
    {!item.published ? 'Черновик' : item.publicationPaused
      ? 'Публикация приостановлена' : item.acceptingSubmissions ? 'Открыт для решений' : 'Приём закрыт'}
  </span>
}

function CaseMetrics({ item }: { item: CompanyCase }) {
  return <dl className="case-metrics">
    <div><dt>Просмотры</dt><dd>{item.views}</dd></div>
    <div><dt>Попытки</dt><dd>{item.attempts}</dd></div>
    <div><dt>Отправленные решения</dt><dd>{item.submissions}</dd></div>
    <div><dt>Открытые работы</dt><dd>{item.openWorks}</dd></div>
  </dl>
}

function CaseCard({ item, source, companyId, reload }: {
  item: CompanyCase; source: JobLabSource; companyId: string; reload: () => void
}) {
  const [state, setState] = useState<'idle' | 'saving' | 'error'>('idle')
  async function toggle() {
    setState('saving')
    try {
      await source.saveCompanyCase(companyId, item.id, { acceptingSubmissions: !item.acceptingSubmissions })
      reload()
      setState('idle')
    } catch { setState('error') }
  }

  return <Card className="panel portfolio-stack">
    <header className="company-case-heading">
      <div><p className="muted">{item.role}</p><h3>{item.title}</h3></div><CaseStatus item={item} />
    </header>
    <CaseMetrics item={item} />
    <div className="answer-actions">
      <Button asChild><a href={companyCaseLink(companyId, item.id)}>Посмотреть решения</a></Button>
      <Button asChild variant="outline"><a href={companyCaseLink(companyId, item.id, 'управление')}>Управление кейсом</a></Button>
      {item.published &&
        <Button variant="ghost" disabled={state === 'saving'} onClick={() => { void toggle() }}>
          {item.acceptingSubmissions ? 'Приостановить приём решений' : 'Возобновить приём решений'}
        </Button>}
    </div>
    {state === 'error' && <p role="alert">Не удалось изменить приём решений. Попробуйте ещё раз.</p>}
  </Card>
}

function CompanyProfileForm({ company, source, reload }: {
  company: CompanyWorkspace; source: JobLabSource; reload: () => void
}) {
  const { name, logo, industry, description, city, website, contactName, contactEmail, contactPhone } = company
  const [fields, setFields] = useState<CompanyProfile>({ name, logo, industry, description, city, website, contactName, contactEmail, contactPhone })
  const [result, setResult] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [imageBusy, setImageBusy] = useState(false)
  const busy = result === 'saving'

  function update(next: Partial<CompanyProfile>) {
    setFields((current) => ({ ...current, ...next }))
    setResult('idle')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || imageBusy) return
    setResult('saving')
    try {
      await source.saveCompanyProfile(company.id, fields)
      reload()
      setResult('saved')
    } catch { setResult('error') }
  }

  function field(name: Exclude<keyof CompanyProfile, 'logo' | 'description'>, label: string, maxLength: number, type = 'text') {
    return <label>{label}<input type={type} value={fields[name]} maxLength={maxLength} required={name === 'name'}
      pattern={type === 'url' ? 'https?://.*' : undefined}
      onChange={(event) => update({ [name]: event.target.value })} /></label>
  }

  return <Card className="panel">
    <h2>Профиль компании</h2>
    <form className="profile-form" onSubmit={save} aria-busy={busy}>
      <fieldset className="profile-stack" disabled={busy}>
        <legend>Основное</legend>
        <ImageField label="Логотип компании" name={fields.name} image={fields.logo} onBusy={setImageBusy} onChange={(logo) => update({ logo })} />
        {field('name', 'Название', 160)}
        {field('industry', 'Отрасль', 120)}
        {field('city', 'Город', 100)}
        {field('website', 'Сайт', 2048, 'url')}
        <label>Описание компании<Textarea rows={4} maxLength={2000} value={fields.description}
          onChange={(event) => update({ description: event.target.value })} /></label>
      </fieldset>
      <fieldset className="profile-stack" disabled={busy}>
        <legend>Контактное лицо</legend>
        <p className="muted">Эти контакты доступны только участникам вашей компании.</p>
        {field('contactName', 'Имя', 100)}
        {field('contactEmail', 'Email', 254, 'email')}
        {field('contactPhone', 'Телефон', 50, 'tel')}
      </fieldset>
      <div className="answer-actions"><Button type="submit" disabled={busy || imageBusy}>{busy ? 'Сохраняем…' : 'Сохранить профиль'}</Button></div>
      {result === 'saved' && <p role="status">Профиль сохранён.</p>}
      {result === 'error' && <p role="alert">Не удалось сохранить профиль. Проверьте поля.</p>}
    </form>
  </Card>
}

type InvitationState = { id: string | null; status: Invitation['status'] | null }

function CancelInvitationButton({ cancel, reload, onResult }: {
  cancel: () => Promise<Invitation['status']>; reload: () => void; onResult: (status: Invitation['status']) => void
}) {
  const [state, setState] = useState<'idle' | 'pending' | 'error'>('idle')
  async function run() {
    setState('pending')
    try {
      onResult(await cancel())
      reload()
      setState('idle')
    } catch { setState('error') }
  }

  return <>
    <Button type="button" variant="outline" disabled={state === 'pending'} onClick={() => { void run() }}>
      {state === 'pending' ? 'Отменяем…' : 'Отменить приглашение'}
    </Button>
    {state === 'error' && <p role="alert">Не удалось отменить приглашение. Попробуйте ещё раз.</p>}
  </>
}

function InviteButtons({ current, invite, cancel, reload, canInvite }: {
  current: InvitationState; invite: (kind: Invitation['kind']) => Promise<string>;
  cancel: (id: string) => Promise<Invitation['status']>; reload: () => void; canInvite: boolean
}) {
  const [state, setState] = useState<'idle' | 'sending' | 'error'>('idle')
  const [change, setChange] = useState<{ before: InvitationState; after: InvitationState }>()
  const effective = change?.before.id === current.id && change?.before.status === current.status ? change.after : current

  async function send(kind: Invitation['kind']) {
    setState('sending')
    try {
      const id = await invite(kind)
      setChange({ before: current, after: { id, status: 'sent' } })
      setState('idle')
      reload()
    } catch { setState('error') }
  }

  const canSend = canInvite && (!effective.status || effective.status === 'cancelled')
  const activeId = effective.status === 'sent' ? effective.id : null
  if (!effective.status && !canSend) return null
  return <div className="invitation-actions">
    {effective.status && <span className="status-badge" data-invitation-state={effective.status} role="status">
      {effective.status === 'cancelled' ? 'Приглашение отменено' : 'Приглашение · ' + companyInvitationStatus[effective.status]}
    </span>}
    <div className="answer-actions">
      {activeId && <CancelInvitationButton cancel={() => cancel(activeId)} reload={reload}
        onResult={(status) => setChange({ before: current, after: { id: activeId, status } })} />}
      {canSend && <>
        <Button disabled={state === 'sending'} onClick={() => { void send('interview') }}>Пригласить на собеседование</Button>
        <Button variant="outline" disabled={state === 'sending'} onClick={() => { void send('internship') }}>Пригласить на стажировку</Button>
      </>}
    </div>
    {state === 'sending' && <p role="status">Отправляем приглашение…</p>}
    {state === 'error' && <p role="alert">Не удалось отправить приглашение. Проверьте доступ и готовность студента.</p>}
  </div>
}

function WorkList({ source, companyId, item }: { source: JobLabSource; companyId: string; item: CompanyCase }) {
  const [score, setScore] = useState<ActivityScore>('all')
  const [level, setLevel] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const load = useCallback(() => source.listCompanyCaseWorks(companyId, item.id), [source, companyId, item.id])
  const { data, error, reload } = useWorkspaceLoad(load, true)
  const visible = data?.filter((work) => matchesCompanyWork(work, { score, level, dateFrom, dateTo })).sort(byScore)

  return <section className="portfolio-stack">
    <div className="section-heading"><h2>Решения по кейсу</h2>
      <Button variant="outline" onClick={reload}>Обновить</Button></div>
    <div className="data-filters">
      <label>Балл<select value={score} onChange={(event) => setScore(event.target.value as ActivityScore)}>
        <option value="all">Любой балл</option><option value="high">От 75%</option>
        <option value="medium">50–74%</option><option value="low">Ниже 50%</option><option value="none">Без доступного балла</option>
      </select></label>
      <label>Уровень студента<select value={level} onChange={(event) => setLevel(event.target.value)}>
        <option value="">Все уровни</option>{[1, 2, 3].map((value) => <option key={value} value={value}>{value}</option>)}
      </select></label>
      <label>Отправлено с<input type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => setDateFrom(event.target.value)} /></label>
      <label>Отправлено по<input type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => setDateTo(event.target.value)} /></label>
    </div>
    {error ? <LoadError retry={reload} /> : !visible ? <PortfolioLoading /> : visible.length === 0 ?
      <Card className="panel"><p>{data?.length ? 'По этим фильтрам работ нет.' : 'Студенты пока не поделились работами по этому кейсу.'}</p>
        {!!data?.length && <Button variant="outline" onClick={() => { setScore('all'); setLevel(''); setDateFrom(''); setDateTo('') }}>Сбросить фильтры</Button>}
      </Card> : visible.map((work) => <WorkCard key={work.submissionId} work={work} source={source} reload={reload} />)}
  </section>
}

function WorkCard({ work, source, reload }: { work: CompanyCaseWork; source: JobLabSource; reload: () => void }) {
  return <Card className="panel portfolio-stack">
    <header className="company-case-heading">
      <div><h3>{work.author.displayName || 'Студент ' + work.author.id.slice(0, 6).toUpperCase()}</h3>
        <p className="muted">{[work.author.direction, 'Уровень ' + work.author.level].filter(Boolean).join(' · ')}</p></div>
      <time dateTime={work.submittedAt}>{workDate.format(new Date(work.submittedAt))}</time>
    </header>
    <p>{work.score ? <strong>{work.score.earned} из {work.score.possible} баллов</strong>
      : work.hasReview ? 'Студент открыл ответ. Для разбора требуется отдельное согласие.' : 'Без ИИ-разбора'}</p>
    <div className="answer-actions"><Button asChild variant="outline">
      <a href={companyCaseLink(work.companyId, work.caseId, 'разбор/' + work.submissionId)}>
        {work.reviewShared ? 'Открыть разбор' : 'Открыть решение'}
      </a>
    </Button></div>
    <InviteButtons current={{ id: work.invitationId, status: work.invitationStatus }} canInvite={work.author.openToInternship}
      invite={(kind) => source.sendWorkInvitation(work, kind)}
      cancel={(id) => source.cancelInvitation(work.companyId, id)} reload={reload} />
  </Card>
}

function CompanyReview({ source, companyId, caseId, submissionId }: {
  source: JobLabSource; companyId: string; caseId: string; submissionId: string
}) {
  const load = useCallback(async () => {
    const work = await source.getCompanyWork(companyId, caseId, submissionId)
    const previous = work?.submission.previousSubmissionId
      ? await source.getCompanyWork(companyId, caseId, work.submission.previousSubmissionId) : null
    return { work, previous: previous?.submission }
  }, [source, companyId, caseId, submissionId])
  const { data, error, reload } = useWorkspaceLoad(load, true)
  return <>
    <a className="back-link" href={companyCaseLink(companyId, caseId)}>К решениям по кейсу</a>
    <div className="intro"><h1>{data?.work?.submission.status === 'ready' ? 'Разбор работы' : 'Решение по кейсу'}</h1>
      {data?.work && <p>{data.work.title}</p>}</div>
    {error ? <LoadError retry={reload} /> : !data ? <PortfolioLoading /> : !data.work
      ? <Card className="panel"><p>Работа недоступна. Проверьте, открыт ли доступ для вашей компании.</p></Card>
      : <Card className="panel portfolio-review">
        {data.work.submission.status === 'ready'
          ? <SubmissionReview submission={data.work.submission} previous={data.previous} />
          : <AnswerView snapshot={data.work.submission} />}
      </Card>}
  </>
}

function CaseSettings({ item, source, companyId, reload }: {
  item: Case; source: JobLabSource; companyId: string; reload: () => void
}) {
  const [fields, setFields] = useState({
    title: item.title, role: item.role, brief: item.brief,
    durationMinutes: item.durationMinutes, expectedResult: item.expectedResult ?? '',
    instructions: item.answerFormat.instructions, materials: item.materials,
    acceptingSubmissions: item.acceptingSubmissions ?? true, publicationPaused: item.publicationPaused ?? false,
  })
  const [result, setResult] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const busy = result === 'saving'

  function change(next: CompanyCaseSettings) {
    setFields((current) => ({ ...current, ...next }))
    setResult('idle')
  }

  function changeMaterial(id: string, next: Partial<Case['materials'][number]>) {
    change({ materials: fields.materials.map((material) => material.id === id ? { ...material, ...next } : material) })
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setResult('saving')
    try {
      await source.saveCompanyCase(companyId, item.id, fields)
      reload()
      setResult('saved')
    } catch { setResult('error') }
  }

  return <Card className="panel">
    <h2>Управление кейсом</h2>
    <form className="profile-form" onSubmit={save} aria-busy={busy}>
      <fieldset className="profile-stack" disabled={busy}>
        <legend>Задание</legend>
        <label>Название<input value={fields.title} required maxLength={160} onChange={(event) => change({ title: event.target.value })} /></label>
        <label>Роль<input value={fields.role} required maxLength={100} onChange={(event) => change({ role: event.target.value })} /></label>
        <label>Продолжительность, мин<input type="number" min={1} max={600} required value={fields.durationMinutes || ''}
          onChange={(event) => change({ durationMinutes: Number(event.target.value) })} /></label>
        <label>Контекст и описание задачи<Textarea rows={5} required maxLength={6000} value={fields.brief}
          onChange={(event) => change({ brief: event.target.value })} /></label>
        <label>Ожидаемый результат<Textarea rows={2} maxLength={1500} value={fields.expectedResult}
          onChange={(event) => change({ expectedResult: event.target.value })} /></label>
        <label>Инструкция к ответу<Textarea rows={3} required maxLength={6000} value={fields.instructions}
          onChange={(event) => change({ instructions: event.target.value })} /></label>
      </fieldset>
      <fieldset className="profile-stack" disabled={busy}>
        <legend>Материалы</legend>
        {fields.materials.map(({ id, title, content }) => <div key={id} className="material profile-stack">
          <label>Название материала<input required value={title} onChange={(event) => changeMaterial(id, { title: event.target.value })} /></label>
          <label>Содержимое<Textarea rows={4} required value={content} onChange={(event) => changeMaterial(id, { content: event.target.value })} /></label>
          <Button type="button" variant="outline" onClick={() => change({ materials: fields.materials.filter((material) => material.id !== id) })}>Удалить материал</Button>
        </div>)}
        <Button type="button" variant="outline" onClick={() => change({ materials: [...fields.materials, { id: crypto.randomUUID(), title: '', content: '' }] })}>Добавить материал</Button>
      </fieldset>
      <fieldset className="profile-stack" disabled={busy}>
        <legend>Публикация и приём</legend>
        <label className="internship-switch"><input type="checkbox" role="switch" checked={!fields.publicationPaused}
          onChange={(event) => change({ publicationPaused: !event.target.checked })} />Показывать опубликованный кейс в каталоге</label>
        <label className="internship-switch"><input type="checkbox" role="switch" checked={fields.acceptingSubmissions}
          onChange={(event) => change({ acceptingSubmissions: event.target.checked })} />Принимать решения</label>
        {!item.publishedAt && <p className="muted">Кейс появится в каталоге после публикации администратором.</p>}
      </fieldset>
      <div className="answer-actions"><Button type="submit" disabled={busy}>Сохранить изменения</Button></div>
      {result === 'saved' && <p role="status">Кейс обновлён.</p>}
      {result === 'error' && <p role="alert">Не удалось сохранить кейс. Проверьте поля.</p>}
    </form>
  </Card>
}

type Preview = (jobCase: Case) => ReactNode

function OwnedCase({ company, item, action, detail, source, renderPreview, reload }: {
  company: CompanyWorkspace; item: CompanyCase; action?: string; detail?: string;
  source: JobLabSource; renderPreview: Preview; reload: () => void
}) {
  const load = useCallback(() => source.getCompanyCase(company.id, item.id), [source, company.id, item.id])
  const settings = useWorkspaceLoad(load)
  const list = companyLink('кейсы', company.id)
  if (action === 'разбор' && detail) return <CompanyReview source={source} companyId={company.id} caseId={item.id} submissionId={detail} />
  if (action === 'предпросмотр') return <>
    <a className="back-link" href={companyCaseLink(company.id, item.id)}>К кейсу</a>
    {settings.error ? <LoadError retry={settings.reload} /> : settings.data === undefined ? <PortfolioLoading />
      : settings.data ? renderPreview(settings.data) : <p>Кейс недоступен.</p>}
  </>
  return <div className="portfolio-stack">
    <a className="back-link" href={list}>К моим кейсам</a>
    <div className="intro"><h1>{item.title}</h1><p>{item.role}</p></div>
    <div className="answer-actions">
      <CaseStatus item={item} />
      <Button asChild variant="outline"><a href={companyCaseLink(company.id, item.id, 'предпросмотр')}>Предпросмотр как студент</a></Button>
      {action !== 'управление'
        ? <Button asChild variant="outline"><a href={companyCaseLink(company.id, item.id, 'управление')}>Управление кейсом</a></Button>
        : <Button asChild variant="outline"><a href={companyCaseLink(company.id, item.id)}>Посмотреть решения</a></Button>}
    </div>
    <Card className="panel"><CaseMetrics item={item} /></Card>
    {action === 'управление' ? settings.error ? <LoadError retry={settings.reload} />
      : settings.data === undefined ? <PortfolioLoading />
        : settings.data ? <CaseSettings item={settings.data} companyId={company.id} source={source} reload={reload} /> : <p>Кейс недоступен.</p>
      : <WorkList source={source} companyId={company.id} item={item} />}
  </div>
}

function ProposalPreview({ companyId, proposalId, source, renderPreview }: {
  companyId: string; proposalId: string; source: JobLabSource; renderPreview: Preview
}) {
  const load = useCallback(() => source.getCompanyCase(companyId, proposalId, true), [source, companyId, proposalId])
  const { data, error, reload } = useWorkspaceLoad(load)
  return <>
    <a className="back-link" href={companyLink('обзор', companyId)}>К предложениям</a>
    {error ? <LoadError retry={reload} /> : data === undefined ? <PortfolioLoading /> : data
      ? renderPreview(data) : <p>Предложение недоступно.</p>}
  </>
}

function FavoriteButton({ candidate, companyId, source, reload }: {
  candidate: Candidate; companyId: string; source: JobLabSource; reload: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [favoriteError, setFavoriteError] = useState(false)
  const favorite = candidate.favorite
  async function toggle() {
    setSaving(true)
    setFavoriteError(false)
    try {
      await source.setCandidateFavorite(companyId, candidate.id, !favorite)
      reload()
    } catch { setFavoriteError(true) }
    finally { setSaving(false) }
  }
  return <>
    <Button variant="outline" disabled={saving} aria-pressed={favorite} onClick={() => { void toggle() }}>
      <Star fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />{favorite ? 'Убрать из избранного' : 'В избранное'}
    </Button>
    {favoriteError && <p role="alert">Не удалось изменить избранное.</p>}
  </>
}

function CandidateInvitation({ candidate, companyId, source, reload }: {
  candidate: Candidate; companyId: string; source: JobLabSource; reload: () => void
}) {
  return <InviteButtons current={{ id: candidate.invitationId, status: candidate.invitationStatus }} canInvite reload={reload}
    invite={(kind) => source.sendCandidateInvitation(companyId, candidate.id, kind)}
    cancel={(id) => source.cancelInvitation(companyId, id)} />
}

function CandidateRow({ candidate, companyId, source, reload }: {
  candidate: Candidate; companyId: string; source: JobLabSource; reload: () => void
}) {
  const name = candidate.displayName || 'Студент JobLab'
  const href = candidateLink(companyId, candidate.id)
  return <Card className="panel candidate-card">
    <div className="identity candidate-identity">
      <ProfileImage name={name} image={candidate.avatar} />
      <div><h2><a href={href}>{name}</a></h2>
        <p className="muted">{[candidate.direction, candidate.city, 'Уровень ' + candidate.level].filter(Boolean).join(' · ')}</p></div>
    </div>
    {candidate.about && <p className="candidate-about">{candidate.about}</p>}
    <div className="answer-actions">
      <Button asChild><a href={href}>Открыть профиль <ArrowRight aria-hidden="true" /></a></Button>
      <FavoriteButton candidate={candidate} companyId={companyId} source={source} reload={reload} />
    </div>
    <CandidateInvitation candidate={candidate} companyId={companyId} source={source} reload={reload} />
  </Card>
}

function CandidateProfile({ companyId, studentId, source }: {
  companyId: string; studentId: string; source: JobLabSource
}) {
  const load = useCallback(() => source.getCandidate(companyId, studentId), [source, companyId, studentId])
  const { data, error, reload } = useWorkspaceLoad(load, true)
  return <div className="portfolio-stack">
    <a className="back-link" href={companyLink('кандидаты', companyId)}>К пулу кандидатов</a>
    {error ? <LoadError retry={reload} /> : data === undefined ? <PortfolioLoading /> : !data
      ? <Card className="panel"><h1>Профиль недоступен</h1><p>Кандидат мог закрыть резюме для компаний.</p></Card>
      : <>
        <Card className="panel portfolio-stack">
          <ResumeCard resume={data.candidate} heading="h1" />
          <div className="answer-actions">
            <FavoriteButton candidate={data.candidate} companyId={companyId} source={source} reload={reload} />
          </div>
          <CandidateInvitation candidate={data.candidate} companyId={companyId} source={source} reload={reload} />
        </Card>
        <div className="candidate-detail-grid">
          <section className="portfolio-stack" aria-labelledby="candidate-works">
            <h2 id="candidate-works">Решения для вашей компании</h2>
            {!data.sharedWorks.length ? <Card className="panel"><p>Кандидат пока не поделился работами с вашей компанией.</p></Card>
              : <ul className="portfolio-stack">{data.sharedWorks.map((work) => <li key={work.submissionId}>
                <Card className="panel candidate-work">
                  <div><h3>{work.title}</h3><time className="muted" dateTime={work.submittedAt}>{workDate.format(new Date(work.submittedAt))}</time></div>
                  {work.score && <p><strong>{work.score.earned} из {work.score.possible} баллов</strong></p>}
                  <Button asChild variant="outline"><a href={companyCaseLink(work.companyId, work.caseId, 'разбор/' + work.submissionId)}>
                    <FileText aria-hidden="true" />{work.reviewShared ? 'Открыть разбор' : 'Открыть решение'}
                  </a></Button>
                </Card>
              </li>)}</ul>}
          </section>
          <section className="portfolio-stack" aria-labelledby="candidate-activity">
            <h2 id="candidate-activity">Выполненные кейсы на JobLab</h2>
            {!data.activity.length ? <Card className="panel"><p>В каталоге пока нет кейсов с отправками кандидата.</p></Card>
              : <Card className="panel"><ul className="candidate-activity">{data.activity.map((item) => <li key={item.id}>
                <BookOpen size={18} aria-hidden="true" />
                <div><h3>{item.title}</h3><p className="muted">{item.role} · {item.sourceKind === 'training' ? 'Учебный кейс' : item.companyName}</p></div>
              </li>)}</ul></Card>}
          </section>
        </div>
      </>}
  </div>
}

function CandidatePool({ company, source }: { company: CompanyWorkspace; source: JobLabSource }) {
  const [direction, setDirection] = useState('')
  const [city, setCity] = useState('')
  const [level, setLevel] = useState('')
  const [favorites, setFavorites] = useState(false)
  const load = useCallback(() => source.listCandidates(company.id), [company.id, source])
  const { data, error, reload } = useWorkspaceLoad(load, true)
  const displayed = data?.filter((candidate) => (!direction || direction === candidate.direction)
    && (!city || city === candidate.city) && (!level || Number(level) === candidate.level) && (!favorites || candidate.favorite))
  return <div className="portfolio-stack">
    <div className="intro"><h1>Пул кандидатов</h1><p>Студенты, открытые к стажировке</p></div>
    <div className="data-filters">
      <label>Направление<select value={direction} onChange={(event) => setDirection(event.target.value)}>
        <option value="">Все направления</option>{uniqueOptions(data?.map((candidate) => candidate.direction) ?? []).map((value) => <option key={value}>{value}</option>)}
      </select></label>
      <label>Город<select value={city} onChange={(event) => setCity(event.target.value)}>
        <option value="">Все города</option>{uniqueOptions(data?.map((candidate) => candidate.city) ?? []).map((value) => <option key={value}>{value}</option>)}
      </select></label>
      <label>Уровень<select value={level} onChange={(event) => setLevel(event.target.value)}>
        <option value="">Все уровни</option>{[1, 2, 3].map((value) => <option key={value} value={value}>{value}</option>)}
      </select></label>
      <label className="internship-switch"><input type="checkbox" checked={favorites} onChange={(event) => setFavorites(event.target.checked)} />Только избранные</label>
    </div>
    {error ? <LoadError retry={reload} /> : !displayed ? <PortfolioLoading /> : !displayed.length
      ? <Card className="panel"><p>{favorites ? 'В избранном нет кандидатов по этим фильтрам.'
        : data?.length ? 'По этим фильтрам кандидатов нет.' : 'Пока никто не открыл резюме для стажировки.'}</p></Card>
      : <div className="candidate-grid">{displayed.map((candidate) => <CandidateRow key={candidate.id}
        candidate={candidate} companyId={company.id} source={source} reload={reload} />)}</div>}
  </div>
}

function CompanyInvitations({ companyId, source }: { companyId: string; source: JobLabSource }) {
  const load = useCallback(() => source.listCompanyInvitations(), [source])
  const { data, error, reload } = useWorkspaceLoad(load, true)
  const invitations = data?.filter((item) => item.companyId === companyId)
  return <div className="portfolio-stack"><div className="intro"><h1>Приглашения</h1></div>
    {error ? <LoadError retry={reload} /> : !invitations ? <PortfolioLoading /> : invitations.length ? invitations.map((invitation) => <CompanyInvitationCard key={invitation.id}
      invitation={invitation} source={source} reload={reload} />)
      : <Card className="panel"><p>Приглашений пока нет. Пригласите студента из списка работ или пула кандидатов.</p></Card>}
  </div>
}

function CompanyInvitationCard({ invitation, source, reload }: {
  invitation: CompanyInvitation; source: JobLabSource; reload: () => void
}) {
  const [result, setResult] = useState<Invitation['status']>()
  const status = invitation.status === 'sent' ? result ?? invitation.status : invitation.status
  return <Card className="panel company-invitation-card">
    <div className="invitation-header">
      <div><h2>{invitationTitle[invitation.kind]}</h2>
        <p className="muted">{invitation.recipientName || 'Студент JobLab'} · {invitation.caseTitle ?? 'Пул кандидатов'}</p></div>
      <span className="status-badge" data-invitation-state={status} role="status">{companyInvitationStatus[status]}</span>
    </div>
    <div className="invitation-header">
      <time className="muted" dateTime={invitation.createdAt}>{workDate.format(new Date(invitation.createdAt))}</time>
      {status === 'sent' && <CancelInvitationButton cancel={() => source.cancelInvitation(invitation.companyId, invitation.id)}
        reload={reload} onResult={setResult} />}
    </div>
  </Card>
}

export function CompanyPortfolio({ source, route, renderPreview }: {
  source: JobLabSource; route: string[]; renderPreview: Preview
}) {
  const [section = 'обзор', companyId, caseId, action, detail] = route
  const load = useCallback(() => source.listCompanyWorkspaces(), [source])
  const { data, error, reload } = useWorkspaceLoad(load, true)
  if (error) return <LoadError retry={reload} />
  if (!data) return <PortfolioLoading />
  const company = companyId ? data.find(({ id }) => id === companyId)
    : data.find(({ cases }) => cases.some((item) => item.openWorks > 0)) ?? data[0]
  if (!company) return <Card className="panel"><p>У этого аккаунта нет доступа к выбранной компании.</p>
    <a href={companyLink()}>В кабинет</a></Card>

  const published = company.cases.filter((item) => item.published)
  const openWorks = published.reduce((total, item) => total + item.openWorks, 0)
  const currentCase = company.cases.find(({ id }) => id === caseId)
  const companyPicker = data.length > 1 && <label className="company-picker">Компания<select value={company.id} onChange={(event) => {
    window.location.hash = companyLink(section, event.target.value)
  }}>
    {data.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
  </select></label>
  const cases = company.cases.length
    ? company.cases.map((item) => <CaseCard key={item.id} item={item} source={source} companyId={company.id} reload={reload} />)
    : <Card className="panel"><p>У компании пока нет кейсов. Предложить кейс можно в кабинете.</p></Card>

  if (section === 'кандидаты' && caseId) return <CandidateProfile companyId={company.id} studentId={caseId} source={source} />
  if (section === 'предложения' && caseId) return <ProposalPreview companyId={company.id} proposalId={caseId} source={source} renderPreview={renderPreview} />
  if (section === 'кейсы' && caseId) return currentCase
    ? <OwnedCase company={company} item={currentCase} action={action} detail={detail} source={source} renderPreview={renderPreview} reload={reload} />
    : <p>Кейс недоступен для этой компании.</p>
  return <div className="company-dashboard portfolio-stack">
    {companyPicker}
    {section === 'приглашения' ? <CompanyInvitations companyId={company.id} source={source} />
      : section === 'кандидаты' ? <CandidatePool key={company.id} company={company} source={source} />
        : section === 'кейсы' ? <><div className="intro"><h1>Мои кейсы</h1></div>{cases}</>
          : <>
            <header className="company-overview">
              <div className="identity">
                <ProfileImage name={company.name} image={company.logo} />
                <div><h1>Кабинет компании</h1><p>{company.name}</p></div>
                <span className="status-badge" data-closed={company.verification !== 'verified'}>
                  {company.verification === 'verified' ? 'Проверено' : 'На модерации'}
                </span>
              </div>
              <dl className="case-metrics">
                <div><dt>Опубликованные кейсы</dt><dd>{published.filter((item) => !item.publicationPaused).length}</dd></div>
                <div><dt>Открытые работы</dt><dd>{openWorks}</dd></div>
              </dl>
              <div className="answer-actions">
                <Button asChild><a href={companyLink('кейсы', company.id)}>Мои кейсы</a></Button>
                <Button asChild variant="outline"><a href={catalogLink}>Каталог кейсов</a></Button>
                <Button asChild variant="outline"><a href={companyLink('приглашения', company.id)}>Приглашения</a></Button>
              </div>
            </header>
            <div className="portfolio-layout company-columns">
              <div className="portfolio-stack">
                <CompanyProfileForm key={company.id} company={company} source={source} reload={reload} />
              </div>
              <div className="portfolio-stack">
                <CaseProposalForm key={company.id} companyId={company.id} source={source} onSubmitted={reload} />
                <Card className="panel"><h2>Предложения</h2>
                  {company.proposals.length === 0 ? <p className="muted">Предложений пока нет.</p>
                    : <ul className="portfolio-stack">{company.proposals.map((item) => <li key={item.id}>
                      <strong>{item.title}</strong><p>{item.status === 'published' ? 'Опубликован' : 'На проверке'}</p>
                      <a href={companyLink('предложения', company.id) + '/' + item.id}>Предпросмотр как студент</a>
                    </li>)}</ul>}
                </Card>
                <section className="portfolio-stack"><h2>Кейсы компании</h2>{cases}</section>
              </div>
            </div>
          </>}
  </div>
}
