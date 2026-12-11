import '@fontsource-variable/onest'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { App, type DraftAccess } from './App'
import { Button } from './components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './components/ui/dialog'
import { loadDashboardData } from './dashboard-data'
import { createJobLabSource, getSupabaseConnection, type JobLabSupabase } from './supabase'
import { catalogLink, companyWorksLink, dashboardLink, getHashSection } from './urls'

const connection = getSupabaseConnection()

export function WorkspaceApp() {
  if (connection.mode === 'supabase') return <PilotApp client={connection.client} />
  if (connection.mode === 'demo') return <App />
  return <main className="main-content"><p role="alert">Проверьте URL и публичный ключ Supabase в настройках JobLab.</p></main>
}

function Login({ client }: { client: JobLabSupabase }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setError('')
    setPending(true)

    try {
      const { error } = await client.auth.signInWithPassword({
        email: String(fields.get('email')).trim(),
        password: String(fields.get('password')),
      })
      if (error) {
        setError(error.code === 'invalid_credentials'
          ? 'Проверьте почту и пароль.'
          : 'Не удалось войти. Попробуйте ещё раз.')
      }
    } catch {
      setError('Не удалось войти. Попробуйте ещё раз.')
    } finally {
      setPending(false)
    }
  }

  return <Dialog defaultOpen={new URLSearchParams(window.location.search).get('login') === '1'} onOpenChange={(open) => { if (open) setError('') }}>
    <DialogTrigger asChild><Button variant="outline">Войти</Button></DialogTrigger>
    <DialogContent showCloseButton={false} className="login-dialog">
      <DialogTitle>Войти в JobLab</DialogTitle>
      <DialogDescription>Используйте почту и пароль пилотного аккаунта.</DialogDescription>
      <form className="login-form" onSubmit={signIn} aria-busy={pending}>
        <label>Почта<input type="email" name="email" autoComplete="username" required readOnly={pending} /></label>
        <label>Пароль<input type="password" name="password" autoComplete="current-password" required readOnly={pending} /></label>
        {error && <p role="alert">{error}</p>}
        <div className="answer-actions">
          <Button type="submit" disabled={pending}>{pending ? 'Входим…' : 'Войти'}</Button>
          <DialogClose asChild><Button type="button" variant="outline">Закрыть</Button></DialogClose>
        </div>
      </form>
    </DialogContent>
  </Dialog>
}

function Logout({ client }: { client: JobLabSupabase }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)

  async function signOut() {
    setPending(true)
    setError(false)
    try {
      const { error } = await client.auth.signOut({ scope: 'local' })
      if (error) setError(true)
    } catch {
      setError(true)
    } finally {
      setPending(false)
    }
  }

  return <div className="account-control">
    {error && <span role="alert">Не удалось выйти. Попробуйте ещё раз.</span>}
    <Button variant="outline" disabled={pending} onClick={signOut}>{pending ? 'Выходим…' : 'Выйти'}</Button>
  </div>
}

function PilotWorkspace({ client, userId }: { client: JobLabSupabase; userId: string | null }) {
  const [source] = useState(() => createJobLabSource(client, userId))
  const [draftAccess, setDraftAccess] = useState<DraftAccess>(userId ? 'loading' : 'guest')

  useEffect(() => {
    if (!userId) return
    let active = true
    const section = getHashSection(window.location.hash)
    if (section === dashboardLink) void loadDashboardData(source).catch(() => {})
    if (section === companyWorksLink) void import('./Company').catch(() => {})
    void source.getProfileRole().then((role) => {
      if (!active) return
      if (role === 'company' && getHashSection(window.location.hash) !== catalogLink) {
        void source.listCompanyWorkspaces().catch(() => {})
      }
      if (role === 'student' && window.location.hash && getHashSection(window.location.hash) === catalogLink
        && !window.location.hash.includes('/')) {
        void loadDashboardData(source).catch(() => {})
      }
      setDraftAccess(role ?? 'unassigned')
    }).catch(() => {
      if (active) setDraftAccess('error')
    })
    return () => { active = false }
  }, [source, userId])

  return <App
    source={source}
    draftAccess={draftAccess}
    accountControl={userId ? <Logout client={client} /> : <Login client={client} />}
  />
}

export function PilotApp({ client }: { client: JobLabSupabase }) {
  const [userId, setUserId] = useState<string | null>()

  useEffect(() => {
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null)
    })
    return () => subscription.unsubscribe()
  }, [client])

  if (userId === undefined) return <p className="main-content" role="status">Восстанавливаем сессию…</p>

  return <PilotWorkspace key={userId ?? 'guest'} client={client} userId={userId} />
}
