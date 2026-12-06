import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { titleRoom } from '../rules'
import { closeSearch, openDrawer, openSearch, useDrawerOpen, useSearchOpen, useSearchQuery } from '../store'
import { useShell } from './context'

/** 44×44 header button, dimmed while pressed, ripple on Android. */
const styles = StyleSheet.create({
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  titleText: { fontSize: 20, fontWeight: '700' },
})

/**
 * The account button, last in every header: the person's avatar when signed in (`avatar`), the
 * account icon otherwise. Opens the side menu. `name`: who is signed in, for its label.
 */
export function DrawerButton({ avatar, name, size = 30 }: { avatar?: ReactNode; name?: string | null | undefined; size?: number }) {
  const { theme, text, icon } = useShell()
  const expanded = useDrawerOpen()
  return (
    <Pressable
      onPress={openDrawer}
      accessibilityRole="button"
      accessibilityLabel={name ? text.openMenuFor(name) : text.openMenu}
      accessibilityState={{ expanded }}
      hitSlop={6}
      android_ripple={{ color: theme.ripple, borderless: true, radius: 22 }}
      style={({ pressed }) => [styles.button, pressed ? styles.pressed : null]}
    >
      {avatar ?? icon('account', size - 4, theme.colors.text)}
    </Pressable>
  )
}

/** Search, one tap away: opens (or closes) the search bar under this header. `pathname`: the screen showing. */
export function SearchButton({ pathname }: { pathname: string }) {
  const { theme, text, icon } = useShell()
  const expanded = useSearchOpen()
  return (
    <Pressable
      onPress={() => (expanded ? closeSearch() : openSearch(pathname))}
      accessibilityRole="button"
      accessibilityLabel={text.search}
      accessibilityState={{ expanded }}
      hitSlop={6}
      android_ripple={{ color: theme.ripple, borderless: true, radius: 22 }}
      style={({ pressed }) => [styles.button, pressed ? styles.pressed : null]}
    >
      {/* Accent while search is open under the header; a second tap closes it. */}
      {icon('search', 24, expanded ? theme.colors.accent : theme.colors.text)}
    </Pressable>
  )
}

/** Every header's right side: search, then the account button, always last. */
export function HeaderActions({
  pathname,
  search = true,
  account = true,
  avatar,
  name,
}: {
  pathname: string
  search?: boolean
  account?: boolean
  avatar?: ReactNode
  name?: string | null | undefined
}) {
  return (
    <View style={styles.actions}>
      {search ? <SearchButton pathname={pathname} /> : null}
      {account ? <DrawerButton avatar={avatar} name={name} /> : null}
    </View>
  )
}

/**
 * Every header's title, on the left after the app's mark (`before`) or Back (`back`): the screen's
 * name, or "Searching “…”" while the search bar is open (the settled query, so it doesn't change on
 * every keystroke). Cut short with "…" so it never runs under the buttons.
 */
export function HeaderTitle({ children, before, back = false }: { children: string; before?: ReactNode; back?: boolean }) {
  const { theme, text } = useShell()
  const { width } = useWindowDimensions()
  const searching = useSearchOpen()
  const query = useSearchQuery()
  const title = searching ? (query ? text.searching(query) : text.search) : children
  const room = titleRoom(width, { back, before: before != null })
  return (
    <View style={styles.title}>
      {before}
      <Text numberOfLines={1} accessibilityRole="header" style={[styles.titleText, { maxWidth: room, color: theme.colors.text }]}>
        {title}
      </Text>
    </View>
  )
}
