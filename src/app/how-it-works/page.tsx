import type { Metadata } from 'next'
import { HowItWorks } from '../../components/how-it-works/HowItWorks'

export const metadata: Metadata = {
  title: 'How it works',
  description:
    'How BetterTile reads a chess screenshot: board detection, 32×32 tiles, the convolutional stack, and softmax labels — with math and an interactive inspection bench.',
  openGraph: {
    title: 'How it works · Chess Engine',
    description:
      'An interactive walkthrough of BetterTile, the convolutional network that labels chessboard screenshots.',
  },
}

export default function HowItWorksPage() {
  return <HowItWorks />
}
