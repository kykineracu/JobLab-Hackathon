import '@fontsource-variable/manrope'
import { createRoot } from 'react-dom/client'
import { getSupabaseConfig } from './supabase-config'
import { animateButtonClick } from './button-glass'
import { catalogLink, companyWorksLink, dashboardLink, getHashSection, profileLink, publicResumeLink } from './urls'
import './styles.css'

const container = document.getElementById('root')
if (!container) throw new Error('Missing JobLab root element')

const config = getSupabaseConfig()
const root = createRoot(container)

document.addEventListener('click', animateButtonClick, { capture: true })
import.meta.hot?.dispose(() => document.removeEventListener('click', animateButtonClick, true))

const base = import.meta.env.BASE_URL
const appSections = new Set([catalogLink, companyWorksLink, dashboardLink, profileLink, publicResumeLink, '#main-content'])
const appTitle = document.title
let showingLanding: boolean | undefined
let preconnected = false

async function renderRoute() {
  const { hash, pathname, search } = window.location
  const section = getHashSection(hash)

  const landing = pathname.replace(/\/$/, '') === base + 'landing'
    || (pathname === base && !appSections.has(section) && new URLSearchParams(search).get('login') !== '1')
  if (showingLanding === landing) return
  showingLanding = landing
  document.title = landing ? 'JobLab — рабочие кейсы для студентов' : appTitle

  if (!landing && config.mode === 'supabase' && !preconnected) {
    preconnected = true
    const link = document.createElement('link')
    link.rel = 'preconnect'
    link.href = new URL(config.url).origin
    link.crossOrigin = 'anonymous'
    document.head.append(link)
  }

  try {
    if (landing) {
      const { LandingPage } = await import('./LandingPage')
      if (showingLanding) root.render(<LandingPage canSignIn={config.mode === 'supabase'} />)
    } else {
      const { WorkspaceApp } = await import('./PilotApp')
      if (!showingLanding) root.render(<WorkspaceApp />)
    }
  } catch {
    if (showingLanding !== landing) return
    root.render(<div className="main-content" role="alert">
      <p>Не удалось загрузить страницу.</p>
      <button type="button" onClick={() => window.location.reload()}>Обновить страницу</button>
    </div>)
  }
}

function navigate() { void renderRoute() }
navigate()
window.addEventListener('hashchange', navigate)
import.meta.hot?.dispose(() => window.removeEventListener('hashchange', navigate))
