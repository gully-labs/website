import { BookOpen, Home, LayoutGrid, Search } from 'lucide-react'
import { Seo } from '../components/Seo'
import { MoversRow } from '../components/tracker/MoversRow'
import { StockSearch } from '../components/tracker/StockSearch'
import { Btn, SectionHead } from '../console/ui'
import SITE_NAV from '../content/site-nav.json'
import { CHAIN_NAME } from '../lib/tracker'
import { DOCS_URL } from '../site-host'

/* A path no page owns (the server answers it with status 404), or a stock the tracker does not follow. In the
   lab-console language: the plain message, the ways on and the site search, then the products
   (or, for a stock, a search and the live movers). */
export function NotFound({ ticker, chain }: { ticker?: string; chain?: string }) {
  const stock = !!ticker
  const chainName = chain ? (CHAIN_NAME[chain] ?? chain) : null
  return (
    <div className="lcp notfound">
      <Seo title={stock ? `${ticker} not found` : 'Page not found'} description="This page does not exist on gullylabs.xyz." noindex />
      <section className="hero">
        <div className="wrap">
          <div className="copy rise">
            <span className="lab cy">{stock ? 'Stock not found' : '404 · page not found'}</span>
            <h1>
              {stock ? (
                <>
                  We don’t track <span className="grad">{ticker}</span>
                </>
              ) : (
                <>
                  No page <span className="grad">here.</span>
                </>
              )}
            </h1>
            <p className="promise">
              {stock
                ? `There is no stock token ${ticker}${chainName ? ` on ${chainName}` : ''} in the live tracker. Search for it below, or open the tracker to see every token we follow.`
                : 'The link may be old or mistyped. Search for what you need, or pick a product below.'}
            </p>
            {!stock && (
              /* Opens the header's own search (public/corp/gnav.js), so there is one search on the site. */
              <button type="button" className="btn sec" onClick={(e) => { e.stopPropagation(); document.querySelector<HTMLButtonElement>('.gn-top [data-gn-search]')?.click() }}>
                <Search size={18} aria-hidden /> Search the site
              </button>
            )}
            <div className="ctas">
              <Btn icon={Home} href="/" arrow>
                Home
              </Btn>
              <Btn kind="sec" icon={LayoutGrid} href="/projects">
                Projects
              </Btn>
              <Btn kind="ter" icon={BookOpen} href={DOCS_URL}>
                Docs
              </Btn>
            </div>
          </div>
        </div>
      </section>
      <section>
        <div className="wrap">
          {stock ? (
            <div className="flex flex-col gap-6">
              <StockSearch initial={ticker ?? ''} />
              <div className="flex flex-col gap-3">
                <span className="lab">Moving now · live gap change, 24h</span>
                <MoversRow />
              </div>
            </div>
          ) : (
            <>
              <SectionHead label="Products" title="Our products">
                Each one opens its own site.
              </SectionHead>
              <ul className="nf-list">
                {SITE_NAV.products.map((p) => (
                  <li key={p.id}>
                    <a href={p.href} target="_blank" rel="noopener noreferrer">
                      <span className="mk">
                        <img src={p.mark} alt="" width={24} height={24} />
                      </span>
                      <span>
                        <b>{p.name}</b>
                        <small>{p.host}</small>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
