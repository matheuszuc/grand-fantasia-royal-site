import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Vite's SPA fallback serves index.html (200, text/html) for any GET that
// doesn't match a file on disk — including /icons/<name>.png requests made
// before `npm run icons:convert` has populated public/icons/. The browser
// then caches that HTML under the icon's URL and keeps revalidating it as
// "304 Not Modified" forever, so a real PNG placed there later never gets
// served. This plugin makes missing icons 404 instead, so they fail loudly
// and the browser never caches a false-positive response for them.
function iconsNotFoundPlugin(): Plugin {
  return {
    name: 'icons-404-on-missing-file',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.startsWith('/icons/')) {
          const filePath = resolve('public', `.${req.url.split('?')[0]}`)
          if (!existsSync(filePath)) {
            res.statusCode = 404
            res.end('Not Found')
            return
          }
        }
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), iconsNotFoundPlugin()],
})
