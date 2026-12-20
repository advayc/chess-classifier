import { Wordmark } from './landing/Marks'
import { ThemeToggle } from './ThemeToggle'

export function ArticleHeader() {
  return (
    <header className="article-header">
      <Wordmark />
      <a href="/review">Review</a>
      <a href="/position">Position</a>
      <ThemeToggle />
    </header>
  )
}
