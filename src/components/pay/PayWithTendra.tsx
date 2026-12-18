import { PAY_WITH_TENDRA, TENDRA_BRAND_ON } from '../../data/productBrands.ts'

/* The official "Pay with Tendra" button (Tendra kit buttons/pay-with-tendra-m-dark.svg, byte-identical at
   public/brand/tendra/buttons/, 210 x 44: the 44 px tap target). Drawn only when the build has TENDRA_BRAND on
   (VITE_TENDRA_BRAND, src/data/productBrands.ts); with it off every pay button stays exactly as it was. The link or
   button around it keeps its own target (the gullypay.xyz checkout), only the art changes. */

/** True when pay buttons draw the official Pay with Tendra art. */
export const PAY_WITH_TENDRA_ON = TENDRA_BRAND_ON

/** The kit's button art. `alt` is the accessible name; pass "" when the surrounding link carries an aria-label. */
export function PayWithTendraArt({ alt = 'Pay with Tendra', className = '' }: { alt?: string; className?: string }) {
  const { src, w, h } = PAY_WITH_TENDRA
  return <img src={src} alt={alt} width={w} height={h} decoding="async" draggable={false} className={`block max-w-full ${className}`} style={{ width: w, height: h }} data-pay-with="tendra" />
}

/** Classes for a link or button that holds only the art: no fill of its own, the site's focus ring, 44 px tall. */
export const PAY_WITH_TENDRA_WRAP =
  'inline-flex min-h-11 cursor-pointer items-center self-start rounded-[2px] border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:cursor-not-allowed disabled:opacity-50'
