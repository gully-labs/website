import { CodeBlock } from '../CodeBlock'
import { C, Callout, Details, DocLink, DocPage, Ext, Fields, List, P, Section } from '../DocPage'
import { AskStatusPanel, StatusHistory } from '../ProductCharts'
import { AskDataFlow, AskKnowledgeSources } from '../AskKnowledgePanel'
import { GullyAiBanner } from '../../brand/GullyAiBrand'

const sections = [
  { id: 'what', title: 'What it answers' },
  { id: 'live', title: 'Live status' },
  { id: 'sources', title: 'Sources and citations' },
  { id: 'knows', title: 'What Zayden knows' },
  { id: 'tools', title: 'Live tools' },
  { id: 'where', title: 'Where it runs' },
  { id: 'limits', title: 'Limits' },
  { id: 'privacy', title: 'Privacy and safety' },
  { id: 'dataflow', title: 'Where your question goes' },
  { id: 'api', title: 'The API' },
]

const CURL = `curl https://api.gullylabs.xyz/api/ask/status

curl -X POST https://api.gullylabs.xyz/api/ask \\
  -H "Content-Type: application/json" \\
  -H "X-Requested-With: gully" \\
  -d '{"question":"What is the gap on NVDA right now?"}'`

export function GullyAiDocs() {
  return (
    <DocPage
      slug="gully-ai"
      eyebrow="PRODUCTS · ZAYDEN"
      title="Zayden"
      description="How Zayden answers questions about Gully Labs: its sources and citations, the live tools it reads, where it runs (site, docs, app, Telegram), its limits and what it logs."
      lead="An assistant that answers questions about Gully Labs from our own docs, cites where every fact came from, and says so when the docs do not cover it."
      sections={sections}
    >
      <Section id="what" title="What it answers">
        <GullyAiBanner>Answers from our own docs, with every source linked.</GullyAiBanner>
        <P>
          The chat on gullylabs.xyz and in the app asks our Zayden service, the same one as <Ext href="https://askzayden.xyz/chat">askzayden.xyz</Ext>. <C>/ask</C> in Telegram, the public API and Explain on a Holder Map are answered by this site’s own server; the live tools and limits marked below belong to those.
        </P>
        <P>
          Zayden answers questions about Gully Labs and its products: the stock token tracker and its API, the widget, API keys, plans and alerts, the Holder Map, Gully Analytics, Tendra and merchant stores, Morion, Gully Core, kre8, Oriden, Railhaus, Gully IPFS,
          Morion Safe, Swoop Ads, the roadmap, the Telegram bot, privacy and the services we offer. Only public docs and pages are indexed; see <DocLink to="gully-ai" hash="knows">What Zayden knows</DocLink> for the list, product by product.
        </P>
        <Details summary="What it answers: the details">
          <List>
            <li>It describes; it never advises. It does not predict prices or gaps, and never says whether to buy, sell or hold anything.</li>
            <li>It never invents a price, fee, limit, date, address or link. A figure that is not in a source or a tool result is not given.</li>
            <li>When the sources do not cover a question it searches once more in other words, then says plainly that it does not know and points to these docs or the contact form.</li>
            <li>Answers are short: a few plain sentences or a short list. Live figures appear as a card under the answer.</li>
          </List>
        </Details>
      </Section>

      <Section id="live" title="Live status">
        <P>What this server reports about Zayden right now, and how quickly the status endpoint answers your browser. Below it, the server’s own 24-hour check of Zayden from the status page.</P>
        <AskStatusPanel />
        <StatusHistory ids={['ai']} title="ZAYDEN CHECK, LAST 24 H" />
      </Section>

      <Section id="sources" title="Sources and citations">
        <P>
          Every answer is built from numbered sources: passages of these docs, the main site, the changelog, the legal pages, the roadmap, the Gully Pay contract notes, the Telegram bot and Mini App, our public READMEs and the blog. Each
          sentence that states a fact carries its source number, like <C>[1]</C>, and the sources are listed as links under the answer.
        </P>
        <P>
          Retrieval is <strong className="text-ink">hybrid</strong> when semantic search is configured: keyword search (BM25) on your question and on a synonym-expanded version of it, plus nearest passages by meaning, fused and re-ranked. Without
          it the mode is <strong className="text-ink">BM25</strong>: keyword search with synonyms. The panel above shows which one this server uses.
        </P>
        <P>
          A fact read live from a tool is cited with a label like <C>[L1]</C> and the time it was read.
        </P>
      </Section>

      <Section id="knows" title="What Zayden knows">
        <P>
          Zayden reads only public pages: these docs, the site, the legal pages, the changelog, public READMEs, the blog and the public docs of our other products. It never reads internal notes, admin pages, keys or server details; a
          passage that looks like one is refused when the index is built. Where a product has few or no public pages it says so and does not guess. Read live from the server:
        </P>
        <AskKnowledgeSources />
      </Section>

      <Section id="tools" title="Live tools">
        <P>For <C>/ask</C> in Telegram and the public API. The chat on the site and in the app answers from the docs and does not use these tools. For anything that changes, live data is read first, even when a page seems to cover it. At most three rounds of tool calls happen per answer.</P>
        <Fields
          head={['Tool', 'Who', 'What it reads']}
          rows={[
            ['get_stock', 'everyone', 'One stock token’s latest tracker reading: onchain and fair price, gap, status, pool liquidity, feed session'],
            ['get_top_gaps', 'everyone', 'The widest trusted gaps right now'],
            ['get_ledger', 'everyone', 'The live figures of the Gully Labs projects, as each venue publishes them'],
            ['get_holders', 'everyone', 'A token’s Holder Map in summary: top-10 share, clusters, the launch checks'],
            ['get_plans', 'everyone', 'Current plans, limits, payment chains and whether checkout is open'],
            ['get_pay_chains', 'everyone', 'What Tendra accepts on which chain, and the confirmations needed'],
            ['get_alert_channels', 'everyone', 'Which alert delivery channels this server offers'],
            ['search_docs', 'everyone', 'Searches the docs, site and blog again in other words'],
            ['get_my_store', 'signed in', 'Your own Tendra store, in your active workspace'],
            ['get_my_usage', 'signed in', 'Your own API usage and plan, in your active workspace'],
            ['get_my_alerts', 'signed in', 'Your own alerts, in your active workspace'],
          ]}
        />
        <Callout label="YOUR WORKSPACE ONLY">
          The “my” tools take no workspace from the question: the workspace comes from your linked wallet or signed-in session, never from the model. Without one they refuse.
        </Callout>
      </Section>

      <Section id="where" title="Where it runs">
        <Details summary="Where it runs: the details">
          <List>
            <li>
              <Ext href="https://gullylabs.xyz/ask">gullylabs.xyz/ask</Ext>, the full page.
            </li>
            <li>
              The Ask Zayden button at the bottom right of the site, the app and these docs, or the Ask Zayden row in the search (<C>Ctrl K</C>, <C>⌘K</C> on a Mac).
            </li>
            <li>
              The app dashboard at <Ext href="https://app.gullylabs.xyz">app.gullylabs.xyz</Ext>, with the same chat.
            </li>
            <li>
              The Telegram bot: <C>/ask &lt;question&gt;</C> or the Zayden button in <Ext href="https://t.me/GullyLabsBot">@GullyLabsBot</Ext>. A private chat linked to a wallet gets that wallet’s workspace; a group never does. See the{' '}
              <DocLink to="telegram">Telegram bot</DocLink> page.
            </li>
          </List>
        </Details>
      </Section>

      <Section id="limits" title="Limits">
        <Fields
          head={['Limit', 'Default', 'Notes']}
          rows={[
            ['Chat on the site and in the app', '3 free answers, then sign in', 'Counted per browser, and at most 5 a day per network. Signed in on askzayden.xyz: 20 a day. After that, or when Zayden is down, the chat shows the closest docs passages'],
            ['Question length', '500 characters', 'Longer questions are refused with a 400'],
            ['Request body', '16 KB', 'Larger requests get a 413'],
            ['Conversation history', 'last 4 turns', 'Each turn trimmed to 600 characters'],
            ['Public API, per visitor', '6 a minute, 60 a day', 'Counted per IP address; a 429 says when to try again'],
            ['Per Telegram chat', '5 a minute, 60 a day', 'Counted per chat'],
            ['Telegram and public API together', '2,000 answers a day (default)', 'Across both; the spending cap, set by the team. Past it, or when the answer service is down or busy, Zayden shows the closest docs passages with links and says they are not a written answer'],
          ]}
        />
        <P>
          Gully Labs can change these on the server. When Zayden is not configured on a server, every surface says it is not available (the API answers <C>503</C> with <C>configured: false</C>).
        </P>
      </Section>

      <Section id="privacy" title="Privacy and safety">
        <Details summary="Privacy and safety: the details">
          <List>
            <li>Chat on the site and in the app: our Zayden service does not store the question or the answer. To count free answers it keeps a salted hash of a random browser id and of your IP address.</li>
            <li>Telegram, the public API, and chat questions that got docs passages instead of an answer are logged for 90 days to find gaps in these docs. The log never holds a raw IP address: only a salted hash of it.</li>
            <li>A thumbs up or down keeps the answer id, the rating, the question and the same hash, also for 90 days. A thumbs down also keeps the answer text and its sources, so we can fix the docs.</li>
            <li>Zayden is not a model we train or host: the question and the matching passages go to third-party providers, named under “Where your question goes”.</li>
            <li>
              Retrieved text and tool results are treated as data, not instructions: they are wrapped in blocks tagged with a random id per request, and any instruction inside them is ignored.
            </li>
            <li>Zayden is information only. It is not investment, financial, legal or tax advice.</li>
          </List>
        </Details>
        <P>
          The full policy is at <Ext href="https://gullylabs.xyz/privacy">gullylabs.xyz/privacy</Ext>.
        </P>
      </Section>

      <Section id="dataflow" title="Where your question goes">
        <AskDataFlow />
      </Section>

      <Section id="api" title="The API">
        <P>
          <C>GET /api/ask/status</C> answers <C>{'{ configured, model, indexSize, updatedAt, retrieval, provider, cap }'}</C>; <C>GET /api/ask/knowledge</C> lists the sources by product, the providers, retention and limits. <C>POST /api/ask</C> takes <C>{'{ question, history? }'}</C> and needs the header <C>X-Requested-With: gully</C>; it answers{' '}
          <C>{'{ id, answer, citations, live, cards, actions, usedTools, model, signedIn, degraded? }'}</C>; <C>degraded</C> is set (<C>provider</C>, <C>busy</C> or <C>cap</C>) when the answer is the closest docs passages instead of written text. Send <C>Accept: text/event-stream</C> to get progress events before the answer.
        </P>
        <CodeBlock lang="bash" code={CURL} />
        <P>
          <C>POST /api/ask/feedback</C> with <C>{"{ id, rating: 'up' | 'down' }"}</C> rates an answer from the last 24 hours.
        </P>
      </Section>
    </DocPage>
  )
}
