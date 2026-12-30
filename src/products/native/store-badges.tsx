import { Image, Linking, Platform, Pressable, View } from 'react-native'
import type { JgbProduct } from '../feed'
import { productsText, type ProductsText } from '../text'

const BADGES = 'https://jgb.solutions/assets/images/badges/'
/** The badges' visible height, the same for both stores. */
const HEIGHT = 40
/** Each badge's touch height. One under the other, it leaves 8 px of visible space between them. */
const TOUCH = 48

/**
 * Each store's official badge as jgb.solutions serves it (the feed's `badges`), unaltered and only scaled. The English
 * Google Play file and Amazon's have no clear space; the French Google Play file has some above and below (192 of its
 * 250 px are the badge), so it is drawn taller and that space is taken back.
 */
const art = (file: string, width: number, height: number, visible = height) => {
  const scale = HEIGHT / visible
  return { uri: BADGES + file, width: width * scale, height: height * scale, inset: ((height - visible) * scale) / 2 }
}
const googlePlayArt = (locale: string | undefined) =>
  locale === 'fr' ? art('google-play-fr.png', 646, 250, 192) : art('google-play.png', 564, 168)
const AMAZON_ART = art('amazon-appstore-black.png', 572, 168)

/**
 * Whether a product's card shows store badges: it is also on the Amazon Appstore, and this isn't iOS (Apple doesn't
 * allow other stores to be named in an app).
 */
export const hasStoreBadges = (product: JgbProduct): boolean => Boolean(product.app?.amazonAppstore) && Platform.OS !== 'ios'

/** A product's store badges, inside its card: each opens its store when tapped. */
export function StoreBadges({ product, text }: { product: JgbProduct; text: ProductsText }) {
  const amazon = product.app?.amazonAppstore
  if (!amazon || !hasStoreBadges(product)) return null
  const words = productsText(text.locale ?? 'en', product.name)
  const stores = [
    {
      url: product.app?.googlePlay,
      art: googlePlayArt(text.locale),
      label: (text.getOnGooglePlay ?? words.getOnGooglePlay)?.(product.name),
    },
    { url: amazon, art: AMAZON_ART, label: (text.getOnAmazonAppstore ?? words.getOnAmazonAppstore)?.(product.name) },
  ]
  return (
    <View pointerEvents="box-none" style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 }}>
      {stores.map(({ url, art: badge, label }) =>
        url ? (
          <Pressable
            key={url}
            accessibilityRole="link"
            accessibilityLabel={label}
            onPress={() => void Linking.openURL(url)}
            style={({ pressed }) => ({ height: TOUCH, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
          >
            <Image
              source={{ uri: badge.uri }}
              style={{ width: badge.width, height: badge.height, marginVertical: -badge.inset }}
              accessible={false}
            />
          </Pressable>
        ) : null,
      )}
    </View>
  )
}
