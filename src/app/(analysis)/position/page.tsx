import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Position analysis',
  alternates: { canonical: '/position' },
  description:
    'Analyze any chess position from a screenshot, overhead board photo, FEN, PGN, or a board you set up. BetterTile reads the board in the browser, then Stockfish finds the best moves.',
  openGraph: {
    title: 'Position analysis · BetterTile',
    description:
      'Analyze any chess position from a screenshot, overhead board photo, FEN, PGN, or a board you set up, then let Stockfish find the best moves.',
  },
}

export default function PositionPage() {
  return null
}
