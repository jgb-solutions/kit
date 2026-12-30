import { useMemo, type ReactNode } from 'react'
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, Text, View } from 'react-native'
import { SvgXml } from 'react-native-svg'
import { byCategory, productTagline, type JgbProduct } from '../feed'
import { JGB_LOGO, jgbLogoSvg } from '../logo'
import type { ProductsText } from '../text'
import { openProduct, type OpenProductOptions } from './open'
import { hasStoreBadges, StoreBadges } from './store-badges'
import { useJgbProducts, type ProductsStatus } from './use-products'

/** The colours and spacing the products screen paints with: the app passes its own. */
export type ProductsTheme = {
  colors: {
    page: string
    /** A card. */
    surface: string
    /** A pressed card, the badge, an icon's tile. */
    raised: string
    /** Card and hero edges. */
    line: string
    text: string
    muted: string
    /** The badge's words and icon, the retry button. */
    accent: string
    /** The hero's gradient, top left to bottom right (the page colour is added last). */
    heroFrom: string
    heroTo: string
    /** The logo's letters; its word stays JGB orange. */
    logoMark: string
  }
  /** Side padding, and the gap between the hero and each group. */
  pagePadding: number
  sectionGap: number
}

export const productsDark: ProductsTheme = {
  colors: {
    page: '#0b0b0e',
    surface: '#15151a',
    raised: '#212127',
    line: 'rgba(238, 238, 241, 0.1)',
    text: '#eeeef1',
    muted: '#aaaab2',
    accent: '#9db0f2',
    heroFrom: 'rgba(47, 84, 200, 0.28)',
    heroTo: 'rgba(247, 150, 29, 0.16)',
    logoMark: '#ffffff',
  },
  pagePadding: 16,
  sectionGap: 32,
}

export type ProductsShowcaseProps = {
  products: readonly JgbProduct[]
  status?: ProductsStatus
  onRetry?: () => void
  theme?: ProductsTheme
  text: ProductsText
  /** The small "opens elsewhere" icon in each card's badge, drawn with the app's icon set. */
  openIcon?: ReactNode
  /** A product's icon. The feed's icons are mostly SVG, which React Native's Image can't draw: pass expo-image. Defaults to its initial on a tile. */
  renderIcon?: (product: JgbProduct, size: number) => ReactNode
  /** Where a tap goes; defaults to openProduct (its app, its store page, else its website). */
  onOpen?: (product: JgbProduct) => void
  /** Where the credit goes; defaults to https://jgb.solutions in the browser. */
  onOpenCredit?: () => void
  /** Passed to the default onOpen. */
  openOptions?: OpenProductOptions
}

/** The JGB Solutions logo, `width` points wide. */
export function JgbLogo({ width, mark }: { width: number; mark?: string }) {
  const xml = useMemo(() => jgbLogoSvg({ mark }), [mark])
  return <SvgXml xml={xml} width={width} height={(width * JGB_LOGO.height) / JGB_LOGO.width} accessible={false} />
}

/** A product's initial on a tile: the icon while there's none, or where the app draws no images. */
export function ProductInitial({ product, size, theme = productsDark }: { product: JgbProduct; size: number; theme?: ProductsTheme }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.26,
        borderCurve: 'continuous',
        backgroundColor: theme.colors.raised,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: theme.colors.text, fontSize: size * 0.45, fontWeight: '800' }}>{product.name.slice(0, 1)}</Text>
    </View>
  )
}

/** The default icon: a PNG through React Native's Image, anything else as its initial. */
function defaultIcon(theme: ProductsTheme) {
  return function DefaultIcon(product: JgbProduct, size: number): ReactNode {
    if (product.icon && /\.png$/.test(product.icon))
      return (
        <Image
          source={{ uri: product.icon }}
          style={{ width: size, height: size, borderRadius: size * 0.26, backgroundColor: theme.colors.raised }}
          accessible={false}
        />
      )
    return <ProductInitial product={product} size={size} theme={theme} />
  }
}

/** A card's padding, its icon's size and the space between its parts. */
const CARD_PADDING = 14
const ICON = 56
const ROW_GAP = 14

function ProductCard({
  product,
  theme,
  text,
  openIcon,
  icon,
  onOpen,
}: {
  product: JgbProduct
  theme: ProductsTheme
  text: ProductsText
  openIcon: ReactNode
  icon: (product: JgbProduct, size: number) => ReactNode
  onOpen: (product: JgbProduct) => void
}) {
  const { colors } = theme
  const hasApp = product.app !== null
  const tagline = productTagline(product, text.locale)
  const words = (
    <View style={{ flex: 1, gap: 3 }}>
      <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800' }}>{product.name}</Text>
      <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 19 }}>{tagline}</Text>
    </View>
  )
  const badge = (
    <View
      style={{
        paddingHorizontal: 12,
        minHeight: 32,
        borderRadius: 999,
        backgroundColor: colors.raised,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
      }}
    >
      <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '800' }}>{hasApp ? text.badgeApp : text.badgeOpen}</Text>
      {openIcon}
    </View>
  )
  const link = {
    accessibilityRole: 'link' as const,
    accessibilityLabel: text.productLabel(product.name, tagline),
    accessibilityHint: hasApp ? text.hintApp : text.hintWeb,
    onPress: () => onOpen(product),
    android_ripple: { color: colors.raised },
  }
  const card = {
    borderRadius: 20,
    borderCurve: 'continuous' as const,
    overflow: 'hidden' as const,
    borderWidth: 1,
    borderColor: colors.line,
  }
  const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: ROW_GAP }

  if (!hasStoreBadges(product))
    return (
      <Pressable
        {...link}
        style={({ pressed }) => ({
          ...card,
          ...row,
          padding: CARD_PADDING,
          minHeight: 84,
          backgroundColor: pressed ? colors.raised : colors.surface,
        })}
      >
        {icon(product, ICON)}
        {words}
        {badge}
      </Pressable>
    )

  // With store badges, the card's link lies behind its content instead of around it: a tap on a badge reaches only the
  // badge's store, a tap anywhere else reaches the card, and a screen reader finds all three.
  return (
    <View style={{ ...card, backgroundColor: colors.surface }}>
      <Pressable
        {...link}
        style={({ pressed }) => ({
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          backgroundColor: pressed ? colors.raised : 'transparent',
        })}
      />
      <View pointerEvents="box-none" style={{ padding: CARD_PADDING, paddingBottom: CARD_PADDING - 4, gap: 6 }}>
        <View pointerEvents="none" style={row}>
          {icon(product, ICON)}
          {words}
          {badge}
        </View>
        <View pointerEvents="box-none" style={{ paddingLeft: ICON + ROW_GAP }}>
          <StoreBadges product={product} text={text} />
        </View>
      </View>
    </View>
  )
}

/** "A product of JGB Solutions", with the logo: opens jgb.solutions. */
export function JgbCredit({
  theme = productsDark,
  text,
  onPress,
}: {
  theme?: ProductsTheme
  text: ProductsText
  onPress?: (() => void) | undefined
}) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={text.productOfLabel}
      accessibilityHint={text.productOfHint}
      onPress={onPress ?? (() => void Linking.openURL('https://jgb.solutions'))}
      style={({ pressed }) => ({ alignSelf: 'center', alignItems: 'center', gap: 10, padding: 16, opacity: pressed ? 0.7 : 1 })}
    >
      <Text style={{ color: theme.colors.muted, fontSize: 12, fontWeight: '700', letterSpacing: 2 }}>{text.productOf}</Text>
      <JgbLogo width={150} mark={theme.colors.logoMark} />
    </Pressable>
  )
}

/**
 * The "More from JGB Solutions" content: a hero, every product by category, then the credit. Goes
 * inside the app's own ScrollView (the More tab of Top Facts), or use JgbProductsScreen for a whole screen.
 */
export function ProductsShowcase({
  products,
  status = 'ready',
  onRetry,
  theme = productsDark,
  text,
  openIcon = null,
  renderIcon,
  onOpen,
  onOpenCredit,
  openOptions,
}: ProductsShowcaseProps) {
  const { colors, pagePadding, sectionGap } = theme
  const icon = renderIcon ?? defaultIcon(theme)
  const open = onOpen ?? ((product: JgbProduct) => void openProduct(product, openOptions))
  return (
    <View style={{ gap: sectionGap }}>
      <View
        style={{
          marginHorizontal: pagePadding,
          padding: 22,
          borderRadius: 24,
          borderCurve: 'continuous',
          gap: 12,
          borderWidth: 1,
          borderColor: colors.line,
          backgroundColor: colors.page,
          experimental_backgroundImage: `linear-gradient(135deg, ${colors.heroFrom}, ${colors.heroTo}, ${colors.page})`,
        }}
      >
        <JgbLogo width={170} mark={colors.logoMark} />
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 26, fontWeight: '900' }}>
          {text.moreFrom}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 15, lineHeight: 22 }}>{text.intro}</Text>
      </View>
      {status === 'loading' ? (
        <View accessible accessibilityLabel={text.loading} style={{ paddingVertical: 32, alignItems: 'center' }}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : status === 'error' ? (
        <View style={{ paddingHorizontal: pagePadding, alignItems: 'center', gap: 12 }}>
          <Text selectable style={{ color: colors.muted, fontSize: 15, textAlign: 'center' }}>
            {text.errorTitle}
          </Text>
          {onRetry ? (
            <Pressable
              accessibilityRole="button"
              onPress={onRetry}
              style={({ pressed }) => ({
                minHeight: 44,
                paddingHorizontal: 20,
                justifyContent: 'center',
                borderRadius: 999,
                backgroundColor: pressed ? colors.raised : colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
              })}
            >
              <Text style={{ color: colors.accent, fontSize: 15, fontWeight: '700' }}>{text.retry}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        byCategory(products).map(({ category, products: items }) => (
          <View key={category} style={{ gap: 10, paddingHorizontal: pagePadding }}>
            <Text accessibilityRole="header" style={{ color: colors.muted, fontSize: 13, fontWeight: '800', letterSpacing: 1.5 }}>
              {text.categories[category] ?? category}
            </Text>
            {items.map((product) => (
              <ProductCard key={product.id} product={product} theme={theme} text={text} openIcon={openIcon} icon={icon} onOpen={open} />
            ))}
          </View>
        ))
      )}
      <JgbCredit theme={theme} text={text} onPress={onOpenCredit} />
    </View>
  )
}

export type JgbProductsScreenProps = Omit<ProductsShowcaseProps, 'products' | 'status' | 'onRetry'> & {
  /** The app's own id in the feed (`musivo`, `on-air`…), so it isn't listed. */
  currentId: string
  /** A copy of the feed bundled with the app, shown while the live one loads. */
  initial?: readonly JgbProduct[] | undefined
}

/** A whole screen: the live list (without the app itself) in a ScrollView under the app's header. */
export function JgbProductsScreen({ currentId, initial, theme = productsDark, ...rest }: JgbProductsScreenProps) {
  const { products, status, retry } = useJgbProducts(currentId, { initial })
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: theme.colors.page }}
      contentContainerStyle={{ paddingTop: theme.pagePadding, paddingBottom: theme.sectionGap }}
    >
      <ProductsShowcase products={products} status={status} onRetry={retry} theme={theme} {...rest} />
    </ScrollView>
  )
}
