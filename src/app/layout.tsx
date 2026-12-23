import type { Metadata, Viewport } from 'next'
import { ScreenshotHandoff } from '../components/ScreenshotHandoff'
import { socialImagePath } from '../project-links'
import { themeKey } from '../styles/theme'
import '@fontsource-variable/instrument-sans/wght.css'
import './globals.css'

export const viewport: Viewport = {
  colorScheme: 'light dark',
}

const title = 'BetterTile · Game review and position analysis'
const description =
  'Review Chess.com, Lichess and PGN games with Stockfish 19, or scan a board photo or screenshot with BetterTile. Free analysis in your browser.'

const socialImage = {
  url: socialImagePath,
  width: 1200,
  height: 630,
  alt: 'BetterTile — game review and position analysis',
}

export const metadata: Metadata = {
  metadataBase: new URL('https://chess.advay.ca'),
  title: {
    default: title,
    template: '%s · BetterTile',
  },
  description,
  applicationName: 'BetterTile',
  keywords: [
    'chess',
    'chess game review',
    'Stockfish',
    'chess analysis',
    'best move',
    'move classification',
    'BetterTile',
    'FEN',
    'PGN',
    'chess screenshot',
    'chess board photo',
    'position analysis',
    'Chess.com',
    'Lichess',
  ],
  authors: [{ name: 'Advay Chandorkar' }],
  creator: 'Advay Chandorkar',
  openGraph: {
    type: 'website',
    siteName: 'BetterTile',
    url: 'https://chess.advay.ca',
    title,
    description,
    locale: 'en_US',
    images: [{ ...socialImage, type: 'image/png' }],
  },
  twitter: {
    card: 'summary_large_image',
    title,
    description,
    images: [socialImage],
  },
  icons: {
    icon: [
      { url: '/mark.svg', type: 'image/svg+xml' },
      { url: '/icon-32.png', sizes: '32x32', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  manifest: '/manifest.webmanifest',
}

// Runs inline before the first paint. Keep the function self-contained so it
// doesn't depend on the application bundle or close over server values.
function initializePage(key: string) {
  try {
    if (window.top && window.top !== window.self) window.top.location.replace(location.href)
  } catch { /* The parent frame may block navigation. */ }
  try {
    const theme = localStorage.getItem(key) || localStorage.getItem('quiet-square-theme')
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
  } catch { /* Keep the default theme when storage is unavailable. */ }
}

const startup = `(${initializePage.toString()})(${JSON.stringify(themeKey)})`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: startup }} />
      </head>
      <body><ScreenshotHandoff>{children}</ScreenshotHandoff></body>
    </html>
  )
}
