// The messages of @GullyLabsBot that may be longer than the limits in bot-messages.mjs, each by name with its reason.
// test-bot-messages.mjs fails when a message is over without being here, and when an entry here is not needed any more.
const LIST = 'a list to pick from: each row is one thing a person chose to see'
export const EXCEPTIONS = Object.freeze({
  'hub:products': { why: `${LIST} (every product, in the registry's order)`, buttons: 24 },
  'hub:grid:*': { why: `${LIST} (12 tickers a page, and Search)`, buttons: 13 },
  'hub:search:many': { why: `${LIST} (what the search found)`, buttons: 13 },
  'hub:top': { why: `${LIST} (the ten widest gaps, and Refresh)`, buttons: 11 },
  'hub:movers': { why: `${LIST} (the biggest moves, and two choices)`, buttons: 12 },
  'hub:alerts': { why: `${LIST} (their own alerts)`, buttons: 9 },
  'hub:monitors': { why: `${LIST} (their own monitors)`, buttons: 9 },
  'hub:card': { why: 'the 24 hour line of the chart is a line of its own under the two prices', lines: 4, chars: 220 },
  'hub:alert-card': { why: 'the condition is repeated in full, so nobody deletes the wrong alert', chars: 330 },
  'hub:delivery:many': { why: 'one alert on many tokens: a line each, at most five, then a link to the rest', lines: 7, chars: 420 },
  'hub:zayden:answer': { why: 'an answer from Zayden with its sources: the person asked for it', lines: 60, chars: 4000 },
  'hub:news': { why: 'an announcement: its text is written by a person, and its last button is Stop announcements (one tap out)', lines: 60, chars: 4000, close: true },
  'team:apply:zone': { why: `${LIST} (the clocks of a country)`, buttons: 12 },
  'team:apply:help': { why: `${LIST} (what to help with; more than one can be right)`, buttons: 9 },
  'team:apply:change': { why: `${LIST} (which answer to change)`, buttons: 7 },
  'team:apply:review': { why: 'the whole application, read once before it is sent', lines: 12, chars: 900 },
  'team:apply:rules': { why: 'the rules a person agrees to: legal text is never cut short', lines: 16, chars: 2500 },
  'team:pinned': { why: "the one pinned card of the team's own group: its menu, there for everyone, so it has no Close", lines: 3, buttons: 5, close: true },
  'team:news': { why: 'an announcement a person wrote', lines: 60, chars: 4000 },
})
