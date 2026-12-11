import '@fontsource-variable/manrope'
import '@fontsource-variable/onest'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { PilotApp } from './PilotApp'
import { LandingPage } from './LandingPage'
import { getSupabaseConnection } from './supabase'
import { animateButtonClick } from './button-glass'
import './styles.css'

const container = document.getElementById('root')
if (!container) throw new Error('Missing JobLab root element')

const connection = getSupabaseConnection()
const root = createRoot(container)

document.addEventListener('click', animateButtonClick, { capture: true })
import.meta.hot?.dispose(() => document.removeEventListener('click', animateButtonClick, true))

if (window.location.pathname.replace(/\/$/, '') === import.meta.env.BASE_URL + 'landing') {
  document.title = 'JobLab — рабочие кейсы для студентов'
  root.render(<LandingPage canSignIn={connection.mode === 'supabase'} />)
} else if (connection.mode === 'supabase') {
  root.render(<PilotApp client={connection.client} />)
} else if (connection.mode === 'demo') {
  root.render(<App />)
} else {
  root.render(<main className="main-content"><p role="alert">Проверьте URL и публичный ключ Supabase в настройках JobLab.</p></main>)
}
