// The projects Gully Labs has shipped. Every figure shown beside them is read live from the
// project's own API (server/stats.mjs, keyed by `key`); nothing numeric is written here.
import { PRODUCT_BRANDS } from '../data/productBrands.ts'

export interface Project {
  slug: string
  /** Key in the /api/stats document. */
  key: string
  name: string
  tag: string
  status: 'Live' | 'Beta'
  tagline: string
  description: string
  logo: string
  /** Tile background, matched to the logo's own background. */
  bg: string
  accent: string
  fit: 'cover' | 'contain'
  /** Logo padding in the large tile and detail panel. */
  pad: string
  /** Logo padding in the small "Built by this team" cards. */
  padSm: string
  url: string
  /** The project's own X handle and Telegram link, for the share controls; absent when it has none. */
  x?: string
  telegram?: string
  chains: string[]
  built: string[]
  /** The product family it belongs to: PeddleSwap, Peddles and PeddleQuest are the Peddle family (owner, 2026-11-05). */
  family?: 'Peddle'
  /** This site's page for it when it is not a /projects page (a Gully product has a /products page instead). */
  page?: string
}

/** The page on this site a project row links to: its /projects page, or its product page when it has one. */
export const projectPath = (p: Pick<Project, 'slug' | 'page'>) => p.page ?? `/projects/${p.slug}`

export const projects: Project[] = [
  {
    slug: 'peddleswap',
    key: 'peddleswap',
    family: 'Peddle',
    name: 'PeddleSwap',
    tag: 'DEX',
    status: 'Live',
    tagline: 'Swap. Lock. Launch.',
    description: 'The official DEX of Gully Chain: swap tokens, earn fees from liquidity, lock tokens or LP and bridge networks.',
    logo: '/assets/peddleswap-wordmark.png',
    bg: '#0a0d14',
    accent: '#c4f44a',
    fit: 'contain',
    pad: '64px 64px',
    padSm: '36px 28px',
    url: 'https://peddleswap.xyz/',
    telegram: 'https://t.me/PeddleSwap',
    chains: ['Robinhood', 'Base', 'Arc', 'Anubis', 'Gully Chain testnet'],
    built: ['AMM and router contracts', 'Swap, liquidity and locker interface', 'Analytics and indexing'],
  },
  {
    slug: 'peddles',
    key: 'peddles',
    family: 'Peddle',
    name: 'Peddles',
    tag: 'Launchpad',
    status: 'Live',
    tagline: 'Launch, trade and play',
    description: 'Memecoins paired to tokenised stocks. Holders are paid in that stock.',
    logo: '/assets/peddles.webp',
    bg: '#1c1f22',
    accent: '#27b6ff',
    fit: 'cover',
    pad: '0px',
    padSm: '0px',
    url: 'https://peddles.xyz/',
    x: '@PeddlesX',
    telegram: 'https://t.me/peddlesnews',
    chains: ['Base', 'Robinhood', 'BNB Chain', 'Arc'],
    built: ['Stock-paired launch contracts and holder rewards', 'Terminal, perps and trade bot', 'Arcade: a game for every coin'],
  },
  {
    slug: 'peddlequest',
    key: 'peddlequest',
    family: 'Peddle',
    name: 'PeddleQuest',
    tag: 'Quest to earn',
    status: 'Live',
    tagline: 'Quest on-chain, earn the proof',
    description: 'Verified quests on four chains. XP, soulbound badges, reward pools escrowed first.',
    logo: '/assets/peddlequest.webp',
    bg: '#0a101c',
    accent: '#ffd60a',
    fit: 'contain',
    pad: '40px 72px',
    padSm: '24px 28px',
    url: 'https://peddlequest.xyz/',
    x: '@Ox_Forged',
    telegram: 'https://t.me/PeddleQuestBot',
    chains: ['Base', 'Robinhood', 'BNB Chain', 'Arc'],
    built: ['On-chain quest verification and escrow', 'XP, crates and soulbound badges', 'Quest wizard and sybil rules for projects'],
  },
  {
    slug: 'gullychain',
    key: 'gullychain',
    page: '/products/chain',
    name: 'Gully Chain',
    tag: 'L3 chain',
    status: 'Beta',
    tagline: 'Our own chain, with a launchpad built in',
    description: 'Gully Labs’ L3 testnet: the Gully Launchpad (bonding curve, graduation into a locked Gully Swap pool), .gully names and USDC.e. Figures are in test ETH and read from our own indexer.',
    logo: PRODUCT_BRANDS.chain.icon.src,
    bg: '#0f0f10',
    accent: '#d9b563',
    fit: 'contain',
    pad: '40px 96px',
    padSm: '20px 40px',
    url: 'https://gullychain.xyz/',
    chains: ['Gully Chain Testnet'],
    built: ['Gully Launchpad: bonding curve, graduation into a Gully Swap pool with the LP locked in GullyLPLocker', 'Gully Swap (Uniswap v3) and the GullySwapRouter', '.gully names and bridged USDC (USDC.e), served through Gully RPC and indexed by our own indexer'],
  },
]

/** Slots for projects still in development. */
export const comingSoon = [projectNumber(projects.length)]

export const TOTAL_SLOTS = projectNumber(projects.length + comingSoon.length - 1)

export function projectNumber(index: number) {
  return String(index + 1).padStart(2, '0')
}
