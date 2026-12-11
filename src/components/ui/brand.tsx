import { Moon, Sun } from 'lucide-react'
import { toggleTheme, useTheme } from '@/theme'

export function BrandImage({ alt = 'JobLab' }: { alt?: string }) {
  const theme = useTheme()
  return <img src={import.meta.env.BASE_URL + 'images/joblab-icon-' + theme + '.svg'} width={24} height={24} alt={alt} />
}

export function Brand({ href }: { href: string }) {
  return <a href={href} className="brand" aria-label="JobLab — на главную">
    <BrandImage />
  </a>
}

export function ThemeToggle() {
  const dark = useTheme() === 'dark'
  const label = dark ? 'Включить светлую тему' : 'Включить тёмную тему'
  return <button className="theme-toggle" type="button" title={label} aria-label={label} onClick={toggleTheme}>
    {dark ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}
  </button>
}
