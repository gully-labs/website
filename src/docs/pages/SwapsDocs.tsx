import { LivePulse } from '../../components/tracker/LivePulse'
import { feeText, solanaFeeText } from '../../components/swap/swapConfig'
import type { ReactNode } from 'react'
import { ChainLogo } from '../../components/logos/ChainLogo'
import { IntegrationLogo } from '../../components/logos/IntegrationLogo'
import { CodeBlock } from '../CodeBlock'
import { C, Callout, DocLink, DocPage, Ext, Fields, List, P, Section } from '../DocPage'
import { PoolDepth } from '../ProductCharts'

const sections = [
  { id: 'what', title: 'Swaps on stock pages' },
  { id: 'depth', title: 'Pool depth now' },
  { id: 'gates', title: 'Before a swap is shown' },
  { id: 'routing', title: 'Routed by RouterHouse' },
  { id: 'fees', title: 'Fees' },
  { id: 'custody', title: 'What we never do' },
]

const Chip = ({ logo, children }: { logo: ReactNode; children: ReactNode }) => (
  <span className="inline-flex items-center gap-1 align-middle whitespace-nowrap">
    {logo}
    {children}
  </span>
)
const RH = (
  <Chip logo={<IntegrationLogo id="routerhouse" name="RouterHouse" size={14} decorative />}>RouterHouse</Chip>
)
const DEXSCREENER = (
  <Chip logo={<IntegrationLogo id="dexscreener" name="DexScreener" size={14} decorative />}>DexScreener</Chip>
)
const CHAIN = (key: string, name: string) => (
  <Chip logo={<ChainLogo chain={key} size={14} decorative />}>{name}</Chip>
)
const ROBINHOOD = CHAIN('robinhood', 'Robinhood Chain')
const BNB = CHAIN('bsc', 'BNB Chain')
const SOLANA = CHAIN('solana', 'Solana')

const GEO = `curl https://api.gullylabs.xyz/api/geo
# { "country": "DE", "allowed": true, "reason": "ok" }`

const ORDER = `curl "https://api.routerhouse.xyz/v1/quote?chainId=4663&inputToken=0x0000000000000000000000000000000000000000&outputToken=<stock token>&amount=10000000000000000"
# { "inAmount", "outAmount", "minOutAmount", "priceImpactBps", "route", "venues",
#   "routerFee", "platformFee", "fairPrice": { "verdict", "text" }, "expiresAt" }
# /v1/order with &taker=<your wallet> adds exact-amount "approvals" and a simulated "transaction".`

export function SwapsDocs() {
  return (
    <DocPage
      slug="swaps"
      eyebrow="PRODUCTS · SWAPS"
      title="Swaps"
      description="How swaps work on Gully Labs stock pages: every swap is routed by RouterHouse on Robinhood Chain, BNB Chain and Solana, with its fair-price check, the region check (GET /api/geo), fees, and why your wallet signs everything."
      lead="Each stock page can swap into or out of its token, right beside the gap. RouterHouse routes every swap and checks the price against the stock’s reference first; your own wallet signs every transaction."
      sections={sections}
    >
      <Section id="what" title="Swaps on stock pages">
        <P>
          Open a token from the <Ext href="https://gullylabs.xyz/tracker">tracker</Ext> and its page has a swap card. On {ROBINHOOD} and {BNB} it pays with the chain’s native coin (ETH or BNB); on {SOLANA} it buys or sells the xStock with SOL or
          USDC. {RH} routes all of them. The card sits next to the live gap so you can see the fair price before you trade.
        </P>
        <P>Swaps are executed by third-party exchanges. The token is issued by a third party that can pause, block or change it; it tracks the stock but is not the share itself.</P>
      </Section>

      <Section id="depth" title="Pool depth now">
        <P>
          How deep each token’s deepest pool is right now, from the tracker (the same pool its onchain price is read from). A shallow pool means more price impact on a swap. A token whose pool could not be read is counted, never drawn as zero.
        </P>
        <LivePulse source="/api/tracker" every="60 s">
          <PoolDepth />
        </LivePulse>
      </Section>

      <Section id="gates" title="Before a swap is shown">
        <P>Three checks run before any swap code is even loaded:</P>
        <List>
          <li>The token is on a chain {RH} routes: {ROBINHOOD}, {BNB} or {SOLANA}.</li>
          <li>
            Your region may see it. The page asks <C>GET /api/geo</C>, which reads the country Cloudflare attaches to the request; no third-party geo service is called. The United States and comprehensively sanctioned countries (Cuba, Iran, North
            Korea, Syria) are not offered swaps. If the country cannot be told (no header, unknown, Tor), the swap is not shown; if the check itself fails, the page fails closed too.
          </li>
          <li>You tick “I understand” under a short notice. The tick is remembered in this browser only.</li>
        </List>
        <CodeBlock lang="bash" code={GEO} />
        <P>A blocked or unknown region still sees the gap, a gap alert button and the pool on {DEXSCREENER}: never a dead end. The country is a guess from the IP address, not identity.</P>
      </Section>

      <Section id="routing" title="Routed by RouterHouse">
        <P>
          The card asks {RH} (<C>api.routerhouse.xyz</C>) for a quote, comparing the exchanges on the token’s chain. Before your wallet is asked, RouterHouse builds the order with your wallet as the taker and simulates it. The card then checks it
          calls only the RouterHouse router and approves only the exact amount you sell. Nothing stays approved after the swap.
        </P>
        <P>
          Stock tokens get a fair-price check: RouterHouse compares the price with the stock’s reference (the official price while the US market is open; a perp-implied price from Cairn while it is closed) and refuses to build an order
          outside its band. The quote shows the verdict in plain words.
        </P>
        <CodeBlock lang="bash" code={ORDER} />
        <P>
          More on Solana coverage: <DocLink to="solana">Solana</DocLink>.
        </P>
      </Section>

      <Section id="fees" title="Fees">
        <P>RouterHouse takes its router fee (0.15 % at outside exchanges). Any Gully Labs fee is set at build time, paid in the same transaction to the Gully Labs treasury Safe, and shown in the quote before you confirm. Exchanges and networks charge their own fees and slippage on top. What this build of the site says:</P>
        <Fields
          head={['Route', 'Router', 'Gully Labs fee on this build']}
          rows={[
            [<>{ROBINHOOD}, {BNB}</>, RH, feeText()],
            [SOLANA, RH, solanaFeeText()],
          ]}
        />
      </Section>

      <Section id="custody" title="What we never do">
        <Callout label="NON-CUSTODIAL">
          Gully Labs never holds your funds or your keys. Quotes and unsigned, simulated transactions come from {RH}; your wallet signs and sends every transaction. Swaps are information and tooling, not investment advice.
        </Callout>
      </Section>
    </DocPage>
  )
}
