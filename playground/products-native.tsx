import { createRoot } from 'react-dom/client'
import { Image, ScrollView, View } from 'react-native'
import { parseProductsFeed, productsDark, ProductsShowcase, productsText, type ProductsTheme } from '../src/products/native'

/** The "More from JGB Solutions" screen on react-native-web, for review screenshots: `?lang=fr&theme=light`. */
const params = new URLSearchParams(location.search)
const product = (id: string, name: string, tagline: string, app: object) => ({
  id,
  name,
  tagline,
  url: `https://${id}.jgb.solutions/`,
  kind: 'web-app',
  category: 'Entertainment',
  icon: `https://jgb.solutions/assets/images/products/${id}.svg`,
  app,
})
const app = (id: string, extra: object = {}) => ({
  scheme: id,
  ios: `solutions.jgb.${id}`,
  android: `solutions.jgb.${id}`,
  appStore: null,
  googlePlay: `https://play.google.com/store/apps/details?id=solutions.jgb.${id}`,
  ...extra,
})
const products = parseProductsFeed({
  version: 1,
  products: [
    product('cinetta', 'Cinetta', 'Where to watch any title', app('cinetta')),
    product('on-air', 'OnAir', 'Live TV, radio and podcasts', app('onair', { amazonAppstore: 'https://www.amazon.com/dp/B0HXT5TVJM' })),
    product('musivo', 'Musivo', 'Any song, artist or album', app('musivo')),
  ],
})

const light: ProductsTheme = {
  ...productsDark,
  colors: {
    page: '#f6f6f8',
    surface: '#ffffff',
    raised: '#ececf1',
    line: 'rgba(20, 20, 30, 0.12)',
    text: '#15151a',
    muted: '#565660',
    accent: '#2f54c8',
    heroFrom: 'rgba(47, 84, 200, 0.14)',
    heroTo: 'rgba(247, 150, 29, 0.14)',
    logoMark: '#15151a',
  },
}
const theme = params.get('theme') === 'light' ? light : productsDark

function Playground() {
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.page }}>
      <ScrollView contentContainerStyle={{ paddingVertical: 16 }}>
        <ProductsShowcase
          products={products}
          theme={theme}
          text={productsText(params.get('lang') ?? 'en', 'Musivo')}
          renderIcon={(item, size) => <Image source={{ uri: item.icon ?? '' }} style={{ width: size, height: size }} />}
        />
      </ScrollView>
    </View>
  )
}

createRoot(document.getElementById('root')!).render(<Playground />)
