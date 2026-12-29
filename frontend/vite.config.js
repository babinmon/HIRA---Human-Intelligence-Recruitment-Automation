import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const FLASK = 'http://127.0.0.1:5001'

/**
 * Bypass function for SPA routes that are ALSO Flask API prefixes.
 *
 * Rule:
 *  - Browser page navigation  → Accept includes "text/html"  → serve React SPA (index.html)
 *  - Programmatic API call    → Accept is "*\/*" or "application/json"  → proxy to Flask
 *
 * This prevents raw JSON showing when a user opens the aptitude/coding
 * email link directly in a browser tab.
 */
function spaBypass(req) {
  const accept = req.headers.accept || ''
  // Browser navigations always include text/html; axios/fetch API calls do not
  if (accept.includes('text/html')) {
    return '/index.html'
  }
  // Let everything else through to Flask
  return undefined
}

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    strictPort: false,
    proxy: {
      // ── Pure API routes — always proxy to Flask ─────────────────────
      '/predict':     { target: FLASK, changeOrigin: true, secure: false },
      '/predictions': { target: FLASK, changeOrigin: true, secure: false },
      '/jobs':        { target: FLASK, changeOrigin: true, secure: false },
      '/stats':       { target: FLASK, changeOrigin: true, secure: false },
      '/health':      { target: FLASK, changeOrigin: true, secure: false },
      '/auth':        { target: FLASK, changeOrigin: true, secure: false },
      '/admin':       { target: FLASK, changeOrigin: true, secure: false },

      // ── Dual-use routes: browser → SPA, API call → Flask ────────────
      // /aptitude/:token   opens as a web page from the email link
      '/aptitude': {
        target: FLASK,
        changeOrigin: true,
        secure: false,
        bypass: spaBypass,
      },

      // /coding/:sessionId  opens as a web page from the coding invite email
      '/coding': {
        target: FLASK,
        changeOrigin: true,
        secure: false,
        bypass: spaBypass,
      },

      // /technical/:token  opens as a web page from the technical interview email
      '/technical': {
        target: FLASK,
        changeOrigin: true,
        secure: false,
        bypass: spaBypass,
      },

      // /hr/:token opens as a web page from the hr interview email
      '/hr': {
        target: FLASK,
        changeOrigin: true,
        secure: false,
        bypass: spaBypass,
      },

      // ── Aptitude FastAPI backend (port 8000) ─────────────────────────
      '/apt-api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        secure: false,
        rewrite: (path) => path.replace(/^\/apt-api/, ''),
      },
    },
  },
})
