import { readdir, readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import type { Section } from '../src/styles/sheet'

const source = new URL('../src/', import.meta.url)

function property(key: string) {
  if (key.startsWith('--')) return key
  return key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase()).replace(/^ms-/, '-ms-')
}

// Keep Next's ordinary CSS and CSS Modules imports, code splitting and minification.
// A no-op rebuild shouldn't invalidate the dev server's entire module graph.
async function update(file: URL, content: string) {
  const previous = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (content !== previous) await writeFile(file, content)
}

async function compile(file: string) {
  const { default: sections }: { default: Section[] } = await import(new URL(file, source).href)
  const output = new URL(file.replace(/\.styles\.ts$/, '.css'), source)
  const header = `/* Generated from ${basename(file)}. */\n`
  const classes = new Set<string>()
  const blocks = sections.map(({ scope, rules }) => {
    const css = Object.entries(rules).map(([selector, declarations]) => {
      for (const match of selector.matchAll(/\.([a-zA-Z_][\w-]*)/g)) classes.add(match[1])
      const body = Object.entries(declarations).map(([name, value]) => `${property(name)}: ${value};`)
      return `${selector} { ${body.join(' ')} }`
    }).join('\n')
    return scope ? `${scope} {\n${css}\n}` : css
  })
  await update(output, header + blocks.join('\n') + '\n')
  if (output.pathname.endsWith('.module.css')) {
    const keys = [...classes].sort().map(name => `  readonly '${name}': string`).join('\n')
    await update(new URL(output.href + '.d.ts'), header + `declare const styles: {\n${keys}\n}\nexport default styles\n`)
  }
}

const files = await readdir(source, { recursive: true })
await Promise.all(files.filter(file => file.endsWith('.styles.ts')).map(compile))
