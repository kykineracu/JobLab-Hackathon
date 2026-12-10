export const reviewModels = {
  'nvidia/nemotron-3-ultra-550b-a55b:free': { structured: false },
  'meta/muse-ember-1.1:free': { structured: true },
} as const

export type ReviewModel = keyof typeof reviewModels

export function isReviewModel(value: unknown): value is ReviewModel {
  return typeof value === 'string' && Object.hasOwn(reviewModels, value)
}
