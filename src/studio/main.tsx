import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ensureFonts } from '../render/fonts.ts'
import { App } from './App.tsx'
import { store } from './store.ts'
import './styles.css'

void ensureFonts().then((ok) => store.set({ fontsReady: true, ...(ok ? {} : { announcement: 'Typefaces took too long to load; text may use a fallback font.' }) }))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
