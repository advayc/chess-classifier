import styles from './Landing.module.css'

export function Wordmark() {
  return (
    <a href="/" className={styles.wordmark} aria-label="Chess Engine home">
      <svg aria-hidden="true" viewBox="0 0 16 16" width="32" height="32" fill="currentColor" fillRule="evenodd">
        <path d="M5 1h1v1h2V1h1v1h2v1h1v1h1v2h1v6H6v-2h1V9h1V8H6v1H4v1H2V9H1V7h1V6h1V5h1V4h1V1Zm1 3v1h1V4H6ZM5 13h9v1h1v1H4v-1h1v-1Z" />
      </svg>
      Chess Engine
    </a>
  )
}

export function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <path d={diagonal ? 'M5 19 19 5M6 5h13v13' : 'M3 12h18m-8-8 8 8-8 8'} />
    </svg>
  )
}

export function ScanIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M3 12h18" />
    </svg>
  )
}
