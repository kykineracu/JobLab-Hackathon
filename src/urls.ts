export const catalogLink = '#кейсы'
export const dashboardLink = '#дашборд'
export const profileLink = '#профиль'
export const companyWorksLink = '#работы'

export function caseLink(slug: string, reviewId?: string) {
  const base = catalogLink + '/' + encodeURIComponent(slug)
  return reviewId ? base + '/review/' + encodeURIComponent(reviewId) : base
}

export const reviewLink = (id: string) => profileLink + '/разбор/' + encodeURIComponent(id)

export const solutionLink = (id: string) => profileLink + '/решение/' + encodeURIComponent(id)

export const studentWorksLink = profileLink + '/работы'
export const studentInvitationsLink = profileLink + '/приглашения'
export const publicResumeLink = '#резюме'

export function companyLink(section = '', companyId?: string) {
  return companyWorksLink + (section ? '/' + section : '') + (companyId ? '/' + companyId : '')
}

export function companyCaseLink(companyId: string, caseId: string, action?: string) {
  return companyLink('кейсы', companyId) + '/' + caseId + (action ? '/' + action : '')
}

export function candidateLink(companyId: string, studentId: string) {
  return companyLink('кандидаты', companyId) + '/' + studentId
}
