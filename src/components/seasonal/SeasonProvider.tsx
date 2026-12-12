import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import { CHRISTMAS_LOGO, NEW_YEAR_START, seasonAt } from '../../config/season'

const SeasonContext = createContext(seasonAt())
const storageKey = 'gf-royal:appearance'

export const useSeason = () => useContext(SeasonContext)
export const useBrandLogo = () => useSeason() === 'christmas' ? CHRISTMAS_LOGO.src : '/assets/2027/mark.webp'

function savedAppearance() {
  try {
    return localStorage.getItem(storageKey) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export function SeasonProvider({ children }: { children: ReactNode }) {
  const [season, setSeason] = useState(() => seasonAt())

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.season = season
    if (season === 'new-year') {
      root.dataset.appearance = savedAppearance()
      for (const icon of document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]')) {
        icon.href = '/assets/2027/mark.webp'
        icon.type = 'image/webp'
        icon.setAttribute('sizes', 'any')
      }
      return
    }

    // Recheck on wake and limit the timeout even when the cutoff is months away.
    let timer: number
    const check = () => {
      window.clearTimeout(timer)
      const remaining = NEW_YEAR_START - Date.now()
      if (remaining <= 0) setSeason('new-year')
      else timer = window.setTimeout(check, Math.min(remaining, 86400000))
    }
    check()
    window.addEventListener('pageshow', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pageshow', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [season])

  return <SeasonContext.Provider value={season}>{children}</SeasonContext.Provider>
}

export function AppearanceButton({ darkLabel, lightLabel }: { darkLabel: string; lightLabel: string }) {
  const [mode, setMode] = useState(savedAppearance)
  const dark = mode === 'dark'
  const label = dark ? lightLabel : darkLabel
  function toggle() {
    const next = dark ? 'light' : 'dark'
    document.documentElement.dataset.appearance = next
    setMode(next)
    try {
      localStorage.setItem(storageKey, next)
    } catch {
      // The selected mode still works without persistent storage.
    }
  }
  return (
    <button type="button" className="ny-mode" title={label} aria-label={label} onClick={toggle}>
      <i className={dark ? 'bx bx-sun' : 'bx bx-moon'} aria-hidden="true" />
    </button>
  )
}
