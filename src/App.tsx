import type { Invitation, Review, SubmissionStatus } from './contracts'
import type { Workspace } from './workspace'

type AppState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'error' }
  | { kind: 'loaded'; workspace: Workspace }

const submissionLabels = {
  pending: 'В очереди',
  processing: 'Идёт разбор',
  ready: 'Разбор готов',
  failed: 'Разбор завершился ошибкой',
} satisfies Record<SubmissionStatus, string>

const invitationLabels = {
  sent: 'Отправлено',
  accepted: 'Принято',
  declined: 'Отклонено',
} satisfies Record<Invitation['status'], string>

const invitationKinds = {
  interview: 'Собеседование',
  internship: 'Стажировка',
} satisfies Record<Invitation['kind'], string>

const studentDate = new Intl.DateTimeFormat('ru-KG', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Bishkek',
})

function Timestamp({ value }: { value: string }) {
  return <time dateTime={value}>{studentDate.format(new Date(value))}</time>
}

function ReviewDetails({ review }: { review: Review }) {
  return (
    <>
      <ul className="criteria" aria-label="Оценки по критериям">
        {review.criteria.map(({ id, score, evidence, comment }) => (
          <li key={id} className="criterion">
            <span className="score">{score}<small>/5</small></span>
            <div>
              <p>{comment}</p>
              {evidence && <blockquote>{evidence}</blockquote>}
            </div>
          </li>
        ))}
      </ul>
      <dl className="review-summary">
        {review.strength && (
          <div><dt>Сильная сторона</dt><dd>{review.strength}</dd></div>
        )}
        <div><dt>Что улучшить</dt><dd>{review.gap}</dd></div>
        <div><dt>Следующий шаг</dt><dd>{review.nextStep}</dd></div>
      </dl>
    </>
  )
}

function CaseWorkspace({ workspace }: { workspace: Workspace }) {
  const { jobCase, draft, submission, portfolioItem, invitations } = workspace

  return (
    <>
      <section className="case-intro" aria-labelledby="case-title">
        <p className="case-role">{jobCase.role}</p>
        <h1 id="case-title">{jobCase.title}</h1>
        <p className="case-brief">{jobCase.brief}</p>
        <ul className="case-meta">
          <li>{jobCase.companyName}</li>
          <li>{jobCase.durationMinutes} минут</li>
          <li>Текстовый ответ</li>
        </ul>
      </section>

      <div className="workspace">
        <div className="column">
          <section className="card" aria-labelledby="materials">
            <h2 id="materials">Материалы кейса</h2>
            {jobCase.materials.map((material) => (
              <div className="material" key={material.id}>
                <h3>{material.title}</h3>
                <p>{material.content}</p>
              </div>
            ))}
            <h3>Формат ответа</h3>
            <p>{jobCase.answerFormat.instructions}</p>
          </section>

          <section className="card" aria-labelledby="review">
            <div className="card-heading">
              <h2 id="review">ИИ-разбор</h2>
              {submission && (
                <span className={`status status--${submission.status}`}>{submissionLabels[submission.status]}</span>
              )}
            </div>
            {submission ? (
              <>
                <p className="muted">Отправлено <Timestamp value={submission.submittedAt} /></p>
                <details>
                  <summary>Отправленный ответ</summary>
                  <p className="answer">{submission.answer}</p>
                </details>
                {submission.status === 'ready' && <ReviewDetails review={submission.review} />}
              </>
            ) : <p>Решение ещё не отправлено.</p>}
          </section>
        </div>

        <div className="column">
          <section className="card" aria-labelledby="draft">
            <h2 id="draft">Черновик</h2>
            {draft ? (
              <>
                <p className="answer">{draft.answer}</p>
                <p className="muted">Сохранено <Timestamp value={draft.updatedAt} /></p>
              </>
            ) : <p>Черновика пока нет.</p>}
          </section>

          <section className="card" aria-labelledby="portfolio">
            <h2 id="portfolio">Портфолио</h2>
            {portfolioItem ? (
              <>
                <p>{portfolioItem.sharedWithCompany ? `Работа открыта компании «${jobCase.companyName}».` : 'Работа видна только вам.'}</p>
                <p className="muted">Добавлено <Timestamp value={portfolioItem.createdAt} /></p>
              </>
            ) : <p>Работа ещё не добавлена.</p>}
          </section>

          <section className="card" aria-labelledby="invitations">
            <h2 id="invitations">Приглашения</h2>
            {invitations.length ? (
              <ul className="invitation-list">
                {invitations.map((invitation) => (
                  <li key={invitation.id}>
                    <h3>{invitationKinds[invitation.kind]}</h3>
                    <p>{invitation.companyName}</p>
                    <p className="muted"><Timestamp value={invitation.createdAt} /></p>
                    <span className={`status status--${invitation.status}`}>{invitationLabels[invitation.status]}</span>
                  </li>
                ))}
              </ul>
            ) : <p>Приглашений пока нет.</p>}
          </section>
        </div>
      </div>
    </>
  )
}

export function App({ state }: { state: AppState }) {
  return (
    <>
      <header className="site-header">
        <div className="shell header-content">
          <span className="wordmark">JobLab<span>.</span></span>
          <span className="muted">Демонстрационный кейс</span>
        </div>
      </header>
      <main className="shell">
        {state.kind === 'loaded' && <CaseWorkspace workspace={state.workspace} />}
        {state.kind === 'loading' && <h1 className="message" role="status">Загружаем кейс…</h1>}
        {state.kind === 'missing' && <h1 className="message">Кейс не найден</h1>}
        {state.kind === 'error' && <h1 className="message" role="alert">Не удалось загрузить кейс</h1>}
      </main>
    </>
  )
}
