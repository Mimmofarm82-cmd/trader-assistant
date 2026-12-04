import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { lingua } from './lib/lingua'
import { registerSW } from 'virtual:pwa-register'

// App installabile: quando esce una versione nuova la pagina si ricarica da sola,
// così nessuno resta con la versione vecchia salvata nel telefono o nel browser.
registerSW({ immediate: true })

document.documentElement.lang = lingua

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
