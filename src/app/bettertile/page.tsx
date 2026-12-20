import type { Metadata } from 'next'
import { metadata as siteMetadata } from '../layout'
import HomePage from '../page'

export const metadata: Metadata = {
  alternates: { canonical: '/bettertile' },
  openGraph: { ...siteMetadata.openGraph, url: '/bettertile' },
}

export default HomePage
