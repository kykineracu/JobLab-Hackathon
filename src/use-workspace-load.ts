import { useEffect, useState } from 'react'

export function useWorkspaceLoad<T>(load: () => Promise<T>, refresh = false) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    let sequence = 0
    function run() {
      const request = ++sequence
      void load().then((next) => {
        if (!active || request !== sequence) return
        setData(next)
        setError(false)
      }).catch(() => {
        if (!active || request !== sequence) return
        setData(undefined)
        setError(true)
      })
    }
    run()
    const update = () => { if (!document.hidden) run() }
    if (refresh) window.addEventListener('focus', update)
    const timer = refresh ? window.setInterval(update, 10_000) : undefined
    return () => {
      active = false
      window.removeEventListener('focus', update)
      window.clearInterval(timer)
    }
  }, [load, refresh, revision])

  return { data, error, reload: () => setRevision((value) => value + 1) }
}
