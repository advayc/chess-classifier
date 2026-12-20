import styles from './AsciiKnight.module.css'
import { fullKnight, smallKnight } from './knight-glyphs'

function engraving(glyphs: string) {
  return glyphs.split('\n').map((row, index) => {
    const [ink, mane] = row.split('|')
    return (
      <span key={index} style={{ animationDelay: index * 16 + 'ms' }}>
        {ink}{mane && <span>{mane}</span>}
      </span>
    )
  })
}

export function AsciiKnight({ className }: { className?: string }) {
  return (
    <div className={[styles.knight, className].filter(Boolean).join(' ')} aria-hidden="true">
      <pre className={styles.full}>{engraving(fullKnight)}</pre>
      <pre className={styles.small}>{engraving(smallKnight)}</pre>
    </div>
  )
}
