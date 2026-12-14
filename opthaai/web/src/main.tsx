/**
 * Entry point. The two typefaces are self-hosted from npm (Fontsource) and
 * bundled by Vite: Literata for reading text (variable, with the optical size
 * axis) and Atkinson Hyperlegible Next for numbers and controls.
 * By Dr. Saad Islam
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/literata/opsz.css'
import '@fontsource-variable/literata/opsz-italic.css'
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css'
import '@fontsource-variable/atkinson-hyperlegible-next/wght-italic.css'
import './index.css'
import App from './App.tsx'

const root = document.getElementById('root')
if (!root) throw new Error('Root element #root not found')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
