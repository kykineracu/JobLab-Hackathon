import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { AnswerView } from './components/cases/AnswerView'
import { formatFields } from './answer-formats'
import type { EvidenceLocation, Submission } from './contracts'

export const workDate = new Intl.DateTimeFormat('ru-KG', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bishkek',
})

export const criterionLabels: Readonly<Record<string, string>> = {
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
  customs_documents: 'Проверка документов',
  customs_classification: 'Классификация и декларация',
  customs_inspection: 'Сопровождение досмотра',
  customs_release: 'Выпуск и передача груза',
  tracker_relations: 'Связи в базе данных',
  tracker_api: 'Маршруты и валидация',
  tracker_secrets: 'Хранение конфигурации',
  tracker_delivery: 'Запуск и проверка API',
  video_inputs: 'Входные материалы и референсы',
  video_timeline: 'Монтаж и синхронизация',
  video_result: 'Обработка и выдача видео',
  video_delivery: 'Демо и воспроизводимость',
  renovation_measurement: 'План и расчёт материалов',
  renovation_visualization: 'Визуализация интерьера',
  renovation_estimate: 'Спецификация и смета',
  renovation_flow: 'Пользовательский сценарий',
  stock_forecast: 'Прогноз спроса',
  stock_reorders: 'Расчёт заказа',
  stock_surplus: 'Работа с неликвидами',
  salon_error: 'Ошибка в себестоимости',
  salon_funnel: 'Воронка и средний чек',
  salon_economics: 'Выручка и окупаемость',
  salon_budget: 'Обоснование рекламного бюджета',
  credit_capacity: 'Проверка платёжеспособности',
  credit_signals: 'Проверка тревожных сигналов',
  credit_cashflow: 'Анализ дефицита средств',
  report_definition: 'Отчёт по активным кредитам',
  report_requirements: 'Требования к отчёту по просрочкам',
  report_debugging: 'Диагностика запроса',
  sql_city_filter: 'Фильтрация клиентов',
  sql_overdue_join: 'Выборка просроченных кредитов',
  sql_city_summary: 'Сводка по активным кредитам',
}

function maxCriterionScore(submission: Submission) {
  return submission.rubricVersion ? 2 : 5
}

export function AttemptComparison({ earlier, current, heading: Heading = 'h3' }: {
  earlier: Submission; current: Submission; heading?: 'h2' | 'h3'
}) {
  const comparableFormat = earlier.structured && earlier.structured.kind === current.structured?.kind
  const fields = comparableFormat && earlier.structured && current.structured
    ? formatFields[earlier.structured.kind].map(({ id, label }) => ({
      id, label, before: earlier.structured?.fields[id] ?? '', after: current.structured?.fields[id] ?? '',
    }))
    : [{ id: 'answer', label: 'Текст ответа', before: earlier.answer, after: current.answer }]
  const changes = fields.filter(({ before, after }) => before !== after)
  const oldScores = earlier.status === 'ready' && maxCriterionScore(earlier) === maxCriterionScore(current)
    ? new Map(earlier.review.criteria.map(({ id, score }) => [id, score]))
    : new Map<string, number>()
  const comparable = current.status === 'ready'
    ? current.review.criteria.filter(({ id }) => oldScores.has(id))
    : []
  return <section className="attempt-comparison">
    <Heading>Сравнение с предыдущей попыткой</Heading>
    <p className="muted">Предыдущая отправка · <time dateTime={earlier.submittedAt}>{workDate.format(new Date(earlier.submittedAt))}</time></p>
    {changes.length ? changes.map(({ id, label, before, after }) => <details className="material" key={id}>
      <summary>{label}</summary>
      <div className="comparison-grid">
        <div><h4>Было</h4><pre>{before || '—'}</pre></div>
        <div><h4>Стало</h4><pre>{after || '—'}</pre></div>
      </div>
    </details>) : <p>Ответ совпадает с предыдущей попыткой.</p>}
    {comparable.length > 0 && <ul className="attempt-scores">
      {comparable.map(({ id, score }) => <li key={id}>{criterionLabels[id] ?? id} · {oldScores.get(id)} → {score} из {maxCriterionScore(current)}</li>)}
    </ul>}
  </section>
}

export function SubmissionReview({ submission, previous, example, portfolio = false }: {
  submission: Extract<Submission, { status: 'ready' }>
  previous?: Submission | null
  example?: boolean
  portfolio?: boolean
}) {
  const { review } = submission
  const [target, setTarget] = useState<{ location: EvidenceLocation } | null>(null)
  const [open, setOpen] = useState(false)
  const answer = useRef<HTMLDetailsElement>(null)
  const max = maxCriterionScore(submission)
  const total = review.criteria.reduce((sum, { score }) => sum + score, 0)

  useEffect(() => {
    if (!target) return
    const node = answer.current?.querySelector<HTMLElement>('[data-evidence-target]')
    node?.focus({ preventScroll: true })
    node?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [target])

  const summary = <div className="review-stage review-score">
    {portfolio && <h2>Итоговая оценка</h2>}
    {example && <p className="demo-note">Демонстрационный пример разбора</p>}
    <p className="review-total"><strong>{total} из {review.criteria.length * max} баллов</strong></p>
  </div>

  const criteria = <ul className="criteria review-stage" aria-label="Оценки по критериям">{review.criteria.map(({ id, score, evidence, location, comment }) => {
    const field = location && submission.structured?.fields[location.field]
    const first = !submission.structured && evidence ? submission.answer.indexOf(evidence) : -1
    const verified = typeof field === 'string' && location && evidence && location.start >= 0 &&
      location.end <= field.length && field.slice(location.start, location.end) === evidence ? location
      : evidence && first >= 0 && first === submission.answer.lastIndexOf(evidence)
        ? { field: '$answer', start: first, end: first + evidence.length } : null
    return <li key={id}>
      <strong>{score}/{max}</strong>
      <div><h3>{criterionLabels[id] ?? id}</h3><p>{comment}</p>
        {evidence && <blockquote>{evidence}</blockquote>}
        {verified && <Button type="button" variant="outline" size="sm" onClick={() => {
          setOpen(true)
          setTarget({ location: verified })
        }}>Показать в решении</Button>}
      </div>
    </li>
  })}</ul>

  const feedback = <div className="review-stage review-next">
    {portfolio ? <>
      <h2>Рекомендации</h2>
      <dl className="work-review-feedback">
        {review.strength && <div><dt>Сильная сторона</dt><dd>{review.strength}</dd></div>}
        <div><dt>Что улучшить</dt><dd>{review.gap}</dd></div>
        <div><dt>Следующий шаг</dt><dd>{review.nextStep}</dd></div>
      </dl>
    </> : <>
      {review.strength && <p><strong>Сильная сторона.</strong> {review.strength}</p>}
      <p><strong>Что улучшить.</strong> {review.gap}</p>
      <p><strong>Следующий шаг.</strong> {review.nextStep}</p>
    </>}
  </div>

  return <>
    {portfolio ? <>
      <div className="work-review-overview">{summary}{feedback}</div>
      <section className="work-detail-panel work-review-criteria" aria-labelledby="work-review-criteria-heading">
        <h2 id="work-review-criteria-heading">Оценки по критериям</h2>
        {criteria}
      </section>
    </> : <>{summary}{criteria}{feedback}</>}
    <details className="material submitted-answer" ref={answer} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Отправленное решение</summary>
      {open && <AnswerView snapshot={submission} location={target?.location} />}
    </details>
    {previous && <AttemptComparison earlier={previous} current={submission} heading={portfolio ? 'h2' : 'h3'} />}
  </>
}
