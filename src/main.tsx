import '@fontsource-variable/golos-text'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

const container = document.getElementById('root')
if (!container) throw new Error('Missing JobLab root element')

createRoot(container).render(<App />)
