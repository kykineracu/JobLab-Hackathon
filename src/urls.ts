export const catalogLink = '#кейсы'
export const profileLink = '#профиль'
export const companyWorksLink = '#работы'

export function caseLink(slug: string, reviewId?: string) {
  const base = catalogLink + '/' + encodeURIComponent(slug)
  return reviewId ? base + '/review/' + encodeURIComponent(reviewId) : base
}

export const reviewLink = (id: string) => profileLink + '/разбор/' + encodeURIComponent(id)

export const solutionLink = (id: string) => profileLink + '/решение/' + encodeURIComponent(id)
