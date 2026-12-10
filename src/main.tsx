import { createRoot } from 'react-dom/client'
import { App } from './App'
import { demoCase, demoReader, demoSubmission } from './demo-data'
import { loadWorkspace } from './workspace'
import './styles.css'

const container = document.getElementById('root')

if (!container) {
  throw new Error('Missing JobLab root element')
}

const root = createRoot(container)

root.render(<App state={{ kind: 'loading' }} />)

void loadWorkspace(demoReader, demoCase.slug, demoSubmission.id)
  .then((workspace) => {
    root.render(<App state={workspace ? { kind: 'loaded', workspace } : { kind: 'missing' }} />)
  })
  .catch(() => {
    root.render(<App state={{ kind: 'error' }} />)
  })
