import type { Submission } from './contracts'

export const workDate = new Intl.DateTimeFormat('ru-KG', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bishkek',
})

export function SubmissionReview({ submission }: { submission: Extract<Submission, { status: 'ready' }> }) {
  const { review, rubricVersion } = submission
  return <>
    {rubricVersion && <p><strong>
      {review.criteria.reduce((total, { score }) => total + score, 0)} из {review.criteria.length * 2} баллов
    </strong></p>}
    <ul className="criteria" aria-label="Оценки по критериям">{review.criteria.map(({ id, score, evidence, comment }) =>
      <li key={id}><strong>{score}/{rubricVersion ? 2 : 5}</strong><div>{comment}{evidence && <blockquote>{evidence}</blockquote>}</div></li>,
    )}</ul>
    {review.strength && <p><strong>Сильная сторона.</strong> {review.strength}</p>}
    <p><strong>Что улучшить.</strong> {review.gap}</p>
    <p><strong>Следующий шаг.</strong> {review.nextStep}</p>
  </>
}
