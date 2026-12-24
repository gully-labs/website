import { LivePulse } from '../../components/tracker/LivePulse'
import { Layers, ShieldCheck, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { WeightsRing } from '../../pages/score/charts'
import type { Methodology } from '../../pages/score/api'
import { Callout, DocLink, DocPage, Ext, H3, List, P, Section } from '../DocPage'
import { useApi } from '../useApi'
import { SmartLink } from '../../components/SmartLink'
import { useDocHref, type DocSlug } from '../nav'
import { PRODUCT_STATE, STATE_WORD, type ProductState } from '../../data/productStates.generated'

/* The general roadmap: every track with its status, so nothing planned reads as shipped and nothing live
   reads as planned. Status words are fixed: the four of server/product-state.mjs (a product's is the
   registry's), and ON REQUEST for work quoted per project and done by people. */

type Status = ProductState | 'request'
const PILL: Record<Status, [string, string]> = {
  live: [STATE_WORD.live, 'border-success-line text-green'],
  launching: [STATE_WORD.launching, 'border-gold-line text-gold'],
  soon: [STATE_WORD.soon, 'border-line-strong text-dim'],
  retired: [STATE_WORD.retired, 'border-line-strong text-dim'],
  request: ['On request', 'border-gold-line text-gold'],
}

/** The Gully Score's live weights (GET /api/score), the roadmap's own live chart: stage 04 in production. */
function ScoreWeightsLive() {
  const raw = useApi<{ methodology?: Methodology }>('/api/score', 300_000)
  const m: Methodology | null | 'error' = raw === null ? null : raw === 'error' ? 'error' : (raw.methodology ?? 'error')
  return (
    <div className="flex flex-wrap items-center gap-5 rounded-card border border-line bg-card-token p-4" aria-live="polite">
      {m === null ? (
        <span className="flex items-center gap-2 text-[13px] text-faint">
          <span aria-hidden className="size-2 rounded-full bg-gold" style={{ animation: 'gl-live-pulse 2.4s ease-out infinite' }} /> Reading the live methodology…
        </span>
      ) : m === 'error' ? (
        <span className="text-[13px] text-error">The live methodology is unreadable right now.</span>
      ) : (
        <>
          <WeightsRing parts={m.components} size={180} />
          <span className="flex min-w-[200px] flex-1 flex-col gap-1">
            <span className="font-mono text-[11px] tracking-[1px] text-faint">GULLY SCORE WEIGHTS · LIVE FROM /api/score</span>
            <span className="text-[14px] leading-[1.55] text-muted">
              Version {m.version}. {m.components.length} parts, each with its weight and source. Hover a slice for its source.
            </span>
          </span>
        </>
      )}
    </div>
  )
}

function Pill({ s }: { s: Status }) {
  const [label, cls] = PILL[s]
  return <span className={`inline-flex items-center rounded-full border px-[8px] py-[2px] font-mono text-[11px] tracking-[.5px] whitespace-nowrap ${cls}`}>{label}</span>
}

function Track({ icon: Icon, title, status, to, hash, href: away, children }: { icon: LucideIcon; title: string; status: Status; to: DocSlug; hash?: string; href?: string; children: ReactNode }) {
  const href = useDocHref(to, hash)
  return (
    <SmartLink href={away ?? href} arrow={false} className="flex min-h-11 min-w-0 items-start gap-3 rounded-card border border-line bg-card-token px-4 py-3 text-ink no-underline transition-colors hover:border-gold-line hover:bg-surface-hover hover:text-ink">
      <span aria-hidden className="grid size-9 flex-none place-items-center rounded-[8px] border border-line bg-bg text-gold">
        <Icon size={17} strokeWidth={1.75} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
          {title} <Pill s={status} />
        </span>
        <span className="text-[14px] leading-[1.55] text-muted">{children}</span>
      </span>
    </SmartLink>
  )
}

function Stage({ n, status, children }: { n: string; status: Status; children: ReactNode }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-gold">{n}</span>
      {children}
      <Pill s={status} />
    </span>
  )
}

const sections = [
  { id: 'status', title: 'Status' },
  { id: 'l3', title: 'Morion' },
  { id: 'security', title: 'Gully Security' },
  { id: 'stages', title: 'The stages' },
  { id: 'score', title: 'Gully Score: the rules' },
  { id: 'today', title: 'What you can buy today' },
]

export function Roadmap() {
  return (
    <DocPage
      slug="roadmap"
      eyebrow="MORE · ROADMAP"
      title="Roadmap"
      description="What Gully Labs is building, with an honest status for each track: Morion, our own chain (testnet live, mainnet not live) and Gully Security (the Security Scan, Gully Score and monitors are live; Security Reviews are quoted on request; audits are not offered)."
      lead="What we are building and where each track stands. Live: you can use it today. Launching: part of it is open. Soon: only announced. The changelog says when something ships."
      sections={sections}
    >
      <Section id="status" title="Status">
        <div className="flex flex-col gap-2">
          <Track icon={Layers} title="Morion" status={PRODUCT_STATE.morion} to="roadmap" href="https://docs.morionhq.xyz/">
            Our own Arbitrum Orbit chain. The testnet is live, with an explorer, a faucet and a bridge. Mainnet is not live.
          </Track>
          <Track icon={ShieldCheck} title="Gully Security" status={PRODUCT_STATE['gully-security']} to="roadmap" hash="security">
            Live: the Security Scan, the Gully Score and contract monitors. Security Reviews are quoted on request. Full audits are planned and not offered.
          </Track>
        </div>
        <P>
          Status as of 22 December 2026. The <DocLink to="changelog">changelog</DocLink> records every change of status.
        </P>
      </Section>

      <Section id="l3" title="Morion">
        <P>
          Morion is our Arbitrum Orbit chain (chain id 7878787). The testnet has been running since 19 December 2026. Network details, the explorer and the faucet are in the{' '}
          <Ext href="https://docs.morionhq.xyz/">Morion docs</Ext>.
        </P>
      </Section>

      <Section id="security" title="Gully Security">
        <Callout label="SCAN, SCORE AND MONITORS LIVE · AUDITS NOT OFFERED">
          <strong className="text-ink">Gully Labs does not audit anything today and has published no audit reports.</strong> Live now: the{' '}
          <Ext href="https://gullylabs.xyz/security">Security Scan</Ext> (automated; each report lists the checks that ran and those that did not), the{' '}
          <Ext href="https://gullylabs.xyz/score">Gully Score</Ext> and contract monitors. A human Security Review is quoted on request. Audits open only when the people, the process
          and the public record behind them exist, and the changelog will say when they do.
        </Callout>
        <P>
          Security work on both halves of a Web3 product: the smart contracts, and the code around them. Contract audits cover Solidity on the EVM chains we already work with. Code audits
          cover what usually goes wrong next to the contracts: dApp frontends, backends and APIs, key management, wallet-connect and signing flows, infrastructure and CI.
        </P>
        <P>
          It follows what the established security firms offer (audits, public reports, a public project score and onchain monitoring), and the rules below are written against what
          their critics point out: scores whose weights are not published, badges that read as endorsements, and reports that do not say which code they covered.
        </P>
      </Section>

      <Section id="stages" title="The stages">
        <H3>
          <Stage n="01" status="live">
            Security Scan
          </Stage>
        </H3>
        <P>
          A self-serve scan of a deployed contract, a Solidity repository, an upload or a web2 codebase. What it can run right now is on <Ext href="https://gullysecurity.xyz/engine">gullysecurity.xyz/engine</Ext>, and each report
          lists the checks that ran and those that did not. Free scans each month by plan, then paid with Gully Pay. The result is labelled an automated
          scan, never a review or an audit. Start one on <Ext href="https://gullylabs.xyz/security">gullylabs.xyz/security</Ext>.
        </P>
        <H3>
          <Stage n="02" status="request">
            Security Review
          </Stage>
        </H3>
        <P>
          People on our team read the code in scope with the scan’s output as a starting point, check each finding by hand and write up what they find. Quoted per project: ask through
          the form on <Ext href="https://gullylabs.xyz/security#request">gullylabs.xyz/security</Ext>. The aim, as the practice grows, is two reviewers per review, every fix reviewed, and a
          report published with the client’s consent, pinned to the exact commit hash that was reviewed.
        </P>
        <H3>
          <Stage n="03" status="soon">
            Smart-contract audits and code audits
          </Stage>
        </H3>
        <List>
          <li>
            <strong className="text-ink">Smart-contract audit</strong>: a security review plus formal checks of the core maths and accounting, a full fix review and a public report. We will
            use the word audit for our own work only once there is a public record of reviews and contest results to point to.
          </li>
          <li>
            <strong className="text-ink">Code audit</strong> for the non-contract parts: dApp frontends, backends and APIs, key and secret management, wallet-connect and signing flows,
            infrastructure and CI, checked against a checklist based on the{' '}
            <Ext href="https://owasp.org/www-project-application-security-verification-standard/">OWASP Application Security Verification Standard</Ext> (ASVS).
          </li>
        </List>
        <H3>
          <Stage n="04" status="live">
            Gully Score and monitoring
          </Stage>
        </H3>
        <List>
          <li>
            <strong className="text-ink">Gully Score</strong> (live at <Ext href="https://gullylabs.xyz/score">gullylabs.xyz/score</Ext>): a 0 to 100 score for any contract from public
            evidence, with every component, weight and source shown. The rules are below; the method is on <DocLink to="gully-score">Gully Score</DocLink>.
          </li>
          <li>
            <strong className="text-ink">Monitoring</strong> (live in the app): alerts when a watched contract changes its admin key, transfers ownership, moves a large amount out, pauses or
            upgrades, delivered by Telegram and signed webhooks, the way <DocLink to="plans-alerts">gap alerts</DocLink> are.
          </li>
        </List>
        <H3>
          <Stage n="05" status="soon">
            Bug bounty hosting
          </Stage>
        </H3>
        <P>Later: hosting bug bounty programmes for projects we have reviewed.</P>
      </Section>

      <Section id="score" title="Gully Score: the rules">
        <P>Written before the first score was given, so they cannot be bent later.</P>
        <List>
          <li>Every component, its weight and its data source is shown on the page, and the method is published with a changelog. No hidden formula.</li>
          <li>No pay-to-rank. Paying Gully Labs for anything never changes a score or a position. If a scored project is also a client, its page says so.</li>
          <li>Audit status is only ever a link to a public report, with the auditor, the date, the commit hash and the contracts in scope. If the deployed code differs from that commit, the page says so.</li>
          <li>Admin powers (minting, upgrades, pausing, privileged withdrawals) count as risks, not as out of scope.</li>
          <li>A value we cannot read shows as unreadable, never as a pass and never as zero.</li>
          <li>After an incident the earlier score stays visible, marked, next to what happened.</li>
          <li>A score is information, not an endorsement and not investment advice. Identity checks, if we ever do them, are shown as identity only, never as a safety signal.</li>
        </List>
        <P>The weights below are read live from the public API in your browser, so this page and the score agree.</P>
        <LivePulse source="/api/score" every="5 min">
          <ScoreWeightsLive />
        </LivePulse>
      </Section>

      <Section id="today" title="What you can buy today">
        <P>
          <strong className="text-ink">Gully Security</strong>: the Security Scan (automated and self-serve),
          the Gully Score (free to look up) and contract monitors (by plan). A human Security Review is quoted on request through the form on{' '}
          <Ext href="https://gullylabs.xyz/security#request">gullylabs.xyz/security</Ext>. A full audit is not offered yet.
        </P>
      </Section>
    </DocPage>
  )
}
