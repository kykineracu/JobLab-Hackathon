import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Button } from './components/ui/button'
import { Card } from './components/ui/card'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './components/ui/dialog'
import { Skeleton } from './components/ui/skeleton'
import type { CompanyWork, StudentProfile, StudentWork, Submission } from './contracts'
import { demoCase, demoPortfolioItem, demoSubmission } from './demo-data'
import { SubmissionReview, workDate } from './SubmissionReview'
import type { JobLabSource } from './supabase'

export const profileLink = '#профиль'
export const companyWorksLink = '#работы'
const reviewLink = (id: string) => profileLink + '/разбор/' + encodeURIComponent(id)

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
  skillCriteria: ['comparison'],
  portfolioItem: demoPortfolioItem,
}

const skillLabels: Readonly<Record<string, string>> = {
  comparison: 'Сравнение долей',
  experiment: 'Планирование эксперимента',
  funnel_math: 'Расчёт конверсии воронки',
  prioritization: 'Приоритизация проблем',
  hypothesis: 'Формулировка гипотез',
  validation: 'Планирование проверки гипотез',
  input_validation: 'Валидация входных данных',
  free_threshold: 'Обработка граничных условий',
  weight_pricing: 'Реализация тарифной логики',
  examples: 'Проверка решения на примерах',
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

  async function update(next: boolean) {
    setBusy(true)
    setError(false)
    try {
      await source.setPortfolioSharing(work, next)
      setShared(next)
      setConfirm(false)
    } catch {
      setError(true)
    } finally {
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

function WorkAnswer({ work }: { work: StudentWork | CompanyWork }) {
  return <>
    <p className="muted">{work.companyName} · <time dateTime={work.submittedAt}>{workDate.format(new Date(work.submittedAt))}</time></p>
    <details><summary>Отправленное решение</summary><p className="answer-text">{work.answer}</p></details>
  </>
}

type StudentData = { profile: StudentProfile; email: string | null; works: StudentWork[] }
const demoData: StudentData = { profile: demoProfile, email: null, works: [demoWork] }

function PortfolioLoading() {
  return <div role="status"><span className="sr-only">Загружаем данные</span><Skeleton className="loading-panel" /></div>
}

export function StudentPortfolio({ source }: { source?: JobLabSource }) {
  const [data, setData] = useState<StudentData | null>(source ? null : demoData)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!source) return
    let active = true
    void Promise.all([source.getStudentProfile(), source.listStudentWorks()]).then(([account, works]) => {
      if (active) setData({ ...account, works })
    }).catch(() => { if (active) setError(true) })
    return () => { active = false }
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
        </div>
        <section className="portfolio-stack" aria-labelledby="completed-works">
          <h2 id="completed-works">Завершённые работы</h2>
          {data.works.length === 0 && <Card className="panel"><p>Работа появится здесь после готовности разбора.</p></Card>}
          {data.works.map((work) => {
            const skills = [...new Set(work.skillCriteria.filter((id) => Object.hasOwn(skillLabels, id)).map((id) => skillLabels[id]))]
            return <Card className="panel" key={work.submissionId}>
              <h3>{work.title}</h3>
              <WorkAnswer work={work} />
              {skills.length > 0 && <div><h4>Примеры навыков</h4><ul className="work-skills">{skills.map((skill) => <li key={skill}>{skill}</li>)}</ul></div>}
              <div className="answer-actions"><Button asChild variant="outline"><a href={reviewLink(work.submissionId)} aria-label={'Открыть разбор работы «' + work.title + '»'}>Открыть разбор</a></Button></div>
              {source && <Sharing work={work} source={source} />}
            </Card>
          })}
        </section>
      </div>}
  </>
}

export function PortfolioReview({ submissionId, source }: { submissionId: string; source?: JobLabSource }) {
  const [data, setData] = useState<{ submission: Submission; title: string } | null | undefined>(undefined)
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    const load = source
      ? Promise.all([source.getSubmission(submissionId), source.listStudentWorks(submissionId)]).then(([submission, [work]]) =>
        submission && work ? { submission, title: work.title } : null)
      : Promise.resolve(submissionId === demoSubmission.id ? { submission: demoSubmission, title: demoCase.title } : null)
    void load.then((result) => { if (active) setData(result) }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [source, submissionId])

  return <>
    <a className="back-link" href={profileLink}>К профилю</a>
    <div className="intro editor-intro"><h1>Разбор работы</h1>{data && <p>{data.title}</p>}</div>
    {error ? <p role="alert">Не удалось загрузить разбор. Обновите страницу.</p>
      : data === undefined ? <PortfolioLoading />
        : data?.submission.status === 'ready' ? <Card className="panel portfolio-review"><SubmissionReview submission={data.submission} /></Card>
          : <p>Разбор недоступен.</p>}
  </>
}

export function CompanyPortfolio({ source }: { source: JobLabSource }) {
  const [works, setWorks] = useState<CompanyWork[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    let request = 0
    async function loadWorks() {
      const current = ++request
      try {
        const result = await source.listCompanyWorks()
        if (active && current === request) { setWorks(result); setError(false) }
      } catch {
        if (active && current === request) { setWorks(null); setError(true) }
      }
    }
    void loadWorks()
    window.addEventListener('focus', loadWorks)
    return () => { active = false; window.removeEventListener('focus', loadWorks) }
  }, [source])

  return <>
    <div className="intro"><h1>Работы студентов</h1></div>
    {error ? <p role="alert">Не удалось загрузить работы. Обновите страницу.</p>
      : !works ? <PortfolioLoading />
        : works.length === 0 ? <Card className="panel"><p>Студенты пока не поделились работами с вашей компанией.</p></Card>
          : <div className="portfolio-stack portfolio-review">{works.map((work) => <Card className="panel" key={work.submissionId}>
            <h2>{work.title}</h2>
            <div className="material">
              <h3>{work.author.displayName || 'Студент JobLab'}</h3>
              {work.author.direction && <p>{work.author.direction}</p>}
              <p>{work.author.openToInternship ? 'Открыт к стажировке' : 'Готовность к стажировке не указана'}</p>
            </div>
            <WorkAnswer work={work} />
          </Card>)}</div>}
  </>
}
