import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Easing,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { closeDrawer, useDrawerOpen } from '../store'
import { useShell } from './context'

/** One row of the menu. `onPress` runs once the menu has slid shut (navigating during the slide can drop a push on iOS). */
export type DrawerItem = {
  key: string
  /** An icon name the app's ShellIcon draws. */
  icon: string
  label: string
  /** Shown at the row's end (the current language, say). */
  value?: string | undefined
  /** `link` for rows that leave the app (a web page, the store). */
  role?: 'button' | 'link' | undefined
  /** Accent colour, for signing out. */
  danger?: boolean | undefined
  onPress: () => void
}

/** The menu's top row: who is signed in (or an invitation to sign in), opening the account screen. */
export type DrawerHeader = {
  title: string
  subtitle?: string | null | undefined
  /** The avatar when signed in; the account icon in a circle otherwise. */
  avatar?: ReactNode
  /** Its screen-reader label. */
  label: string
  onPress: () => void
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.6)' },
  panel: { position: 'absolute', top: 0, bottom: 0, right: 0, borderTopLeftRadius: 20, borderBottomLeftRadius: 20, borderLeftWidth: 1 },
  scroll: { paddingBottom: 8 },
  header: { minHeight: 72, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, gap: 2 },
  title: { fontSize: 18, fontWeight: '700' },
  subtitle: { fontSize: 14 },
  group: { borderTopWidth: 1, paddingVertical: 6 },
  row: { minHeight: 52, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 16 },
  label: { flex: 1, fontSize: 16, fontWeight: '500' },
  value: { fontSize: 15 },
})

/**
 * The side menu. It slides in from the right over everything (tab bar included), the account button's
 * side. Plain React Native (Modal, Animated, PanResponder), so an app ships it over the air with no
 * native module. Swipe right or tap outside to close; Back closes it on Android. No edge swipe to open:
 * that would fight the system's back gesture. `insets`: the screen's safe area. `footer`: under the
 * groups (the app's version, say).
 */
export function SideDrawer({
  header,
  groups,
  footer,
  insets,
}: {
  header: DrawerHeader
  groups: readonly (readonly (DrawerItem | null | false | undefined)[])[]
  footer?: ReactNode
  insets: { top: number; bottom: number }
}) {
  const { theme, text, icon } = useShell()
  const isOpen = useDrawerOpen()
  const { width } = useWindowDimensions()
  const panelWidth = Math.min(320, Math.round(width * 0.86))
  // Animated values live in state, made once (the React Compiler forbids reading refs while rendering).
  const [x] = useState(() => new Animated.Value(320))
  const [fade] = useState(() => new Animated.Value(0))
  // Stays mounted while the closing slide plays; opening mounts it at once.
  const [shown, setShown] = useState(false)
  if (isOpen && !shown) setShown(true)
  const [reduceMotion, setReduceMotion] = useState(false)
  const after = useRef<(() => void) | null>(null)
  const headerRef = useRef<ComponentRef<typeof Pressable>>(null)

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion)
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion)
    return () => sub.remove()
  }, [])

  useEffect(() => {
    if (!shown) return
    if (isOpen) {
      x.setValue(reduceMotion ? 0 : panelWidth)
      Animated.parallel([
        Animated.timing(x, { toValue: 0, duration: reduceMotion ? 0 : 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(fade, { toValue: 1, duration: reduceMotion ? 120 : 240, useNativeDriver: true }),
      ]).start(() => {
        // Screen readers start on the account row.
        if (headerRef.current) AccessibilityInfo.sendAccessibilityEvent(headerRef.current, 'focus')
      })
    } else {
      Animated.parallel([
        Animated.timing(x, {
          toValue: reduceMotion ? 0 : panelWidth,
          duration: reduceMotion ? 0 : 200,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(fade, { toValue: 0, duration: reduceMotion ? 120 : 200, useNativeDriver: true }),
      ]).start(() => {
        setShown(false)
        const next = after.current
        after.current = null
        next?.()
      })
    }
  }, [fade, isOpen, panelWidth, reduceMotion, shown, x])

  useEffect(() => {
    if (!isOpen) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeDrawer()
      return true
    })
    return () => sub.remove()
  }, [isOpen])

  // Swipe the panel right to close it; a short swipe springs back.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => g.dx > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderMove: (_, g) => x.setValue(Math.max(0, g.dx)),
        onPanResponderRelease: (_, g) => {
          if (g.dx > panelWidth * 0.3 || g.vx > 0.5) closeDrawer()
          else Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start()
        },
        onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start(),
      }),
    [panelWidth, x],
  )

  /** Closes the menu, then does `action`. */
  const choose = (action: () => void) => {
    after.current = action
    closeDrawer()
  }
  const { colors } = theme

  return (
    <Modal visible={shown} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={closeDrawer}>
      <View style={styles.fill}>
        <Animated.View style={[styles.backdrop, { opacity: fade }]}>
          <Pressable accessibilityRole="button" accessibilityLabel={text.close} onPress={closeDrawer} style={styles.fill} />
        </Animated.View>
        <Animated.View
          {...pan.panHandlers}
          accessibilityViewIsModal
          accessibilityLabel={text.menu}
          onAccessibilityEscape={closeDrawer}
          style={[
            styles.panel,
            {
              width: panelWidth,
              backgroundColor: colors.surface,
              borderLeftColor: colors.border,
              paddingTop: insets.top + 12,
              paddingBottom: insets.bottom + 12,
              opacity: reduceMotion ? fade : 1,
              transform: [{ translateX: x }],
            },
          ]}
        >
          <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
            <Pressable
              ref={headerRef}
              onPress={() => choose(header.onPress)}
              accessibilityRole="button"
              accessibilityLabel={header.label}
              style={({ pressed }) => [styles.header, { opacity: pressed ? 0.7 : 1 }]}
            >
              {header.avatar ?? <View style={[styles.avatar, { backgroundColor: colors.raised }]}>{icon('account', 30, colors.text)}</View>}
              <View style={styles.headerText}>
                <Text numberOfLines={1} style={[styles.title, { color: colors.text }]}>
                  {header.title}
                </Text>
                {header.subtitle ? (
                  <Text numberOfLines={2} style={[styles.subtitle, { color: colors.muted }]}>
                    {header.subtitle}
                  </Text>
                ) : null}
              </View>
              {icon('chevron', 18, colors.muted)}
            </Pressable>
            {groups.map((group, index) => {
              const items = group.filter((item): item is DrawerItem => Boolean(item))
              return items.length > 0 ? (
                <View key={index} style={[styles.group, { borderTopColor: colors.line }]}>
                  {items.map((item) => (
                    <DrawerRow key={item.key} item={item} onPress={() => choose(item.onPress)} />
                  ))}
                </View>
              ) : null
            })}
            {footer}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  )
}

function DrawerRow({ item, onPress }: { item: DrawerItem; onPress: () => void }) {
  const { theme, icon } = useShell()
  const { colors } = theme
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={item.role ?? 'button'}
      accessibilityLabel={item.value ? `${item.label}: ${item.value}` : item.label}
      android_ripple={{ color: theme.ripple }}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {icon(item.icon, 22, item.danger ? colors.accent : colors.muted)}
      </View>
      <Text style={[styles.label, { color: item.danger ? colors.accent : colors.text }]}>{item.label}</Text>
      {item.value ? <Text style={[styles.value, { color: colors.muted }]}>{item.value}</Text> : null}
    </Pressable>
  )
}
