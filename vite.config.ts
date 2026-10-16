import { execSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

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

// Identifica o build nos reportes de erro do cliente. Sem git (ex.: tarball),
// cai para VITE_BUILD_VERSION ou fica indefinido.
function resolveBuildVersion() {
  if (process.env.VITE_BUILD_VERSION) return process.env.VITE_BUILD_VERSION.slice(0, 40)
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return undefined
  }
}

// Em dev (npm run dev) a API precisa ser o backend local: chamar producao a partir de
// uma maquina de desenvolvimento ja levou dados de teste para o site real.
function assertDevApiIsLocal(mode: string) {
  const apiUrl = loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL ?? ''
  if (/(^|\.)gfroyal\.com$/i.test(safeHostname(apiUrl))) {
    throw new Error(`VITE_API_URL aponta para producao (${apiUrl}) no modo "${mode}". Use o backend local em .env.development.`)
  }
}

function safeHostname(value: string) {
  try {
    return new URL(value).hostname
  } catch {
    return ''
  }
}

const config = {
  plugins: [react(), iconsNotFoundPlugin()],
  // Evita que o scanner de deps varra os index.html de .worktrees/ e design-preview/.
  optimizeDeps: { entries: ['index.html'] },
  server: { watch: { ignored: ['**/.worktrees/**', '**/design-preview/**'] } },
  define: {
    __BUILD_VERSION__: JSON.stringify(resolveBuildVersion() ?? null),
  },
}

export default defineConfig(({ command, mode, isPreview }) => {
  if (command === 'serve' && !isPreview) assertDevApiIsLocal(mode)
  return config
})
