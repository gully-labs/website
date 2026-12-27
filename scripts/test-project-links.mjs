// gullylabs.xyz/links: every project from the registry copy, no old name, nothing switched off, a mark file for each.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { projectLinks } from './lib/project-links.mjs'
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
const gen = read('src/data/projectLinks.generated.ts'), page = read('src/pages/Links.tsx')
const list = JSON.parse(gen.slice(gen.indexOf('Project[] = ') + 'Project[] = '.length))
const old = Object.keys(JSON.parse(read('server/data/registry-products.json')).oldNames ?? {})

test('the projects are real, each with its mark and https links; Oriden and ICEKUT are switched off', () => {
  assert.ok(list.length >= 10); assert.equal(new Set(list.map((p) => p.id)).size, list.length)
  for (const p of list) { assert.ok(fs.existsSync(new URL(`../public${p.mark}`, import.meta.url)), `${p.name}: ${p.mark}`); assert.ok(p.line); assert.ok(p.links.some((l) => l.kind === 'site')); for (const l of p.links) assert.match(l.url, /^https:\/\//) }
  assert.doesNotMatch(gen, /oriden|icekut/i)
})
test('no old product name on the page, and no project link typed by hand', () => {
  for (const n of old) assert.ok(!page.includes(`'${n}'`) && !gen.includes(`"${n}"`), n)
  assert.doesNotMatch(page, /Gully Pay|tendrahq\.xyz|railhaus\.xyz|morionhq\.xyz/)
})
test('the switch: on in the registry adds the project, off leaves it out', () => {
  const p = (id, discord) => ({ id, name: id, status: 'live', domains: { site: `https://${id}.xyz` }, discord })
  const board = ['swoop', 'icekut'].map((registry) => ({ registry, mark: { dark: 'x.svg' } }))
  const ids = (on) => projectLinks([p('icekut', { section: 'more', on, line: 'x' }), p('swoop', { section: 'own', line: 'x' })], board).map((x) => x.id)
  assert.deepEqual(ids(false), ['swoop']); assert.deepEqual(ids(true), ['swoop', 'icekut'])
})
