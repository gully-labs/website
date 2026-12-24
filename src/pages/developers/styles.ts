/* Class strings shared by the app's pages. On app.gullylabs.xyz the gls- classes of the shared kit (public/gully-v2
   shell.css, outside Tailwind's layers, so it wins) draw them; the utilities after them are what the few other hosts
   that reuse these parts (the checkout, chain orders, admin) draw, where the kit sheet is not loaded. */

export const card = 'gls-pane flex min-w-0 flex-col gap-5 rounded-card border border-line bg-surface p-6 max-[600px]:p-4'
export const cardTitle = 'm-0 text-[18px] leading-tight font-semibold text-ink'
export const sub = 'text-[12px] text-faint'
export const input = 'h-11 w-full rounded-input border border-line-strong bg-bg px-3 text-[15px] text-ink outline-none transition-colors focus:border-gold'
export const iconBtn = 'gls-btn inline-flex min-h-10 items-center gap-2 rounded-btn border border-line-strong px-3 text-[13px] text-ink-2 transition-colors hover:border-gold hover:text-ink disabled:opacity-50'
export const rise = (i: number) => ({ animation: `gl-rise .45s ${i * 0.05}s ease both` })


/** A console panel: the kit's card radius with 16px padding. */
export const panel = 'gls-pane flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-4'
/** The one page title of every app page (ServiceHeader; the kit draws it at 30 px). */
export const pageTitle = 'm-0 text-[20px] leading-tight font-semibold text-ink'
export const panelTitle = 'm-0 text-[15px] leading-tight font-semibold text-ink'
/** Small grey label above a value. */
export const label = 'text-[12px] text-dim'
/** A quiet note line. Words are in Inter; the mono face is for figures, addresses, keys and code only. */
export const mono = 'text-[12px] text-faint tabular-nums'

const pillBase = 'gls-btn inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50'
export const pillGold = `${pillBase} gls-primary bg-gold text-bg hover:bg-gold-hover`
export const pillLine = `${pillBase} border border-line-strong bg-transparent font-medium text-ink hover:border-gold`
export const pillGoldLine = `${pillBase} border border-gold-line text-gold hover:border-gold`
export const pillDanger = `${pillBase} hub-danger bg-error text-bg hover:opacity-90`
/** Small secondary action (still 44px tall on touch). */
export const pillSm = 'gls-btn inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-line-strong px-3 text-[13px] text-ink-2 transition-colors hover:border-gold hover:text-ink disabled:cursor-not-allowed disabled:opacity-50'

/** A choice chip (radio or toggle). */
export const chip = (on: boolean, monoFont = false) =>
  `gls-btn hub-chip inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-3 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${monoFont ? 'font-mono' : ''} ${on ? 'hub-on border-gold bg-gold text-bg' : 'border-line-strong bg-transparent text-ink-2 hover:border-gold hover:text-ink'}`

/** Series colours for API keys, in account order: the kit's categorical series (tokens.css --c1 to --c5), then its soft
    blue. 429s are always the error red. */
export const KEY_COLORS = ['#6F8DDF', '#E76624', '#00A888', '#D28E05', '#E24D8B', '#9DB2EC']
export const LIMITED_COLOR = '#FF8A7A'
export const BLUE = '#6F8DDF'
export const keyColor = (i: number) => KEY_COLORS[Math.max(0, i) % KEY_COLORS.length]
