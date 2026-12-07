/**
 * kit/products/native: the "More from JGB Solutions" screen for the Expo apps. A hero, every JGB product
 * by category (read live from https://jgb.solutions/products.json, without the app itself), each card
 * opening the product's app when it's installed, else its store page or website, then the JGB credit.
 * Plain React Native and react-native-svg (the logo): no native module, so it ships over the air. The
 * app passes its colours, words, icon and, for the feed's SVG icons, an image component (expo-image).
 */
export * from './native/index'
