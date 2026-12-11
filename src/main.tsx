import '@fontsource-variable/manrope'
import '@fontsource-variable/onest'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { PilotApp } from './PilotApp'
import { LandingPage } from './LandingPage'
import { getSupabaseConnection } from './supabase'
import { animateButtonClick } from './button-glass'
import { catalogLink, companyWorksLink, dashboardLink, profileLink, publicResumeLink } from './urls'
import './styles.css'

const container = document.getElementById('root')
if (!container) throw new Error('Missing JobLab root element')

const connection = getSupabaseConnection()
const root = createRoot(container)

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

  if (landing) {
    root.render(<LandingPage canSignIn={connection.mode === 'supabase'} />)
  } else if (connection.mode === 'supabase') {
    root.render(<PilotApp client={connection.client} />)
  } else if (connection.mode === 'demo') {
    root.render(<App />)
  } else {
    root.render(<main className="main-content"><p role="alert">Проверьте URL и публичный ключ Supabase в настройках JobLab.</p></main>)
  }
}

renderRoute()
window.addEventListener('hashchange', renderRoute)
import.meta.hot?.dispose(() => window.removeEventListener('hashchange', renderRoute))
