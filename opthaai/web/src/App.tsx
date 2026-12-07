/**
 * Router: every route of the site, rendered inside the shared Layout.
 * By Dr. Saad Islam
 */
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Layout } from './components/layout/Layout.tsx'
import { ManifestProvider } from './lib/manifest.ts'
import About from './pages/About.tsx'
import Analyze from './pages/Analyze.tsx'
import Conditions from './pages/Conditions.tsx'
import Disclaimer from './pages/Disclaimer.tsx'
import Home from './pages/Home.tsx'
import HowItWorks from './pages/HowItWorks.tsx'
import Models from './pages/Models.tsx'
import NotFound from './pages/NotFound.tsx'
import Privacy from './pages/Privacy.tsx'

/** Route table (also used by tests and the sitemap). */
export const ROUTES = [
  '/',
  '/analyze',
  '/how-it-works',
  '/models',
  '/conditions',
  '/privacy',
  '/disclaimer',
  '/about',
] as const

export default function App() {
  return (
    <ManifestProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="analyze" element={<Analyze />} />
            <Route path="how-it-works" element={<HowItWorks />} />
            <Route path="models" element={<Models />} />
            <Route path="conditions" element={<Conditions />} />
            <Route path="privacy" element={<Privacy />} />
            <Route path="disclaimer" element={<Disclaimer />} />
            <Route path="about" element={<About />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ManifestProvider>
  )
}
