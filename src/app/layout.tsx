import type { Metadata, Viewport } from 'next'
import { ScreenshotHandoff } from '../components/ScreenshotHandoff'
import '@fontsource-variable/instrument-sans/wght.css'
import './globals.css'

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f5f4f0' },
    { media: '(prefers-color-scheme: dark)', color: '#0d0d0d' },
  ],
  colorScheme: 'dark light',
}

const title = 'Chess Engine · Game review and position analysis'
const description =
  'Review Chess.com, Lichess and PGN games with Stockfish 19, or turn a board screenshot into a position with BetterTile. Free analysis in your browser.'

export const metadata: Metadata = {
  metadataBase: new URL('https://chess.advay.ca'),
  title: {
    default: title,
    template: '%s · Chess Engine',
  },
  description,
  applicationName: 'Chess Engine',
  keywords: [
    'chess',
    'chess game review',
    'Stockfish',
    'chess analysis',
    'best move',
    'move classification',
    'chess engine',
    'FEN',
    'PGN',
    'chess screenshot',
    'position analysis',
    'Chess.com',
    'Lichess',
  ],
  authors: [{ name: 'Advay Chandorkar' }],
  creator: 'Advay Chandorkar',
  openGraph: {
    type: 'website',
    siteName: 'Chess Engine',
    url: 'https://chess.advay.ca',
    title,
    description,
    locale: 'en_US',
    images: [
      {
        url: '/og.png',
        width: 1200,
        height: 630,
        alt: 'Chess Engine — game review and position analysis',
        type: 'image/png',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title,
    description,
    images: ['/og.png'],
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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `if(window.top!==window.self){try{window.top.location.replace(location.href)}catch(e){}}try{var t=localStorage.getItem('quiet-square-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`,
          }}
        />
      </head>
      <body><ScreenshotHandoff>{children}</ScreenshotHandoff></body>
    </html>
  )
}
