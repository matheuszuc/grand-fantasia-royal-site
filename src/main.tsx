import React from 'react'
import ReactDOM from 'react-dom/client'
import 'boxicons/css/boxicons.min.css'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import AppErrorBoundary from './components/errors/AppErrorBoundary'
import { installGlobalErrorReporting } from './utils/clientErrorReporter'
import { installStalePreloadReload } from './utils/stalePreloadReload'
import './styles/theme.css'
import './styles/tokens.css'
import './styles/animations.css'
import './styles/globals.css'
import './styles/royal.css'

installGlobalErrorReporting()
installStalePreloadReload()

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </AppErrorBoundary>
  </React.StrictMode>,
)
