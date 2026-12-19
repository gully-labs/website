/* Product brands that are not Gully Labs: HolderMaps (holdermaps.xyz) and Zayden (/ask, the ⌘K panel, the docs
   page, the app's AI view). The server half is server/product-brand.mjs. Keep the two in step.

   HolderMaps: its brand kit (Desktop/GULLY LABS GRAPHICS/HolderMaps/brand-kit), files copied byte-exact to
   public/brand/holdermaps. Tokens (kit CLAUDE_INTEGRATION_PROMPT.md section 6): ink #0A0A0A, carbon #161616,
   yellow #FFD52E, gradient #FFE03A -> #FDB813, white. Its page palette is src/holdermaps/hm.css (.hm on the layout).
   Zayden (GullyAI Neon Robot Logo.png, 2172 x 724), composed by scripts/product-brand-assets.py from the kit files
   only, palette sampled from the logo (CSS side: src/index.css [data-product-brand='gullyai']):
     background #000406   the logo's backdrop
     accent     #00F5F3   "AI", median of its cyan letter pixels
     accent 2   #00E3FC   the G mark's blue-cyan
     ink        #FFFFFF   "Gully"
   Font: Poppins for both (the stack's font, and the HolderMaps kit's). */

import { PRODUCT_BRANDS as REGISTRY } from '../data/productBrands.ts'

export type ProductBrandKey = 'holdermaps' | 'gullyai'

/** The HolderMaps lockup from the brand registry (src/data/productBrands.ts). */
const HM = REGISTRY.holdermaps.logo!
const ZAYDEN = REGISTRY.ai

export interface ProductBrand {
  name: string
  background: string
  accent: string
  /** The logo lockup for a dark page (1x and 2x files; w x h is the 2x file's size). */
  logo: { src: string; src2x: string; w: number; h: number }
  mark: string
  og: string
  /** A kit mascot. */
  mascot: { src: string; w: number; h: number }
}

export const PRODUCT_BRANDS: Record<ProductBrandKey, ProductBrand> = {
  holdermaps: {
    name: 'HolderMaps',
    background: '#0A0A0A',
    accent: '#FFD52E',
    logo: { src: HM.src, src2x: HM.src2x!.src, w: 1486, h: 306 },
    mark: '/brand/holdermaps/icon-192.png',
    og: '/brand/holdermaps/og-image-1200x630.png',
    mascot: { src: '/brand/holdermaps/mascot-map.png', w: 340, h: 470 },
  },
  gullyai: {
    name: 'Zayden',
    background: '#000406',
    accent: '#00F5F3',
    logo: { src: ZAYDEN.extra!.logo1x.src, src2x: ZAYDEN.logo!.src, w: 468, h: 128 },
    mark: ZAYDEN.icon.src,
    og: '/brand/zayden/og-default-1200x630.png',
    mascot: { src: '/brand/zayden/zayden-mascot-03_thinking-256w.png', w: 256, h: 252 },
  },
}

/** Marks the whole document as one product's (holdermaps.xyz): the page behind the layout takes its background. */
export function applyDocumentBrand(key: ProductBrandKey | 'gullylabs' | null) {
  if (typeof document === 'undefined' || !key) return
  document.documentElement.dataset.productBrand = key
}
