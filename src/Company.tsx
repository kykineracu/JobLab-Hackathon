import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, BriefcaseBusiness, ClipboardList, Clock3, FileText, FolderOpen, LayoutDashboard, Mail, MapPin, Star, UsersRound } from 'lucide-react'
import type { FormEvent, ReactNode } from 'react'
import { Button } from './components/ui/button'
import { Card } from './components/ui/card'
import { CatalogSelect } from './components/ui/catalog-select'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs'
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
import { useWorkspaceLoad } from './use-workspace-load'
import './company-workspace.css'

function LoadError({ retry }: { retry: () => void }) {
  return <div className="panel" role="alert"><p>Не удалось загрузить данные. Проверьте доступ и попробуйте снова.</p>
    <Button variant="outline" onClick={retry}>Повторить</Button></div>
}

function CompanySelect<Value extends string>({ label, ...props }: {
  label: string; value: Value; options: { value: Value; label: string }[]; onChange: (value: Value) => void
}) {
  return <label className="company-select">{label}<CatalogSelect label={label} {...props} openBelow /></label>
}

function CompanyFormSection({ title, disabled, children }: { title: string; disabled: boolean; children: ReactNode }) {
  return <div className="company-form-section"><fieldset className="profile-stack" disabled={disabled}>
    <legend>{title}</legend>
    {children}
  </fieldset></div>
}

const levelOptions = [{ value: '', label: 'Все уровни' }, ...[1, 2, 3].map((level) => ({
  value: String(level), label: 'Уровень ' + level,
}))]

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
  const [fields, setFields] = useState<CompanyProfile>({
    name, logo, industry, description, city, website, contactName, contactEmail, contactPhone,
    shareContactsWithInvitees: company.shareContactsWithInvitees ?? false,
  })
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

  function field(name: Exclude<keyof CompanyProfile, 'logo' | 'description' | 'shareContactsWithInvitees'>, label: string, maxLength: number, type = 'text') {
    return <label>{label}<input type={type} value={fields[name]} maxLength={maxLength} required={name === 'name'}
      pattern={type === 'url' ? 'https?://.*' : undefined}
      onChange={(event) => update({ [name]: event.target.value })} /></label>
  }

  return <form className="profile-form company-edit-form" onSubmit={save} aria-busy={busy}>
    <h2>Профиль компании</h2>
    <CompanyFormSection title="Основное" disabled={busy}>
      <div className="company-profile-fields">
        <ImageField label="Логотип компании" name={fields.name} image={fields.logo} onBusy={setImageBusy} onChange={(logo) => update({ logo })} />
        <div className="company-field-grid">
          {field('name', 'Название', 160)}
          {field('industry', 'Отрасль', 120)}
          {field('city', 'Город', 100)}
          {field('website', 'Сайт', 2048, 'url')}
        </div>
      </div>
      <label>Описание компании<Textarea rows={4} maxLength={2000} value={fields.description}
        onChange={(event) => update({ description: event.target.value })} /></label>
    </CompanyFormSection>
    <CompanyFormSection title="Контактное лицо" disabled={busy}>
      <p className="muted">Укажите рабочий контакт для согласования стажировок и встреч.</p>
      <div className="company-field-grid company-contact-fields">
        {field('contactName', 'Имя', 100)}
        {field('contactEmail', 'Email', 254, 'email')}
        {field('contactPhone', 'Телефон', 50, 'tel')}
      </div>
      <label className="internship-switch"><input type="checkbox" checked={fields.shareContactsWithInvitees}
        onChange={(event) => update({ shareContactsWithInvitees: event.target.checked })} />
        Показывать эти контакты студентам после принятия приглашения
      </label>
    </CompanyFormSection>
    <div className="company-form-footer">
      {result === 'saved' && <p role="status">Профиль сохранён.</p>}
      {result === 'error' && <p role="alert">Не удалось сохранить профиль. Проверьте поля.</p>}
      <Button type="submit" disabled={busy || imageBusy}>{busy ? 'Сохраняем…' : 'Сохранить профиль'}</Button>
    </div>
  </form>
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

function InviteButtons({ current, invite, cancel, reload, canInvite, compact = false }: {
  current: InvitationState; invite: (kind: Invitation['kind']) => Promise<string>;
  cancel: (id: string) => Promise<Invitation['status']>; reload: () => void; canInvite: boolean; compact?: boolean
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
  const actions = (activeId || canSend) && <div className="answer-actions">
    {activeId && <CancelInvitationButton cancel={() => cancel(activeId)} reload={reload}
      onResult={(status) => setChange({ before: current, after: { id: activeId, status } })} />}
    {canSend && <>
      <Button disabled={state === 'sending'} onClick={() => { void send('interview') }}>Пригласить на собеседование</Button>
      <Button variant="outline" disabled={state === 'sending'} onClick={() => { void send('internship') }}>Пригласить на стажировку</Button>
    </>}
  </div>
  return <div className="invitation-actions">
    {effective.status && <span className="status-badge" data-invitation-state={effective.status} role="status">
      {effective.status === 'cancelled' ? 'Приглашение отменено' : 'Приглашение · ' + companyInvitationStatus[effective.status]}
    </span>}
    {compact && actions ? <details className="company-invite-disclosure">
      <summary>Приглашение</summary>{actions}
    </details> : actions}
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

  return <section className="portfolio-stack" aria-labelledby="company-work-list">
    <Card className="panel company-filter-panel">
      <div className="section-heading"><div><h2 id="company-work-list">Решения по кейсу</h2>
        {visible && <p className="muted">Работ в списке: {visible.length}</p>}</div>
        <Button variant="outline" onClick={reload}>Обновить</Button></div>
      <div className="data-filters">
        <CompanySelect<ActivityScore> label="Балл" value={score} onChange={setScore} options={[
          { value: 'all', label: 'Любой балл' }, { value: 'high', label: 'От 75%' },
          { value: 'medium', label: '50–74%' }, { value: 'low', label: 'Ниже 50%' }, { value: 'none', label: 'Без доступного балла' },
        ]} />
        <CompanySelect label="Уровень студента" value={level} onChange={setLevel} options={levelOptions} />
        <label>Отправлено с<input type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => setDateFrom(event.target.value)} /></label>
        <label>Отправлено по<input type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => setDateTo(event.target.value)} /></label>
      </div>
    </Card>
    {error ? <LoadError retry={reload} /> : !visible ? <PortfolioLoading /> : visible.length === 0 ?
      <Card className="panel"><p>{data?.length ? 'По этим фильтрам работ нет.' : 'Студенты пока не поделились работами по этому кейсу.'}</p>
        {!!data?.length && <Button variant="outline" onClick={() => { setScore('all'); setLevel(''); setDateFrom(''); setDateTo('') }}>Сбросить фильтры</Button>}
      </Card> : visible.map((work) => <WorkCard key={work.submissionId} work={work} source={source} reload={reload} />)}
  </section>
}

function WorkCard({ work, source, reload }: { work: CompanyCaseWork; source: JobLabSource; reload: () => void }) {
  const name = work.author.displayName || 'Студент ' + work.author.id.slice(0, 6).toUpperCase()
  return <Card className="panel company-work-card">
    <header className="company-work-heading">
      <div className="identity"><ProfileImage name={name} /><div><h3>{name}</h3>
        <p className="muted">{[work.author.direction, 'Уровень ' + work.author.level].filter(Boolean).join(' · ')}</p></div></div>
      <time className="muted" dateTime={work.submittedAt}>{workDate.format(new Date(work.submittedAt))}</time>
    </header>
    {work.score ? <p className="status-badge">{work.score.earned} из {work.score.possible} баллов</p>
      : <p className="muted">{work.hasReview ? 'Студент открыл ответ. Для разбора требуется отдельное согласие.' : 'Без ИИ-разбора'}</p>}
    <div className="answer-actions"><Button asChild variant="outline">
      <a href={companyCaseLink(work.companyId, work.caseId, 'разбор/' + work.submissionId)}>
        {work.reviewShared ? 'Открыть разбор' : 'Открыть решение'}
      </a>
    </Button></div>
    <InviteButtons current={{ id: work.invitationId, status: work.invitationStatus }} canInvite={work.author.openToInternship}
      invite={(kind) => source.sendWorkInvitation(work, kind)}
      cancel={(id) => source.cancelInvitation(work.companyId, id)} reload={reload} compact />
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
  const submission = data?.work?.submission
  const answer = submission && <section className="work-detail-panel work-detail-solution" aria-labelledby="company-answer-heading">
    <h2 id="company-answer-heading">Отправленное решение</h2>
    <AnswerView snapshot={submission} />
  </section>
  return <div className="work-detail">
    <a className="back-link work-detail-back" href={companyCaseLink(companyId, caseId)}>
      <ArrowLeft size={18} aria-hidden="true" /> К решениям по кейсу
    </a>
    <header className="work-detail-header">
      <h1>{submission?.status === 'ready' ? 'Разбор работы' : 'Решение по кейсу'}</h1>
      {data?.work && <p className="work-detail-title">{data.work.title}</p>}
      {submission && <ul className="work-detail-meta">
        <li><Clock3 size={17} aria-hidden="true" /> <time dateTime={submission.submittedAt}>{workDate.format(new Date(submission.submittedAt))}</time></li>
      </ul>}
    </header>
    {error ? <LoadError retry={reload} /> : !data ? <PortfolioLoading /> : !data.work
      ? <p className="work-detail-panel">Работа недоступна. Проверьте, открыт ли доступ для вашей компании.</p>
      : submission?.status === 'ready' ? <Tabs defaultValue="review" className="company-tabs">
        <TabsList aria-label="Разделы работы" className="company-tab-list">
          <TabsTrigger value="review"><ClipboardList aria-hidden="true" />Разбор</TabsTrigger>
          <TabsTrigger value="solution"><FileText aria-hidden="true" />Решение</TabsTrigger>
        </TabsList>
        <TabsContent value="review" className="work-detail company-review-pane">
          <SubmissionReview submission={submission} previous={data.previous} portfolio />
        </TabsContent>
        <TabsContent value="solution" className="company-review-pane">{answer}</TabsContent>
      </Tabs> : answer}
  </div>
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

  return <form className="profile-form company-edit-form" onSubmit={save} aria-busy={busy}>
    <h2>Управление кейсом</h2>
    <CompanyFormSection title="Задание" disabled={busy}>
      <div className="company-field-grid company-case-fields">
        <label>Название<input value={fields.title} required maxLength={160} onChange={(event) => change({ title: event.target.value })} /></label>
        <label>Роль<input value={fields.role} required maxLength={100} onChange={(event) => change({ role: event.target.value })} /></label>
        <label>Продолжительность, мин<input type="number" min={1} max={600} required value={fields.durationMinutes || ''}
          onChange={(event) => change({ durationMinutes: Number(event.target.value) })} /></label>
      </div>
      <label>Контекст и описание задачи<Textarea rows={5} required maxLength={6000} value={fields.brief}
        onChange={(event) => change({ brief: event.target.value })} /></label>
    </CompanyFormSection>
    <CompanyFormSection title="Требования к решению" disabled={busy}>
      <div className="company-field-grid">
        <label>Ожидаемый результат<Textarea rows={3} maxLength={1500} value={fields.expectedResult}
          onChange={(event) => change({ expectedResult: event.target.value })} /></label>
        <label>Инструкция к ответу<Textarea rows={3} required maxLength={6000} value={fields.instructions}
          onChange={(event) => change({ instructions: event.target.value })} /></label>
      </div>
    </CompanyFormSection>
    <CompanyFormSection title="Материалы" disabled={busy}>
      {fields.materials.map(({ id, title, content }) => <div key={id} className="material profile-stack">
        <label>Название материала<input required value={title} onChange={(event) => changeMaterial(id, { title: event.target.value })} /></label>
        <label>Содержимое<Textarea rows={4} required value={content} onChange={(event) => changeMaterial(id, { content: event.target.value })} /></label>
        <Button type="button" variant="outline" onClick={() => change({ materials: fields.materials.filter((material) => material.id !== id) })}>Удалить материал</Button>
      </div>)}
      <Button type="button" variant="outline" onClick={() => change({ materials: [...fields.materials, { id: crypto.randomUUID(), title: '', content: '' }] })}>Добавить материал</Button>
    </CompanyFormSection>
    <CompanyFormSection title="Публикация и приём" disabled={busy}>
      <div className="company-field-grid">
        <label className="internship-switch"><input type="checkbox" role="switch" checked={!fields.publicationPaused}
          onChange={(event) => change({ publicationPaused: !event.target.checked })} />Показывать опубликованный кейс в каталоге</label>
        <label className="internship-switch"><input type="checkbox" role="switch" checked={fields.acceptingSubmissions}
          onChange={(event) => change({ acceptingSubmissions: event.target.checked })} />Принимать решения</label>
      </div>
      {!item.publishedAt && <p className="muted">Кейс появится в каталоге после публикации администратором.</p>}
    </CompanyFormSection>
    <div className="company-form-footer">
      {result === 'saved' && <p role="status">Кейс обновлён.</p>}
      {result === 'error' && <p role="alert">Не удалось сохранить кейс. Проверьте поля.</p>}
      <Button type="submit" disabled={busy}>Сохранить изменения</Button>
    </div>
  </form>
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
  const managing = action === 'управление'
  return <div className="company-workspace company-owned-case">
    <a className="back-link" href={list}><ArrowLeft size={18} aria-hidden="true" /> К моим кейсам</a>
    <header className="work-detail-header">
      <div className="company-case-heading"><p className="muted">{item.role}</p><CaseStatus item={item} /></div>
      <h1>{item.title}</h1>
      <Button asChild variant="outline"><a href={companyCaseLink(company.id, item.id, 'предпросмотр')}>Предпросмотр как студент</a></Button>
    </header>
    <nav className="work-detail-nav company-case-nav" aria-label="Разделы кейса">
      <a href={companyCaseLink(company.id, item.id)} aria-current={managing ? undefined : 'page'}>
        <FileText size={17} aria-hidden="true" /> Посмотреть решения
      </a>
      <a href={companyCaseLink(company.id, item.id, 'управление')} aria-current={managing ? 'page' : undefined}>
        <ClipboardList size={17} aria-hidden="true" /> Управление кейсом
      </a>
    </nav>
    {managing ? <details className="company-case-statistics"><summary>Статистика кейса</summary><CaseMetrics item={item} /></details>
      : <Card className="panel"><CaseMetrics item={item} /></Card>}
    {managing ? settings.error ? <LoadError retry={settings.reload} />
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
    <a className="back-link" href={companyLink('обзор', companyId) + '/предложения'}>К предложениям</a>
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

function CandidateInvitation({ candidate, companyId, source, reload, compact }: {
  candidate: Candidate; companyId: string; source: JobLabSource; reload: () => void; compact?: boolean
}) {
  return <InviteButtons current={{ id: candidate.invitationId, status: candidate.invitationStatus }} canInvite reload={reload} compact={compact}
    invite={(kind) => source.sendCandidateInvitation(companyId, candidate.id, kind)}
    cancel={(id) => source.cancelInvitation(companyId, id)} />
}

function CandidateRow({ candidate, companyId, source, reload }: {
  candidate: Candidate; companyId: string; source: JobLabSource; reload: () => void
}) {
  const name = candidate.displayName || 'Студент JobLab'
  const href = candidateLink(companyId, candidate.id)
  return <Card className="panel candidate-card">
    <header className="identity candidate-identity">
      <ProfileImage name={name} image={candidate.avatar} />
      <div><h2><a href={href}>{name}</a></h2>{candidate.direction && <p className="muted">{candidate.direction}</p>}</div>
    </header>
    <div className="company-candidate-meta">
      <span className="status-badge">Уровень {candidate.level}</span>
      {candidate.city && <span><MapPin size={15} aria-hidden="true" /> {candidate.city}</span>}
    </div>
    {candidate.about && <p className="candidate-about">{candidate.about}</p>}
    <div className="answer-actions">
      <Button asChild><a href={href}>Открыть профиль <ArrowRight aria-hidden="true" /></a></Button>
      <FavoriteButton candidate={candidate} companyId={companyId} source={source} reload={reload} />
    </div>
    <CandidateInvitation candidate={candidate} companyId={companyId} source={source} reload={reload} compact />
  </Card>
}

function CandidateProfile({ companyId, studentId, source }: {
  companyId: string; studentId: string; source: JobLabSource
}) {
  const load = useCallback(() => source.getCandidate(companyId, studentId), [source, companyId, studentId])
  const { data, error, reload } = useWorkspaceLoad(load, true)
  const candidate = data?.candidate
  const name = candidate?.displayName || 'Студент JobLab'
  return <div className="company-workspace company-candidate-profile">
    <a className="back-link" href={companyLink('кандидаты', companyId)}><ArrowLeft size={18} aria-hidden="true" /> К пулу кандидатов</a>
    {error ? <LoadError retry={reload} /> : data === undefined ? <PortfolioLoading /> : !data
      ? <Card className="panel"><h1>Профиль недоступен</h1><p>Кандидат мог закрыть резюме для компаний.</p></Card>
      : <>
        <header className="work-detail-header company-candidate-heading">
          <div className="identity">
            <ProfileImage name={name} image={data.candidate.avatar} />
            <div><h1>{name}</h1>
              {data.candidate.direction && <p className="muted">{data.candidate.direction}</p>}
              <div className="company-candidate-meta">
                <span className="status-badge">Уровень {data.candidate.level}</span>
                {data.candidate.city && <span><MapPin size={15} aria-hidden="true" /> {data.candidate.city}</span>}
              </div>
            </div>
          </div>
          <div className="company-candidate-actions">
            <FavoriteButton candidate={data.candidate} companyId={companyId} source={source} reload={reload} />
            <CandidateInvitation candidate={data.candidate} companyId={companyId} source={source} reload={reload} compact />
          </div>
        </header>
        <Tabs defaultValue="resume" className="company-tabs">
          <TabsList className="company-tab-list" aria-label="Разделы профиля кандидата">
            <TabsTrigger value="resume"><ClipboardList aria-hidden="true" />Резюме</TabsTrigger>
            <TabsTrigger value="works"><FileText aria-hidden="true" />Решения</TabsTrigger>
            <TabsTrigger value="activity"><BookOpen aria-hidden="true" />Активность</TabsTrigger>
          </TabsList>
          <TabsContent value="resume">
            <section className="portfolio-stack company-candidate-resume">
              <h2>Резюме</h2>
              <ResumeCard resume={data.candidate} showIdentity={false} />
            </section>
          </TabsContent>
          <TabsContent value="works">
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
          </TabsContent>
          <TabsContent value="activity">
            <section className="portfolio-stack" aria-labelledby="candidate-activity">
              <h2 id="candidate-activity">Выполненные кейсы на JobLab</h2>
              {!data.activity.length ? <Card className="panel"><p>В каталоге пока нет кейсов с отправками кандидата.</p></Card>
                : <Card className="panel"><ul className="candidate-activity">{data.activity.map((item) => <li key={item.id}>
                  <BookOpen size={18} aria-hidden="true" />
                  <div><h3>{item.title}</h3><p className="muted">{item.role} · {item.sourceKind === 'training' ? 'Учебный кейс' : item.companyName}</p></div>
                </li>)}</ul></Card>}
            </section>
          </TabsContent>
        </Tabs>
      </>}
  </div>
}

function CandidatePool({ company, source }: { company: CompanyWorkspace; source: JobLabSource }) {
  const [direction, setDirection] = useState('')
  const [city, setCity] = useState('')
  const [level, setLevel] = useState('')
  const [favorites, setFavorites] = useState(false)
  const load = useCallback(() => source.listCandidates(company.id), [company.id, source])
  const initial = useCallback(() => source.peekCandidates(company.id), [company.id, source])
  const { data, error, reload } = useWorkspaceLoad(load, true, initial)
  const displayed = data?.filter((candidate) => (!direction || direction === candidate.direction)
    && (!city || city === candidate.city) && (!level || Number(level) === candidate.level) && (!favorites || candidate.favorite))
  return <div className="portfolio-stack">
    <div className="intro"><h1>Пул кандидатов</h1><p>Студенты, открытые к стажировке</p></div>
    <Card className="panel company-filter-panel">
      <div className="data-filters">
        <CompanySelect label="Направление" value={direction} onChange={setDirection} options={[
          { value: '', label: 'Все направления' }, ...uniqueOptions(data?.map((candidate) => candidate.direction) ?? []).map((value) => ({ value, label: value })),
        ]} />
        <CompanySelect label="Город" value={city} onChange={setCity} options={[
          { value: '', label: 'Все города' }, ...uniqueOptions(data?.map((candidate) => candidate.city) ?? []).map((value) => ({ value, label: value })),
        ]} />
        <CompanySelect label="Уровень" value={level} onChange={setLevel} options={levelOptions} />
        <label className="internship-switch"><input type="checkbox" checked={favorites} onChange={(event) => setFavorites(event.target.checked)} />Только избранные</label>
      </div>
      {displayed && <p className="muted" role="status">Кандидатов в списке: {displayed.length}</p>}
    </Card>
    {error ? <LoadError retry={reload} /> : !displayed ? <PortfolioLoading /> : !displayed.length
      ? <Card className="panel"><p>{favorites ? 'В избранном нет кандидатов по этим фильтрам.'
        : data?.length ? 'По этим фильтрам кандидатов нет.' : 'Пока никто не открыл резюме для стажировки.'}</p></Card>
      : <div className="candidate-grid">{displayed.map((candidate) => <CandidateRow key={candidate.id}
        candidate={candidate} companyId={company.id} source={source} reload={reload} />)}</div>}
  </div>
}

function CompanyInvitations({ companyId, source }: { companyId: string; source: JobLabSource }) {
  const load = useCallback(() => source.listCompanyInvitations(), [source])
  const { data, error, reload } = useWorkspaceLoad(load, true, source.peekCompanyInvitations)
  const [removed, setRemoved] = useState<string[]>([])
  const invitations = data?.filter((item) => item.companyId === companyId && !removed.includes(item.id))
  return <div className="portfolio-stack"><div className="intro"><h1>Приглашения</h1></div>
    {error ? <LoadError retry={reload} /> : !invitations ? <PortfolioLoading /> : invitations.length ? invitations.map((invitation) => <CompanyInvitationCard key={invitation.id}
      invitation={invitation} source={source} reload={reload} onRemove={() => {
        setRemoved((current) => [...current, invitation.id])
        reload()
      }} />)
      : <Card className="panel"><p>Приглашений пока нет. Пригласите студента из списка работ или пула кандидатов.</p></Card>}
  </div>
}

function CompanyInvitationCard({ invitation, source, reload, onRemove }: {
  invitation: CompanyInvitation; source: JobLabSource; reload: () => void; onRemove: () => void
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
      {status === 'cancelled' && <RemoveCompanyInvitation
        remove={() => source.removeCancelledInvitation(invitation.companyId, invitation.id)} onRemove={onRemove} />}
    </div>
  </Card>
}

function RemoveCompanyInvitation({ remove, onRemove }: { remove: () => Promise<void>; onRemove: () => void }) {
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function confirmRemoval() {
    setPending(true)
    setFailed(false)
    try {
      await remove()
      onRemove()
    } catch {
      setFailed(true)
      setPending(false)
    }
  }

  return <Dialog onOpenChange={(open) => { if (open) setFailed(false) }}>
    <DialogTrigger asChild><Button type="button" variant="outline">Удалить</Button></DialogTrigger>
    <DialogContent showCloseButton={false}>
      <DialogTitle>Удалить отменённое приглашение?</DialogTitle>
      <DialogDescription>Карточка исчезнет из списка компании. У студента сохранится уведомление об отмене.</DialogDescription>
      {failed && <p role="alert">Не удалось удалить приглашение. Попробуйте ещё раз.</p>}
      <div className="answer-actions">
        <DialogClose asChild><Button type="button" variant="outline" disabled={pending}>Назад</Button></DialogClose>
        <Button type="button" variant="destructive" disabled={pending} onClick={() => { void confirmRemoval() }}>
          {pending ? 'Удаляем…' : 'Удалить'}
        </Button>
      </div>
    </DialogContent>
  </Dialog>
}

function CompanyOverview({ company, source, reload, picker, showProposals }: {
  company: CompanyWorkspace; source: JobLabSource; reload: () => void; picker: ReactNode; showProposals: boolean
}) {
  const published = company.cases.filter((item) => item.published)
  const openWorks = published.reduce((total, item) => total + item.openWorks, 0)
  const links = [
    { label: 'Мои кейсы', href: companyLink('кейсы', company.id), Icon: FolderOpen },
    { label: 'Пул кандидатов', href: companyLink('кандидаты', company.id), Icon: UsersRound },
    { label: 'Приглашения', href: companyLink('приглашения', company.id), Icon: Mail },
    { label: 'Каталог кейсов', href: catalogLink, Icon: BookOpen },
  ]
  return <>
    <header className="work-detail-header company-home-header">
      <div className="identity">
        <ProfileImage name={company.name} image={company.logo} />
        <div><h1>Кабинет компании</h1>
          <div className="company-name"><p>{company.name}</p>
            <span className="status-badge" data-closed={company.verification !== 'verified'}>
              {company.verification === 'verified' ? 'Проверено' : 'На модерации'}
            </span>
          </div>
        </div>
      </div>
      {picker}
    </header>
    <Tabs defaultValue={showProposals ? 'proposals' : 'overview'} className="company-tabs">
      <TabsList className="company-tab-list" aria-label="Разделы кабинета компании">
        <TabsTrigger value="overview"><LayoutDashboard aria-hidden="true" />Обзор</TabsTrigger>
        <TabsTrigger value="profile"><BriefcaseBusiness aria-hidden="true" />Профиль компании</TabsTrigger>
        <TabsTrigger value="proposals"><ClipboardList aria-hidden="true" />Предложения</TabsTrigger>
      </TabsList>
      <TabsContent value="overview" className="company-tab-panel">
        <section className="portfolio-stack" aria-labelledby="company-metrics-heading">
          <h2 id="company-metrics-heading">Статистика компании</h2>
          <dl className="company-summary-metrics">
            <div><dt><span className="case-icon"><FolderOpen size={20} aria-hidden="true" /></span>Опубликованные кейсы</dt>
              <dd>{published.filter((item) => !item.publicationPaused).length}</dd></div>
            <div><dt><span className="case-icon"><FileText size={20} aria-hidden="true" /></span>Открытые работы</dt>
              <dd>{openWorks}</dd></div>
          </dl>
        </section>
        <nav className="company-quick-links" aria-label="Разделы компании">
          {links.map(({ label, href, Icon }) => <a key={href} href={href}>
            <span className="case-icon"><Icon size={19} aria-hidden="true" /></span>
            <strong>{label}</strong><ArrowRight size={18} aria-hidden="true" />
          </a>)}
        </nav>
      </TabsContent>
      <TabsContent value="profile" forceMount className="company-tab-panel">
        <CompanyProfileForm key={company.id} company={company} source={source} reload={reload} />
      </TabsContent>
      <TabsContent value="proposals" forceMount className="company-tab-panel">
        <div className="company-proposals-grid">
          <CaseProposalForm key={company.id} companyId={company.id} source={source} onSubmitted={reload} />
          <Card className="panel company-proposals-history"><h2>Предложения</h2>
            {company.proposals.length === 0 ? <p className="muted">Предложений пока нет.</p>
              : <ul className="portfolio-stack">{company.proposals.map((item) => <li key={item.id}>
                <div><strong>{item.title}</strong>
                  <span className="status-badge" data-closed={item.status !== 'published'}>
                    {item.status === 'published' ? 'Опубликован' : 'На проверке'}
                  </span>
                </div>
                <a href={companyLink('предложения', company.id) + '/' + item.id}>Предпросмотр как студент</a>
              </li>)}</ul>}
          </Card>
        </div>
      </TabsContent>
    </Tabs>
  </>
}

export function CompanyPortfolio({ source, route, renderPreview }: {
  source: JobLabSource; route: string[]; renderPreview: Preview
}) {
  const [section = 'обзор', companyId, caseId, action, detail] = route
  const load = useCallback(() => source.listCompanyWorkspaces(), [source])
  const { data, error, reload } = useWorkspaceLoad(load, true, source.peekCompanyWorkspaces)
  const company = companyId ? data?.find(({ id }) => id === companyId)
    : data?.find(({ cases }) => cases.some((item) => item.openWorks > 0)) ?? data?.[0]
  const activeCompanyId = company?.id

  useEffect(() => {
    if (!activeCompanyId || error) return
    void source.listCandidates(activeCompanyId).catch(() => {})
    void source.listCompanyInvitations().catch(() => {})
  }, [activeCompanyId, error, source])

  if (error) return <LoadError retry={reload} />
  if (!data) return <PortfolioLoading />
  if (!company) return <Card className="panel"><p>У этого аккаунта нет доступа к выбранной компании.</p>
    <a href={companyLink()}>В кабинет</a></Card>

  const currentCase = company.cases.find(({ id }) => id === caseId)
  const companyPicker = data.length > 1 && <div className="company-picker">
    <CompanySelect label="Компания" value={company.id} options={data.map(({ id, name, industry }) => {
      const duplicateName = data.some((item) => item.id !== id && item.name === name)
      return { value: id, label: duplicateName && industry ? name + ' — ' + industry : name }
    })}
      onChange={(id) => { window.location.hash = companyLink(section, id) }} />
  </div>
  if (section === 'кандидаты' && caseId) return <CandidateProfile key={company.id + '/' + caseId} companyId={company.id} studentId={caseId} source={source} />
  if (section === 'предложения' && caseId) return <ProposalPreview key={company.id + '/' + caseId} companyId={company.id} proposalId={caseId} source={source} renderPreview={renderPreview} />
  if (section === 'кейсы' && caseId) return currentCase
    ? <OwnedCase key={route.join('/')} company={company} item={currentCase} action={action} detail={detail} source={source} renderPreview={renderPreview} reload={reload} />
    : <p>Кейс недоступен для этой компании.</p>
  if (!['приглашения', 'кандидаты', 'кейсы'].includes(section)) return <div className="company-dashboard company-workspace">
    <CompanyOverview key={company.id + '/' + (caseId ?? '')} company={company} source={source} reload={reload} picker={companyPicker} showProposals={caseId === 'предложения'} />
  </div>

  return <div className="company-dashboard portfolio-stack company-workspace">
    {companyPicker}
    {section === 'приглашения' ? <CompanyInvitations key={company.id} companyId={company.id} source={source} />
      : section === 'кандидаты' ? <CandidatePool key={company.id} company={company} source={source} />
        : <><div className="intro"><h1>Мои кейсы</h1></div>
          {company.cases.length ? company.cases.map((item) => <CaseCard key={item.id}
            item={item} source={source} companyId={company.id} reload={reload} />)
            : <Card className="panel"><p>У компании пока нет кейсов. Предложить кейс можно в кабинете.</p></Card>}
        </>}
  </div>
}
