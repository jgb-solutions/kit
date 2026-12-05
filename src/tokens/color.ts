/**
 * Colour maths for the tokens: reading `oklch()` and hex colours, WCAG 2 contrast, `color-mix(in oklab, …)`
 * as the stylesheet does it, and hex output for React Native. No imports, so it runs anywhere.
 */

/** sRGB, each channel 0 to 1, with alpha 0 to 1. */
export type Rgb = { r: number; g: number; b: number; a: number }
type Lab = { l: number; a: number; b: number; alpha: number }

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value))
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

function labToRgb({ l, a, b, alpha }: Lab): Rgb {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return {
    r: clamp(toGamma(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_)),
    g: clamp(toGamma(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_)),
    b: clamp(toGamma(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_)),
    a: alpha,
  }
}

function rgbToLab({ r, g, b, a }: Rgb): Lab {
  const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)]
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    alpha: a,
  }
}

const number = (text: string, percentOf: number) =>
  text.endsWith('%') ? (Number.parseFloat(text) / 100) * percentOf : Number.parseFloat(text)

/** Reads `oklch(L C H)`, `oklch(L C H / A)`, `#rgb`, `#rrggbb` or `#rrggbbaa`; null for anything else. */
export function parseColor(input: string): Rgb | null {
  const text = input.trim().toLowerCase()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text)?.[1]
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
    const at = (index: number) => Number.parseInt(full.slice(index, index + 2), 16) / 255
    return { r: at(0), g: at(2), b: at(4), a: full.length === 8 ? at(6) : 1 }
  }
  const oklch = /^oklch\(\s*([\d.]+%?)\s+([\d.]+%?)\s+([\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+%?)\s*)?\)$/.exec(text)
  if (!oklch) return null
  const [, l = '', c = '', h = '', alpha] = oklch
  const chroma = number(c, 0.4)
  const hue = (Number.parseFloat(h) * Math.PI) / 180
  const values = [number(l, 1), chroma, hue, alpha === undefined ? 1 : number(alpha, 1)]
  if (values.some((value) => Number.isNaN(value))) return null
  return labToRgb({ l: clamp(values[0]!), a: chroma * Math.cos(hue), b: chroma * Math.sin(hue), alpha: clamp(values[3]!) })
}

/** `#rrggbb`, or `#rrggbbaa` when the colour isn't opaque. What React Native reads. */
export function toHex(color: Rgb): string {
  const part = (value: number) =>
    Math.round(clamp(value) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${part(color.r)}${part(color.g)}${part(color.b)}${color.a < 1 ? part(color.a) : ''}`
}

/** Relative luminance (WCAG 2.x) of an opaque colour. */
export function luminance({ r, g, b }: Rgb): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

/** The contrast ratio of two opaque colours, 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** `color-mix(in oklab, a <percent>%, b)`, for opaque colours: `percent` of `a`, the rest of `b`. */
export function mix(a: Rgb, percent: number, b: Rgb): Rgb {
  const [la, lb] = [rgbToLab(a), rgbToLab(b)]
  const t = clamp(percent / 100)
  const blend = (x: number, y: number) => x * t + y * (1 - t)
  return labToRgb({ l: blend(la.l, lb.l), a: blend(la.a, lb.a), b: blend(la.b, lb.b), alpha: 1 })
}

/** How far apart two colours look (the distance in Oklab; about 0.02 is just noticeable). */
export function distance(a: Rgb, b: Rgb): number {
  const [la, lb] = [rgbToLab(a), rgbToLab(b)]
  return Math.hypot(la.l - lb.l, la.a - lb.a, la.b - lb.b)
}
