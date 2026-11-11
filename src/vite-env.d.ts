/// <reference types="vite/client" />

// Commit curto do build (ou undefined), injetado pelo vite.config.ts.
declare const __BUILD_VERSION__: string | null

interface ImportMetaEnv {
  // 'christmas' liga o tema de Natal, 'off' desliga; vazio = automatico pela data.
  readonly VITE_SEASONAL_THEME?: string
}
