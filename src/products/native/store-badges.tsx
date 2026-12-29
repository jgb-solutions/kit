import { Image, Linking, Platform, Pressable, View } from 'react-native'
import type { JgbProduct } from '../feed'
import { productsText, type ProductsText } from '../text'

const BADGES = 'https://jgb.solutions/assets/images/badges/'
/** The badges' visible height, the same for both stores. */
const HEIGHT = 40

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
 * The store badges under the card of a product that is also on the Amazon Appstore, each opening its store when tapped.
 * Nothing for the other products, and nothing on iOS (Apple doesn't allow other stores to be named in an app).
 */
export function StoreBadges({ product, text }: { product: JgbProduct; text: ProductsText }) {
  const amazon = product.app?.amazonAppstore
  if (!amazon || Platform.OS === 'ios') return null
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
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
      {stores.map(({ url, art: badge, label }) =>
        url ? (
          <Pressable
            key={url}
            accessibilityRole="link"
            accessibilityLabel={label}
            hitSlop={2}
            onPress={() => void Linking.openURL(url)}
            style={({ pressed }) => ({ height: HEIGHT, justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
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
