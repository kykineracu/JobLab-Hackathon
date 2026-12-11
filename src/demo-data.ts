import type { Case, Draft, Invitation, JobLabReader, PortfolioItem, Review, StudentProfile, StudentWork, Submission } from './contracts'

export const demoProfile: StudentProfile = {
  displayName: 'Айдана',
  direction: 'Аналитика продукта',
  openToInternship: false,
}

export const demoCase = {
  id: 'case-repeat-orders',
  slug: 'repeat-orders',
  title: 'Почему покупатели не возвращаются?',
  companyName: 'Тоо Маркет',
  role: 'Аналитик продукта',
  durationMinutes: 25,
  brief: 'Интернет-магазин из Бишкека хочет увеличить долю повторных заказов. Изучите данные, предложите причину оттока и способ её проверить.',
  materials: [
    {
      id: 'order-summary',
      title: 'Первые заказы за октябрь',
      content: 'Из 120 покупателей с доставкой на следующий день 36 сделали повторный заказ за 30 дней. Из 80 покупателей с доставкой за два дня и дольше вернулись 12.',
    },
  ],
  answerFormat: {
    kind: 'text',
    instructions: 'В 3–5 предложениях сравните доли, сформулируйте гипотезу и предложите метрику для проверки.',
  },
} satisfies Case

export const demoDraft = {
  caseId: demoCase.id,
  answer: 'При быстрой доставке вернулись 30% покупателей, а при долгой — 15%. Стоит проверить, влияет ли срок доставки на повторную покупку.',
  updatedAt: '2026-11-12T08:15:00Z',
  version: 1,
} satisfies Draft

export const demoReview = {
  criteria: [
    {
      id: 'comparison',
      score: 4,
      evidence: 'При быстрой доставке вернулись 30% покупателей, а при долгой — 15%.',
      comment: 'Доли рассчитаны верно и сравниваются за одинаковый период.',
    },
    {
      id: 'experiment',
      score: 2,
      evidence: null,
      comment: 'Ответ называет метрику. Опишите, как сформировать сопоставимые группы для проверки гипотезы.',
    },
  ],
  strength: null,
  gap: 'Различие может зависеть от района доставки или состава заказа.',
  nextStep: 'Сравните 30-дневную долю повторных заказов внутри одного района и сопоставимых корзин.',
} satisfies Review

export const demoSubmission = {
  id: 'submission-repeat-orders',
  caseId: demoCase.id,
  answer: `${demoDraft.answer} Метрика проверки — доля покупателей с повторным заказом в течение 30 дней.`,
  submittedAt: '2026-11-12T08:20:00Z',
  status: 'ready',
  review: demoReview,
} satisfies Submission

export const demoPortfolioItem = {
  id: 'portfolio-repeat-orders',
  submissionId: demoSubmission.id,
  createdAt: '2026-11-12T08:25:00Z',
  sharedWithCompany: true,
} satisfies PortfolioItem

export const demoWork: StudentWork = {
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
  status: 'ready',
  portfolioItem: demoPortfolioItem,
}

export const demoInvitation = {
  id: 'invitation-repeat-orders',
  portfolioItemId: demoPortfolioItem.id,
  companyName: demoCase.companyName,
  caseTitle: demoCase.title,
  kind: 'interview',
  status: 'sent',
  createdAt: '2026-11-12T09:10:00Z',
} satisfies Invitation

export const demoReader: JobLabReader = {
  async getCase(slug) {
    return slug === demoCase.slug ? demoCase : null
  },
  async getDraft(caseId) {
    return caseId === demoDraft.caseId ? demoDraft : null
  },
  async getSubmission(submissionId) {
    return submissionId === demoSubmission.id ? demoSubmission : null
  },
  async getPortfolioItem(submissionId) {
    return submissionId === demoPortfolioItem.submissionId ? demoPortfolioItem : null
  },
  async listInvitations() {
    return [demoInvitation]
  },
}
