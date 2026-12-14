/** Site navigation (single source for header and footer). By Dr. Saad Islam */
export interface NavItem {
  to: string
  label: string
}

/** Primary navigation, in header order (one line of plain links). */
export const NAV_ITEMS: NavItem[] = [
  { to: '/analyze', label: 'Analyze' },
  { to: '/how-it-works', label: 'How it works' },
  { to: '/conditions', label: 'Conditions' },
  { to: '/models', label: 'Models' },
  { to: '/privacy', label: 'Privacy' },
  { to: '/disclaimer', label: 'Disclaimer' },
  { to: '/about', label: 'About' },
]

/** Footer links, in order (the footer shows them as one flat list). */
export const FOOTER_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Use OpthaAI',
    items: [
      { to: '/analyze', label: 'Analyze an image' },
      { to: '/how-it-works', label: 'How it works' },
      { to: '/models', label: 'Models and accuracy' },
    ],
  },
  {
    title: 'Learn',
    items: [
      { to: '/conditions', label: 'Eye conditions guide' },
      { to: '/about', label: 'About OpthaAI' },
    ],
  },
  {
    title: 'Legal',
    items: [
      { to: '/privacy', label: 'Privacy' },
      { to: '/disclaimer', label: 'Terms and medical disclaimer' },
    ],
  },
]
