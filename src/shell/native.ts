/**
 * kit/shell/native: the app shell for content-heavy Expo apps with accounts. A header with the screen's
 * title and, on the right, search and the account button; a side menu from the right; and search in
 * place under the header, with "All" plus up to three content types as chips. Plain React Native
 * (Modal, Animated, PanResponder): no native module, so it ships over the air. The app passes its
 * colours, words, icons, content types, menu rows and search.
 */
export * from './native/index'
