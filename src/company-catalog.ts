import companyCases from './company-cases.json'
import type { Case } from './contracts'

const assets = new Map(companyCases.map(({ slug, companyId, logo, banner, industry }) => [
  slug, { companyId, logo, banner, industry },
]))

function image(name: string) {
  return import.meta.env.BASE_URL + 'images/companies/' + name + '.webp'
}

export function companyCaseBrand(jobCase: Pick<Case, 'slug' | 'companyId' | 'sourceKind'>) {
  const brand = assets.get(jobCase.slug)
  if (!brand || jobCase.sourceKind !== 'company' || brand.companyId !== jobCase.companyId) return undefined
  return { logo: image(brand.logo), banner: image(brand.banner), industry: brand.industry }
}

export const companyCatalog: Case[] = companyCases.map((item) => ({
  id: item.id,
  slug: item.slug,
  title: item.title,
  companyName: item.companyName,
  companyId: item.companyId,
  role: item.role,
  durationMinutes: item.durationMinutes,
  brief: item.brief,
  expectedResult: item.expectedResult,
  materials: item.materials.map(({ id, title, content, format }) => ({
    id, title, content, ...(format === 'code' && { format: 'code' }),
  })),
  answerFormat: { kind: item.answerFormat.kind === 'unit-economics' ? 'unit-economics' : 'text', instructions: item.answerFormat.instructions },
  sourceKind: 'company',
  acceptingSubmissions: true,
}))
