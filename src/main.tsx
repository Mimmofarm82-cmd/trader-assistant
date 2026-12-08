import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { lingua } from './lib/lingua'
import { registerSW } from 'virtual:pwa-register'

// App installabile: quando esce una versione nuova la pagina si ricarica da sola,
// così nessuno resta con la versione vecchia salvata nel telefono o nel browser.
// Una scheda lasciata aperta per ore controlla anche da sola, ogni 30 minuti, se è uscita una versione nuova
registerSW({
  immediate: true,
  onRegisteredSW(_url, registrazione) {
    if (registrazione) setInterval(() => registrazione.update().catch(() => {}), 30 * 60_000)
  },
})

document.documentElement.lang = lingua

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
