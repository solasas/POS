import { useEffect, useState } from 'react'

export type ThemePreference = 'light' | 'dark' | 'system'

const KEY = 'stockora.theme'
const media = () => window.matchMedia('(prefers-color-scheme: dark)')

export function storedTheme(): ThemePreference {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

/** Sets data-theme on <html>; the dark palette in index.css keys off it. */
export function applyTheme(preference: ThemePreference): void {
  const dark = preference === 'dark' || (preference === 'system' && media().matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

/** The saved preference plus a setter; "system" follows the OS setting live. */
export function useTheme(): [ThemePreference, (next: ThemePreference) => void] {
  const [preference, setPreference] = useState<ThemePreference>(storedTheme)

  useEffect(() => {
    applyTheme(preference)
    if (preference !== 'system') return
    const query = media()
    const onChange = () => applyTheme('system')
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [preference])

  const update = (next: ThemePreference) => {
    try {
      if (next === 'system') localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, next)
    } catch {
      // storage unavailable (private mode): the choice still applies for this session
    }
    setPreference(next)
  }
  return [preference, update]
}
