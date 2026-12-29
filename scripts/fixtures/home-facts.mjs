// The facts of the home page from recorded answers (labs-stats/facts.json, read 2026-12-29), for tests that draw the page.
import fs from 'node:fs'
import { factsOf } from '../../server/facts.mjs'
import { PRODUCTS, SOURCES } from '../../server/labs-stats.mjs'
const FX = JSON.parse(fs.readFileSync(new URL('./labs-stats/facts.json', import.meta.url), 'utf8'))
export const homeFacts = () => factsOf(structuredClone(FX), PRODUCTS, (k) => SOURCES[k](), FX.readAt.rhChains)
