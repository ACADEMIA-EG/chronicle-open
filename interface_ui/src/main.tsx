import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './index.css'
import ChronicleApp from './ChronicleApp'
import { keepViewportFull } from './lib/viewport'

keepViewportFull()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ChronicleApp />
  </StrictMode>,
)
