// Owner rule 2026-12-23: old domains and old product names appear nowhere a person or an AI agent reads them. Renders
// docs.gullylabs.xyz/integrate as the browser shows it (code samples and link addresses included) and reads the description the
// server puts in the page head. docs.gullylabs.xyz has no agent skill file; its llms files come from the registry.
//   npm run test:integrate-names
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const OLD = /gully[ _-]?(?:id|pay|rpc|chain|multisig|ai|ads|studio)(?![a-z])|gully(?:id|pay|rpc|chain|multisig|ai|studio)\.xyz|holdermaps/gi
const old = (t) => [...t.matchAll(OLD)].map((m) => t.slice(Math.max(0, m.index - 40), m.index + m[0].length + 20).replace(/\s+/g, ' '))

test('the integrate page as rendered names current products and domains only', async () => {
  const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true }, oxc: { jsx: { runtime: 'automatic' } } })
  try {
    const { IntegrateDocs } = await vite.ssrLoadModule('/src/docs/pages/IntegrateDocs.tsx')
    const { MemoryRouter } = await import('react-router')
    const html = renderToStaticMarkup(h(MemoryRouter, null, h(IntegrateDocs)))
    const text = html
      .replace(/<style\b[\s\S]*?<\/style>/g, ' ')
      .replace(/<[^>]+>/g, (t) => ` ${[...t.matchAll(/\b(?:href|title|alt|aria-label)="([^"]*)"/g)].map((m) => m[1]).join(' ')} `)
      .replace(/ {2}/g, ' ')
    assert.match(text, /tendrahq\.xyz/)
    assert.ok(text.length > 4000, `${text.length} characters rendered`)
    // a word split over highlight spans still counts: read the text without tags too
    assert.deepEqual([...old(text), ...old(html.replace(/<[^>]+>/g, ''))], [])
  } finally {
    await vite.close()
  }
})
test('the page head the server sends says the same', () => {
  const line = fs.readFileSync(new URL('../server/seo.mjs', import.meta.url), 'utf8').split('\n').find((l) => l.includes("'/integrate': ["))
  assert.ok(line)
  assert.deepEqual(old(line), [])
})
