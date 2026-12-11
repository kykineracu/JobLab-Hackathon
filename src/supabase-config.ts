export function getSupabaseConfig() {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim()
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
  const prefix = 'sb_publishable_'

  if (!url && !key) return { mode: 'demo' } as const
  if (url && /^https?:\/\//i.test(url) && URL.canParse(url)
    && key?.startsWith(prefix) && key.length > prefix.length) {
    return { mode: 'supabase', url, key } as const
  }
  return { mode: 'invalid' } as const
}
