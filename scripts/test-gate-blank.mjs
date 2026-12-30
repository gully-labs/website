// The design gate's blank rule on borderless (Gully V3) cards: a card its content fills is a card; a mostly empty one, an
// empty box and bare ground are blank, as before.  node --test scripts/test-gate-blank.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

// the rule as the gate runs it, read from the gate (which needs Playwright just to be imported)
const src = fs.readFileSync(new URL('./design/gl-gate.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const from = src.indexOf('\nfunction checkLayout(')
const rule = src.slice(from + 1, src.indexOf('\n}\n', from) + 2)

const pw = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright').catch(() => null)

test('blank rule: card, empty card, bare ground', { skip: !pw && 'Playwright is not installed here' }, async () => {
  assert.ok(from > 0 && rule.includes("rule: 'blank'"))
  const b = await (pw.chromium ?? pw.default.chromium).launch()
  try {
    const p = await b.newPage({ viewport: { width: 1000, height: 900 } })
    const blank = async (box) => {
      await p.setContent(`<body style="margin:0;background:rgb(6,8,13);color:#fff"><main><p style="margin:0">${'words '.repeat(60)}</p>${box}<p style="margin:0">${'words '.repeat(60)}</p></main></body>`)
      return (await p.evaluate(`(${rule})({ phone: false })`)).filter((f) => f.rule === 'blank').length
    }
    const card = 'height:400px;border-radius:20px;background:rgb(55,84,160)'
    assert.equal(await blank(`<div style="${card};display:flex;flex-direction:column;justify-content:space-between"><h2>Today</h2><button>Open</button></div>`), 0, 'a card with its title on top and its button at the foot')
    assert.equal(await blank(`<div style="${card}"><h2>12</h2></div>`), 1, 'one figure in a tall card: the rest is empty')
    assert.equal(await blank(`<div style="${card}"><h2>Volume</h2><div style="height:320px"></div></div>`), 1, 'a card that lost its chart and kept its heading')
    assert.equal(await blank(`<div style="${card}"></div>`), 1, 'a filled box with nothing in it')
    assert.equal(await blank('<div style="height:400px"></div>'), 1, 'bare ground')
    assert.equal(await blank('<div style="height:400px;border-radius:20px;background:rgb(6,8,13)"><h2>12</h2></div>'), 1, "a box in the page's own colour")
  } finally {
    await b.close()
  }
})
