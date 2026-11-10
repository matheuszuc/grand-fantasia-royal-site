// After a deploy the old Vite chunks no longer exist. A tab still running the
// previous index.html fails to import them ("Failed to fetch dynamically imported
// module"). Reload once to pick up the new HTML; never loop.
export const PRELOAD_RELOAD_KEY = 'gf:preload-reload-at'
export const PRELOAD_RELOAD_WINDOW_MS = 60_000

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>
type PreloadErrorEvent = { preventDefault: () => void }

export type StalePreloadDeps = {
  storage: () => StorageLike
  reload: () => void
  now: () => number
}

export function handlePreloadError(event: PreloadErrorEvent, deps: StalePreloadDeps): boolean {
  const now = deps.now()
  try {
    const storage = deps.storage()
    const last = Number(storage.getItem(PRELOAD_RELOAD_KEY)) || 0
    if (last && now - last >= 0 && now - last < PRELOAD_RELOAD_WINDOW_MS) return false
    storage.setItem(PRELOAD_RELOAD_KEY, String(now))
  } catch {
    // Without storage we cannot guard against a reload loop: let the error boundary handle it.
    return false
  }
  event.preventDefault()
  deps.reload()
  return true
}

export function installStalePreloadReload() {
  window.addEventListener('vite:preloadError', (event) => {
    handlePreloadError(event, {
      storage: () => window.sessionStorage,
      reload: () => window.location.reload(),
      now: () => Date.now(),
    })
  })
}
