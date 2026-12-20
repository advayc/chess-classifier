import type { Properties } from 'csstype'

// Lengths include their units. Only unitless properties and zero take numbers.
export type Declarations = {
  [K in keyof Properties]: Properties[K] | `${string} !important`
} & { [name: `--${string}`]: string | number }

type Rules = Record<string, Declarations>
export interface Section {
  scope?: `@media ${string}` | `@container ${string}` | `@keyframes ${string}`
  rules: Rules
}

// Sections stay in source order, including selectors that recur after a query.
export const rules = (rules: Rules): Section => ({ rules })
export const media = (query: string, rules: Rules): Section => ({ scope: `@media ${query}`, rules })
export const container = (query: string, rules: Rules): Section => ({ scope: `@container ${query}`, rules })
export const keyframes = (name: string, rules: Rules): Section => ({ scope: `@keyframes ${name}`, rules })
