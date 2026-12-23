import type { NextConfig } from 'next'

const isolation = [
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
]

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async redirects() {
    return [
      { source: '/legacy.html', destination: '/position', permanent: true },
      { source: '/og.png', destination: '/bettertile-social-72d4134.png', permanent: true },
      { source: '/landing/blurred.jpg', destination: '/landing/blurred.webp', permanent: true },
      { source: '/third-party-notices.txt', destination: '/runtime/third-party-notices.txt', permanent: true },
    ]
  },
  async headers() {
    return [
      { source: '/:path*', headers: isolation },
      {
        source: '/:folder(landing|themes)/:asset*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=86400' }],
      },
      {
        // Keep both the engine worker and its binary in the browser cache.
        source: '/runtime/:file(.*\\.(?:wasm|onnx)|stockfish-19-lite(?:-single)?\\.js)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=2592000, stale-while-revalidate=86400' }],
      },
    ]
  },
  turbopack: {
    // Keep ONNX Runtime's wasm out of the bundle. The vision worker loads it from /runtime.
    resolveAlias: {
      'onnxruntime-web/wasm': 'onnxruntime-web/dist/ort.wasm.min.mjs',
    },
  },
}

export default config
