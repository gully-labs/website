// What the /ecosystem page says about third parties. Every entry here
// is confirmed in shipped code (the `where` field names the file that proves it); anything that is only a
// plan is not listed (Hyperlane appears only in the Gully L3 spec, which is not shipped, so it is left out).
// No figure lives here: numbers on those pages come from /api/stats and /api/holders/*.

export type IntegrationKind = 'Data' | 'Swaps & payments' | 'Security' | 'Wallets & infra' | 'Analytics'

export interface Integration {
  /** The key of its logo in src/components/logos/registry.ts (INTEGRATIONS) and of its file in public/integrations. */
  id: string
  name: string
  kind: IntegrationKind
  /** What Gully Labs uses it for, in a sentence. */
  use: string
  /** Where the code is. */
  where: string
  href: string
}

export const integrations: Integration[] = [
  { id: 'chainlink', name: 'Chainlink', kind: 'Data', use: 'Fair prices for every tokenised stock, read on chain.', where: 'server/tracker.mjs', href: 'https://chain.link/' },
  { id: 'defillama', name: 'DefiLlama', kind: 'Data', use: 'All-time and fee figures where a venue has no dollar figure of its own.', where: 'server/stats.mjs', href: 'https://defillama.com/' },
  { id: 'dexscreener', name: 'DexScreener', kind: 'Data', use: 'On-chain price and pool depth of each stock token.', where: 'server/tracker.mjs', href: 'https://dexscreener.com/' },
  { id: 'geckoterminal', name: 'GeckoTerminal', kind: 'Data', use: 'The second pool-price source, used when DexScreener refuses.', where: 'server/tracker.mjs', href: 'https://www.geckoterminal.com/' },
  { id: 'coingecko', name: 'CoinGecko', kind: 'Data', use: 'Token logos, by contract address.', where: 'server/token-logos.mjs', href: 'https://www.coingecko.com/' },
  { id: 'blockscout', name: 'Blockscout', kind: 'Data', use: 'Top holders and address name tags for the Zayden holder map.', where: 'server/holders.mjs', href: 'https://www.blockscout.com/' },
  { id: 'moralis', name: 'Moralis', kind: 'Data', use: 'Top holders and latest transfers for tokens on BNB Chain.', where: 'server/holders.mjs', href: 'https://moralis.com/' },
  { id: 'routerhouse', name: 'RouterHouse', kind: 'Swaps & payments', use: 'Routes every swap on the stock pages (Robinhood Chain, BNB Chain, Solana), with its fair-price check. A Gully Labs product.', where: 'src/components/swap/routerhouse.ts', href: 'https://routerhouse.xyz/' },
  { id: 'request-network', name: 'Request Network', kind: 'Swaps & payments', use: 'Its fee-proxy contract pays a merchant and the Gully Pay fee in one transaction.', where: 'server/payments.mjs', href: 'https://request.network/' },
  { id: 'safe', name: 'Safe', kind: 'Swaps & payments', use: 'One-click treasury Safe, at the same address on each chain.', where: 'server/safe-deploy.mjs', href: 'https://safe.global/' },
  { id: 'sourcify', name: 'Sourcify', kind: 'Security', use: 'Verified source for the contract a security scan reads.', where: 'server/security/chains.mjs', href: 'https://sourcify.dev/' },
  { id: 'etherscan', name: 'Etherscan', kind: 'Security', use: 'Verified source where Sourcify has none.', where: 'server/security/chains.mjs', href: 'https://etherscan.io/' },
  { id: 'slither', name: 'Slither', kind: 'Security', use: 'Static analysis in the security scan (by Trail of Bits).', where: 'server/security/tools.mjs', href: 'https://github.com/crytic/slither' },
  { id: 'aderyn', name: 'Aderyn', kind: 'Security', use: 'Static analysis in the security scan (by Cyfrin).', where: 'server/security/tools.mjs', href: 'https://github.com/Cyfrin/aderyn' },
  { id: 'semgrep', name: 'Semgrep', kind: 'Security', use: 'Rule-based code checks in the security scan.', where: 'server/security/tools.mjs', href: 'https://semgrep.dev/' },
  { id: 'drpc', name: 'dRPC', kind: 'Wallets & infra', use: 'The primary RPC for the chains we read, with public nodes behind it.', where: 'server/payments.mjs', href: 'https://drpc.org/' },
  { id: 'rainbowkit', name: 'RainbowKit', kind: 'Wallets & infra', use: 'The wallet picker in the app, the swap and Gully Pay.', where: 'src/pages/developers/walletConfig.ts', href: 'https://www.rainbowkit.com/' },
  { id: 'walletconnect', name: 'WalletConnect', kind: 'Wallets & infra', use: 'Connects mobile wallets to the app, the swap and Gully Pay.', where: 'src/pages/developers/walletConfig.ts', href: 'https://walletconnect.com/' },
  { id: 'umami', name: 'Umami', kind: 'Analytics', use: 'The open-source engine under Gully Analytics (our fork).', where: 'server/analytics.mjs', href: 'https://umami.is/' },
]

export const integrationKinds: IntegrationKind[] = ['Data', 'Swaps & payments', 'Security', 'Wallets & infra', 'Analytics']

export interface Chain {
  key: string
  name: string
  solana?: boolean
}

/** Used until GET /api/ecosystem answers (the server list is the source of truth). */
export const FALLBACK_CHAINS: Chain[] = [
  { key: 'robinhood', name: 'Robinhood Chain' },
  { key: 'bsc', name: 'BNB Chain' },
  { key: 'base', name: 'Base' },
  { key: 'hyperevm', name: 'HyperEVM' },
  { key: 'solana', name: 'Solana', solana: true },
]
