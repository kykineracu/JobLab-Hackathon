import '@fontsource-variable/manrope'
import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { getSupabaseConfig } from './supabase-config'
import { animateButtonClick } from './button-glass'
import { catalogLink, companyWorksLink, dashboardLink, profileLink, publicResumeLink } from './urls'
import './styles.css'

const container = document.getElementById('root')
if (!container) throw new Error('Missing JobLab root element')

const config = getSupabaseConfig()
const root = createRoot(container)
const LandingPage = lazy(() => import('./LandingPage').then(({ LandingPage }) => ({ default: LandingPage })))
const WorkspaceApp = lazy(() => import('./PilotApp').then(({ WorkspaceApp }) => ({ default: WorkspaceApp })))

document.addEventListener('click', animateButtonClick, { capture: true })
import.meta.hot?.dispose(() => document.removeEventListener('click', animateButtonClick, true))

const base = import.meta.env.BASE_URL
const appSections = new Set([catalogLink, companyWorksLink, dashboardLink, profileLink, publicResumeLink, '#main-content'])
const appTitle = document.title
let showingLanding: boolean | undefined

function renderRoute() {
  const { hash, pathname, search } = window.location
  const section = hash.split('/')[0]
  let decodedSection = section
  try { decodedSection = decodeURI(section) } catch { /* Keep the raw hash if decoding fails. */ }

  const landing = pathname.replace(/\/$/, '') === base + 'landing'
    || (pathname === base && !appSections.has(decodedSection) && new URLSearchParams(search).get('login') !== '1')
  if (showingLanding === landing) return
  showingLanding = landing
  document.title = landing ? 'JobLab — рабочие кейсы для студентов' : appTitle

  root.render(
    <Suspense fallback={<p className="main-content" role="status">Загружаем JobLab…</p>}>
      {landing ? <LandingPage canSignIn={config.mode === 'supabase'} /> : <WorkspaceApp />}
    </Suspense>,
  )
}

renderRoute()
window.addEventListener('hashchange', renderRoute)
import.meta.hot?.dispose(() => window.removeEventListener('hashchange', renderRoute))
