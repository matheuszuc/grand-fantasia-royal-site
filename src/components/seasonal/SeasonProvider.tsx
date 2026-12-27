import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import { CHRISTMAS_LOGO, NEW_YEAR_START, ROYAL_2027_START, seasonAt, type Season } from '../../config/season'

const SeasonContext = createContext<Season>(seasonAt())
const storageKey = 'gf-royal:appearance'
const previewStorageKey = 'gf-royal:preview-season'

export const useSeason = () => useContext(SeasonContext)
export const useBrandLogo = () => useSeason() === 'christmas' ? CHRISTMAS_LOGO.src : '/assets/2027/mark.webp'

function devPreviewSeason(): Season | null {
  try {
    if (typeof window === 'undefined') return null
    const host = window.location.hostname
    if (host !== 'localhost' && host !== '127.0.0.1') return null
    const param = new URLSearchParams(window.location.search).get('preview')
    if (param === 'royal-2027' || param === 'new-year' || param === 'christmas') {
      localStorage.setItem(previewStorageKey, param)
      return param
    }
    if (param === 'reset') {
      localStorage.removeItem(previewStorageKey)
      return null
    }
    const stored = localStorage.getItem(previewStorageKey)
    if (stored === 'royal-2027' || stored === 'new-year' || stored === 'christmas') return stored
    return null
  } catch {
    return null
  }
}

function savedAppearance() {
  try {
    return localStorage.getItem(storageKey) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function updateFavicons() {
  for (const icon of document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]')) {
    icon.href = '/assets/2027/mark.webp'
    icon.type = 'image/webp'
    icon.setAttribute('sizes', 'any')
  }
}

export function SeasonProvider({ children }: { children: ReactNode }) {
  const [season, setSeason] = useState<Season>(() => devPreviewSeason() ?? seasonAt())

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.season = season

    if (season === 'royal-2027') {
      root.dataset.appearance = 'dark'
      updateFavicons()
      return
    }

    if (season === 'new-year') {
      root.dataset.appearance = savedAppearance()
      updateFavicons()
    }

    if (devPreviewSeason()) return

    const nextCutoff = season === 'christmas' ? NEW_YEAR_START : ROYAL_2027_START
    const nextSeason: Season = season === 'christmas' ? 'new-year' : 'royal-2027'

    // Recheck on wake and limit the timeout even when the cutoff is months away.
    let timer: number
    const check = () => {
      window.clearTimeout(timer)
      const remaining = nextCutoff - Date.now()
      if (remaining <= 0) setSeason(nextSeason)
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
