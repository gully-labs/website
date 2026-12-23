/* The tracker's gap colours: teal above fair, vermilion below (a colour-blind-safe pair), darker on the light theme so a
   figure reads at 4.5:1 on white, and the ink that reads best on a filled tile. No imports, so a test can run it as is. */
export const gapPair = (light: boolean) => (light ? { up: '#0B6E8C', down: '#B8321F' } : { up: '#20a0c4', down: '#ff6b81' })

export const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
const lum = (c: string) => {
  const [r, g, b] = hex(c).map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** WCAG contrast between two `#rrggbb` colours. */
export const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
/** Whichever of the two inks contrasts more with the fill: the theme's background and text swap lightness between themes. */
export const readableOn = (fill: string, a: string, b: string) => (contrast(fill, a) >= contrast(fill, b) ? a : b)
