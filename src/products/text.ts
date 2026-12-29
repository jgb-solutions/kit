import type { Locale } from '../i18n'

/**
 * Every word the JGB products screen shows, in the kit's four languages. Pass `productsText(locale, appName)`,
 * or change a few lines: `{ ...productsText('fr', 'Musivo'), intro: '…' }`. An app with more languages
 * builds the whole object from its own messages.
 */
export type ProductsText = {
  /**
   * The language these words are in ("fr"), so the screen picks each product's tagline in it
   * (productTagline). Optional: without it, the English taglines show.
   */
  locale?: string
  /** The screen's heading. */
  moreFrom: string
  /** The line under it. */
  intro: string
  /** The credit line's small words, above the logo. */
  productOf: string
  /** The credit's label for screen readers. */
  productOfLabel: string
  productOfHint: string
  /** What a tap does: when the product has an app, and when it only has a website. */
  hintApp: string
  hintWeb: string
  /** A store badge's label for screen readers. Optional: without them, the English words. */
  getOnGooglePlay?: (name: string) => string
  getOnAmazonAppstore?: (name: string) => string
  /** The small badge on each card. */
  badgeApp: string
  badgeOpen: string
  /** A card's label for screen readers. */
  productLabel: (name: string, tagline: string) => string
  /** The feed names categories in English; known ones are translated here, others show as they are. */
  categories: Record<string, string>
  /** While the list loads, when it can't, and the retry button. */
  loading: string
  errorTitle: string
  retry: string
}

const en = (app: string): ProductsText => ({
  moreFrom: 'More from JGB Solutions',
  intro: `Apps, sites and games from the team behind ${app}. Tap one to open it: its app if you have it, otherwise its website.`,
  productOf: 'A product of',
  productOfLabel: 'A product of JGB Solutions',
  productOfHint: 'Opens jgb.solutions',
  hintApp: 'Opens its app if it’s installed, otherwise its website',
  hintWeb: 'Opens its website',
  getOnGooglePlay: (name) => `Get ${name} on Google Play`,
  getOnAmazonAppstore: (name) => `Get ${name} at Amazon Appstore`,
  badgeApp: 'App',
  badgeOpen: 'Open',
  productLabel: (name, tagline) => `${name}: ${tagline}`,
  categories: {
    Apps: 'Apps',
    Entertainment: 'Entertainment',
    Games: 'Games',
    Media: 'Media',
    Podcasts: 'Podcasts',
    Reference: 'Reference',
    Tools: 'Tools',
  },
  loading: 'Loading the products',
  errorTitle: 'The list can’t be loaded right now.',
  retry: 'Try again',
})

const fr = (app: string): ProductsText => ({
  moreFrom: 'Plus de JGB Solutions',
  intro: `Des applis, des sites et des jeux de l’équipe derrière ${app}. Touchez-en un pour l’ouvrir : son appli si vous l’avez, sinon son site web.`,
  productOf: 'Un produit de',
  productOfLabel: 'Un produit de JGB Solutions',
  productOfHint: 'Ouvre jgb.solutions',
  hintApp: 'Ouvre son appli si elle est installée, sinon son site web',
  hintWeb: 'Ouvre son site web',
  getOnGooglePlay: (name) => `Téléchargez ${name} sur Google Play`,
  getOnAmazonAppstore: (name) => `Téléchargez ${name} sur l’Amazon Appstore`,
  badgeApp: 'Appli',
  badgeOpen: 'Ouvrir',
  productLabel: (name, tagline) => `${name} : ${tagline}`,
  categories: {
    Apps: 'Applis',
    Entertainment: 'Divertissement',
    Games: 'Jeux',
    Media: 'Médias',
    Podcasts: 'Podcasts',
    Reference: 'Référence',
    Tools: 'Outils',
  },
  loading: 'Chargement des produits',
  errorTitle: 'La liste ne peut pas être chargée pour le moment.',
  retry: 'Réessayer',
})

const es = (app: string): ProductsText => ({
  moreFrom: 'Más de JGB Solutions',
  intro: `Apps, sitios y juegos del equipo que hace ${app}. Toca uno para abrirlo: su app si la tienes y, si no, su sitio web.`,
  productOf: 'Un producto de',
  productOfLabel: 'Un producto de JGB Solutions',
  productOfHint: 'Abre jgb.solutions',
  hintApp: 'Abre su app si está instalada y, si no, su sitio web',
  hintWeb: 'Abre su sitio web',
  getOnGooglePlay: (name) => `Consigue ${name} en Google Play`,
  getOnAmazonAppstore: (name) => `Consigue ${name} en Amazon Appstore`,
  badgeApp: 'App',
  badgeOpen: 'Abrir',
  productLabel: (name, tagline) => `${name}: ${tagline}`,
  categories: {
    Apps: 'Apps',
    Entertainment: 'Entretenimiento',
    Games: 'Juegos',
    Media: 'Medios',
    Podcasts: 'Pódcasts',
    Reference: 'Referencia',
    Tools: 'Herramientas',
  },
  loading: 'Cargando los productos',
  errorTitle: 'No se puede cargar la lista ahora.',
  retry: 'Reintentar',
})

const ht = (app: string): ProductsText => ({
  moreFrom: 'Plis bagay JGB Solutions fè',
  intro: `Aplikasyon, sit entènèt ak jwèt ekip ki fè ${app} la. Peze sou youn pou louvri l: aplikasyon an si w genyen l, sinon sit entènèt li.`,
  productOf: 'Yon pwodui',
  productOfLabel: 'Yon pwodui JGB Solutions',
  productOfHint: 'Louvri jgb.solutions',
  hintApp: 'Louvri aplikasyon an si l enstale, sinon sit entènèt li',
  hintWeb: 'Louvri sit entènèt li',
  getOnGooglePlay: (name) => `Telechaje ${name} sou Google Play`,
  getOnAmazonAppstore: (name) => `Telechaje ${name} sou Amazon Appstore`,
  badgeApp: 'App',
  badgeOpen: 'Louvri',
  productLabel: (name, tagline) => `${name}: ${tagline}`,
  categories: {
    Apps: 'Aplikasyon',
    Entertainment: 'Amizman',
    Games: 'Jwèt',
    Media: 'Medya',
    Podcasts: 'Podkas',
    Reference: 'Referans',
    Tools: 'Zouti',
  },
  loading: 'N ap chaje pwodui yo',
  errorTitle: 'Lis la pa ka chaje kounye a.',
  retry: 'Eseye ankò',
})

export const PRODUCTS_TEXT: Record<Locale, (app: string) => ProductsText> = { en, fr, es, ht }

const TEXT_LOCALES: readonly Locale[] = ['en', 'fr', 'es', 'ht']

/** The screen's words in `locale` (English for any other value), naming `app` in the intro. */
export const productsText = (locale: string, app: string): ProductsText => {
  const known = TEXT_LOCALES.find((code) => code === locale) ?? 'en'
  return { ...PRODUCTS_TEXT[known](app), locale: known }
}
