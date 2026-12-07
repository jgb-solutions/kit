import { Linking, Platform } from 'react-native'
import type { JgbProduct } from '../feed'

export type OpenProductOptions = {
  /** Opens the product's website; defaults to the phone's browser (`Linking.openURL`). Pass the in-app browser to keep people in the app. */
  openWebsite?: (url: string) => void | Promise<void>
}

/**
 * Opens another JGB product: its app when it's installed (its link scheme, from the feed), else its
 * store page once the app is published, else its website. Opening a scheme no app handles fails
 * without a prompt on iOS and Android, so no list of schemes is needed in the app's config.
 */
export async function openProduct(product: JgbProduct, options: OpenProductOptions = {}): Promise<void> {
  if (product.app) {
    try {
      await Linking.openURL(`${product.app.scheme}://`)
      return
    } catch {
      // Not installed.
    }
    const store = Platform.OS === 'ios' ? product.app.appStore : Platform.OS === 'android' ? product.app.googlePlay : null
    if (store) {
      try {
        await Linking.openURL(store)
        return
      } catch {
        // No store app (an emulator): the website below.
      }
    }
  }
  if (options.openWebsite) await options.openWebsite(product.url)
  else await Linking.openURL(product.url)
}
