import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Game review',
  description: 'Import a game from Chess.com, Lichess or a PGN file and review every move with Stockfish 19 in your browser.',
  alternates: { canonical: '/review' },
}

export default function ReviewPage() {
  return null
}
