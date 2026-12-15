import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { startPwa } from './lib/pwa'
import './style.css'

const root = document.getElementById('root')

if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

/* Registers the service worker and starts watching the network, after the
   first paint so it never delays the page. */
startPwa()
