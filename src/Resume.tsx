import { useState } from 'react'
import type { ChangeEvent, FormEvent, ReactNode } from 'react'
import { Button } from './components/ui/button'
import { Textarea } from './components/ui/textarea'
import type { ResumeCard as ResumeData, ResumeLink, StudentResume } from './contracts'
import { criterionLabels } from './SubmissionReview'
import type { JobLabSource } from './supabase'

const linkLabels: Record<ResumeLink['kind'], string> = {
  github: 'GitHub', linkedin: 'LinkedIn', telegram: 'Telegram', website: 'Сайт или портфолио', other: 'Другое',
}

export function ProfileImage({ name, image }: { name: string; image?: string | null }) {
  const initials = name.trim().split(/\s+/u).slice(0, 2).map((part) => Array.from(part)[0]).join('').toLocaleUpperCase('ru')
  return <span className="profile-image" aria-hidden="true">{image
    ? <img src={image} alt="" width={48} height={48} /> : initials || 'С'}</span>
}

export function ImageField({ label, name, image, onChange, onBusy }: {
  label: string; name: string; image: string | null; onChange: (image: string | null) => void; onBusy: (busy: boolean) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setError('')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 ** 2) {
      setError('Выберите PNG, JPEG или WebP размером до 5 МБ.')
      return
    }
    setBusy(true)
    onBusy(true)
    try {
      const bitmap = await createImageBitmap(file)
      try {
        const scale = Math.min(1, 128 / Math.max(bitmap.width, bitmap.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(bitmap.width * scale))
        canvas.height = Math.max(1, Math.round(bitmap.height * scale))
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Image rendering is unavailable')
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        const result = canvas.toDataURL('image/webp', 0.82)
        if (result.length > 100000) throw new Error('Image is too large')
        onChange(result)
      } finally {
        bitmap.close()
      }
    } catch {
      setError('Не удалось прочитать изображение. Попробуйте другой файл.')
    } finally {
      setBusy(false)
      onBusy(false)
    }
  }

  return <div className="profile-stack">
    <ProfileImage name={name} image={image} />
    <label>{label}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(event) => { void pick(event) }} /></label>
    {image && <Button type="button" variant="ghost" disabled={busy} onClick={() => { onChange(null); setError('') }}>Убрать изображение</Button>}
    {busy && <p role="status">Подготавливаем изображение…</p>}
    {error && <p role="alert">{error}</p>}
  </div>
}

function SkillTags({ skills, label }: { skills: string[]; label: string }) {
  return skills.length > 0 && <div><h3>{label}</h3><ul className="work-skills">{skills.map((skill) => <li key={skill}>{skill}</li>)}</ul></div>
}

function linkHost(url: string) {
  try {
    const parsed = new URL(url)
    return ['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password ? parsed.hostname : null
  } catch { return null }
}

export function ResumeCard({ resume, heading = 'h2', showIdentity = true }: {
  resume: ResumeData; heading?: 'h1' | 'h2' | 'h3'; showIdentity?: boolean
}) {
  const Heading = heading
  const name = resume.displayName || 'Студент JobLab'
  const education = [resume.institution, resume.program, resume.graduation && 'Выпуск ' + resume.graduation].filter(Boolean)
  const hasDetails = resume.about || education.length || resume.automaticSkills.length || resume.manualSkills.length || resume.links.length
  if (!showIdentity && !hasDetails) return <p className="panel company-resume-empty">В резюме пока нет дополнительных сведений.</p>
  return <div className="portfolio-stack resume-content">
    {showIdentity && <header className="identity">
      <ProfileImage name={name} image={resume.avatar} />
      <div><Heading>{name}</Heading>
        <p className="muted">{[resume.direction, resume.city, 'Уровень ' + resume.level].filter(Boolean).join(' · ')}</p></div>
    </header>}
    {resume.about && <div>
      {!showIdentity && <h3>О себе</h3>}
      <p className="case-copy">{resume.about}</p>
    </div>}
    {education.length > 0 && <div>
      <h3>Образование</h3>
      <p>{education.join(' · ')}</p>
    </div>}
    <SkillTags label="Навыки по разборам" skills={resume.automaticSkills.map((id) => criterionLabels[id] ?? id)} />
    <SkillTags label="Ручные навыки · не подтверждены ИИ-разбором" skills={resume.manualSkills} />
    {resume.links.length > 0 && <div>
      {!showIdentity && <h3>Контакты и ссылки</h3>}
      <ul className="resume-links" aria-label="Контакты и ссылки">
        {resume.links.map(({ kind, url }, index) => {
          const host = linkHost(url)
          return host && <li key={kind + url + index}>
            <a href={url} target="_blank" rel="noreferrer">{linkLabels[kind]} · {host}</a>
          </li>
        })}
      </ul>
    </div>}
  </div>
}

type TextField = 'displayName' | 'city' | 'direction' | 'institution' | 'program'

function ResumeSection({ title, disabled, wide, children }: {
  title: string; disabled: boolean; wide?: boolean; children: ReactNode
}) {
  return <div className="student-resume-card" data-wide={wide || undefined}>
    <fieldset disabled={disabled} className="profile-stack">
      <legend>{title}</legend>
      {children}
    </fieldset>
  </div>
}

export function ResumeForm({ resume, email, roles, source, onSave }: {
  resume: StudentResume; email: string | null; roles: string[]; source: JobLabSource; onSave?: () => void
}) {
  const [fields, setFields] = useState(resume)
  const [skill, setSkill] = useState('')
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [imageBusy, setImageBusy] = useState(false)
  const [copy, setCopy] = useState<'copied' | 'error' | null>(null)
  const [savedLink, setSavedLink] = useState(resume.publicEnabled ? resume.publicToken : null)
  const url = savedLink ? new URL('#резюме/' + savedLink, window.location.href).href : null
  const busy = status === 'saving'

  function change(next: Partial<StudentResume>) {
    setFields((current) => ({ ...current, ...next }))
    setStatus('idle')
  }

  function changeLink(index: number, link: ResumeLink) {
    change({ links: fields.links.map((current, position) => position === index ? link : current) })
  }

  function addSkill() {
    const next = skill.trim()
    if (!next || fields.manualSkills.some((item) => item.toLocaleLowerCase('ru') === next.toLocaleLowerCase('ru'))) return
    change({ manualSkills: [...fields.manualSkills, next] })
    setSkill('')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || imageBusy) return
    setStatus('saving')
    try {
      const saved = await source.saveStudentResume(fields)
      setFields(saved)
      setSavedLink(saved.publicEnabled ? saved.publicToken : null)
      setCopy(null)
      setStatus('saved')
      onSave?.()
    } catch {
      setStatus('error')
    }
  }

  async function copyLink() {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setCopy('copied')
    } catch { setCopy('error') }
  }

  function textField(name: TextField, label: string, limit: number, list?: string) {
    return <label>{label}<input value={fields[name]} maxLength={limit} list={list}
      onChange={(event) => change({ [name]: event.target.value })} /></label>
  }

  return <form className="profile-form student-resume-form" onSubmit={save} aria-busy={busy}>
    <h2>Резюме</h2>
    <div className="student-resume-grid">
      <ResumeSection title="Основное" disabled={busy} wide>
        <div className="student-resume-identity">
          <ImageField label="Фото профиля" name={fields.displayName} image={fields.avatar} onBusy={setImageBusy}
            onChange={(avatar) => change({ avatar })} />
          <div className="student-resume-personal">
            {textField('displayName', 'ФИО', 100)}
            {textField('city', 'Город', 100)}
            {textField('direction', 'Специализация или направление', 100, 'resume-roles')}
            <datalist id="resume-roles">{roles.map((role) => <option key={role} value={role} />)}</datalist>
            {email && <p className="muted">Почта аккаунта {email} видна только вам.</p>}
          </div>
        </div>
      </ResumeSection>
      <ResumeSection title="О себе" disabled={busy}>
        <label>Самопрезентация<Textarea rows={4} maxLength={600} value={fields.about}
          onChange={(event) => change({ about: event.target.value })} /></label>
        <span className="muted student-resume-count">{fields.about.length} из 600 символов</span>
      </ResumeSection>
      <ResumeSection title="Образование" disabled={busy}>
        {textField('institution', 'Учебное заведение', 160)}
        {textField('program', 'Курс или специальность', 160)}
        <label>Ожидаемый месяц выпуска<input type="month" value={fields.graduation} max="9999-12"
          onChange={(event) => change({ graduation: event.target.value })} /></label>
      </ResumeSection>
      <ResumeSection title="Контакты и ссылки" disabled={busy}>
        {fields.links.map((link, index) => <div className="link-fields" key={index}>
          <label>Тип ссылки<select value={link.kind} onChange={(event) => changeLink(index, { ...link, kind: event.target.value as ResumeLink['kind'] })}>
            {Object.entries(linkLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>URL<input type="url" pattern="https?://.*" required maxLength={2048} value={link.url} placeholder="https://"
            onChange={(event) => changeLink(index, { ...link, url: event.target.value })} /></label>
          <Button type="button" variant="outline" onClick={() => change({ links: fields.links.filter((_, position) => position !== index) })}>Удалить ссылку</Button>
        </div>)}
        <Button type="button" variant="outline" onClick={() => change({ links: [...fields.links, { kind: 'website', url: '' }] })}>Добавить ссылку</Button>
      </ResumeSection>
      <ResumeSection title="Навыки" disabled={busy}>
        <SkillTags skills={fields.automaticSkills.map((id) => criterionLabels[id] ?? id)} label="Навыки по разборам" />
        <p className="muted">Навыки, добавленные вручную, не подтверждены ИИ-разбором.</p>
        {fields.manualSkills.length > 0 && <ul className="work-skills">{fields.manualSkills.map((item) => <li key={item}>
          <button type="button" aria-label={'Удалить навык ' + item} onClick={() => change({ manualSkills: fields.manualSkills.filter((value) => value !== item) })}>{item} ×</button>
        </li>)}</ul>}
        <div className="student-resume-skill">
          <label>Новый навык<input value={skill} maxLength={60} onChange={(event) => setSkill(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addSkill() } }} /></label>
          <Button type="button" variant="outline" disabled={!skill.trim()} onClick={addSkill}>Добавить навык</Button>
        </div>
      </ResumeSection>
      <ResumeSection title="Видимость" disabled={busy} wide>
        <div className="student-resume-visibility">
          <div>
            <label className="internship-switch"><input type="checkbox" role="switch" checked={fields.openToInternship}
              onChange={(event) => change({ openToInternship: event.target.checked })} />Открыт к стажировке</label>
            <label className="internship-switch"><input type="checkbox" role="switch" checked={fields.showLinksToCompanies}
              onChange={(event) => change({ showLinksToCompanies: event.target.checked })} />Показывать ссылки в пуле кандидатов</label>
            <p className="muted">Если вы открыты к стажировке, компании видят резюме и названия выполненных кейсов из каталога. Ответы и разборы видит только владелец кейса по вашему согласию.</p>
          </div>
          <div>
            <label className="internship-switch"><input type="checkbox" role="switch" checked={fields.publicEnabled}
              onChange={(event) => change({ publicEnabled: event.target.checked })} />Включить публичную ссылку</label>
            <p className="muted">По ссылке будет доступно резюме с добавленными вами ссылками. Настройка применяется после сохранения.</p>
            {url && <div className="profile-stack student-resume-public-link">
              <label>Публичная ссылка<input type="url" value={url} readOnly onFocus={(event) => event.currentTarget.select()} /></label>
              <Button type="button" variant="outline" onClick={() => { void copyLink() }}>Копировать ссылку</Button>
              {copy === 'copied' && <p role="status">Ссылка скопирована.</p>}
              {copy === 'error' && <p role="status">Выделите ссылку в поле, чтобы скопировать её вручную.</p>}
            </div>}
          </div>
        </div>
      </ResumeSection>
    </div>
    <div className="student-resume-save answer-actions">
      {status === 'saved' && <p role="status">Профиль сохранён.</p>}
      {status === 'error' && <p role="alert">Не удалось сохранить профиль. Проверьте поля и попробуйте ещё раз.</p>}
      <Button type="submit" disabled={busy || imageBusy}>{busy ? 'Сохраняем…' : 'Сохранить профиль'}</Button>
    </div>
  </form>
}
