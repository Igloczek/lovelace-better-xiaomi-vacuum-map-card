# Oxc toolchain, Node 26 and Lit 3

Recorded: 2026-11-14.

#41 replaced Rollup, Babel, ESLint and Prettier with Rolldown, oxlint and oxfmt, pinned Node 26 and moved to Lit 3, Vitest 5 and TypeScript 7 (type checker only). `useDefineForClassFields: false` is required, or class fields shadow Lit's reactive accessors and the card never re-renders. oxfmt runs with `embeddedLanguageFormatting: off` so Lit template whitespace is never rewritten. Playwright stays pinned to the version of the visual-test Docker image.

Sources: [PR #41](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/41).
