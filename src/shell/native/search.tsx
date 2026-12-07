import { memo, useEffect, useState, type ReactNode } from 'react'
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  BackHandler,
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { chipKinds, highlightParts, QUERY_MAX } from '../rules'
import type { SearchSource, ShellHit } from '../source'
import { closeSearch, searchState, setSearchQuery, useSearchOpen } from '../store'
import { useShell } from './context'

/** One content type: a chip in the filter row and a group in "All". */
export type SearchKind<K extends string = string> = {
  key: K
  /** The chip's label: short, so four fit one row at 360 dp ("TV", "Radio", "Podcasts"). */
  label: string
  /** The group's heading in "All" ("TV channels"). */
  title: string
  /** The kind's name read after each result's title ("NBC News, TV"). */
  spoken?: string | undefined
}

/** The recent searches, kept by the app on the phone (kit/shell's parseRecent and withRecent help). */
export type RecentSearches = {
  items: readonly string[]
  add: (query: string) => void
  remove: (query: string) => void
  clear: () => void
}

/** What the panel shows when there are no rows: the prompt, nothing found, or an error with Retry. */
export type SearchMessage =
  | { type: 'prompt'; title: string; body: string }
  | { type: 'empty'; title: string; body: string }
  | { type: 'error'; title: string; retry: () => void }

export type SearchOverlayProps<K extends string> = {
  /** Where the panel starts: the header's bottom (safe-area top + HEADER_HEIGHT). */
  top: number
  /** The safe area's bottom, so the last rows clear the gesture bar. */
  bottomInset: number
  /** One to three kinds: the chips are "All" plus these, equal widths on one row. */
  kinds: readonly SearchKind<K>[]
  source: SearchSource<K>
  recents: RecentSearches
  /** A result was chosen: open it on top of the screen showing. Search is closed already. */
  onOpen: (hit: ShellHit<K>) => void
  /** The field's placeholder and label ("Channels, stations, podcasts"). */
  placeholder: string
  label: string
  /** Shown with an empty field and no recent searches. */
  prompt: { title: string; body: string }
  /** A result's picture, 40 wide (the app's image component). Nothing by default. */
  renderArtwork?: ((hit: ShellHit<K>) => ReactNode) | undefined
  /** The app's own empty and error states, to match its other screens. A plain message by default. */
  renderState?: ((state: SearchMessage) => ReactNode) | undefined
  /** Results per group in "All". */
  perGroup?: number | undefined
  /** How long typing pauses before a search, in ms. */
  settleMs?: number | undefined
}

/** The text after the person stops typing for a moment, so each keystroke isn't a search. */
function useSettled(text: string, ms: number) {
  const [settled, setSettled] = useState(text)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), ms)
    return () => clearTimeout(timer)
  }, [text, ms])
  return settled
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 6, paddingVertical: 8 },
  field: { flex: 1, justifyContent: 'center' },
  input: { height: 48, paddingLeft: 44, borderRadius: 24, fontSize: 17 },
  fieldIcon: { position: 'absolute', left: 14 },
  clear: { position: 'absolute', right: 2, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  link: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  cancel: { minHeight: 44, paddingHorizontal: 6, justifyContent: 'center' },
  cancelText: { fontSize: 16, fontWeight: '600' },
  linkText: { fontSize: 15, fontWeight: '600' },
  progress: { height: 2 },
  chips: { flexDirection: 'row', gap: 8, paddingTop: 4, paddingBottom: 8 },
  chip: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    paddingHorizontal: 4,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: { fontSize: 14, fontWeight: '600' },
  heading: { flexDirection: 'row', alignItems: 'center', paddingRight: 4, minHeight: 44 },
  headingText: { flex: 1, fontSize: 17, fontWeight: '700' },
  recentRow: { flexDirection: 'row', alignItems: 'center' },
  recent: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 16 },
  recentText: { flex: 1, fontSize: 16 },
  remove: { width: 44, height: 44, marginRight: 4, alignItems: 'center', justifyContent: 'center' },
  groups: { gap: 12 },
  row: { minHeight: 56, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, fontWeight: '500' },
  rowMatch: { fontWeight: '700' },
  rowSubtitle: { fontSize: 13 },
  message: { paddingHorizontal: 24, paddingVertical: 48, alignItems: 'center', gap: 8 },
  messageTitle: { fontSize: 17, fontWeight: '700', textAlign: 'center' },
  messageBody: { fontSize: 15, textAlign: 'center' },
  retry: { marginTop: 8, minHeight: 44, paddingHorizontal: 20, borderRadius: 22, justifyContent: 'center' },
  more: { marginVertical: 16 },
})

/**
 * Search in place: the header's search button opens it over the screen showing, just under the
 * header (which stays, its title saying "Searching “…”"), and a result opens on top of that screen,
 * so Back returns there. Recent searches when the field is empty; while typing, a few results of each
 * kind under "All", or one kind page after page under its chip. Each tab stack mounts it over its
 * screens, and only while that tab is focused. Plain React Native, so it ships over the air.
 */
export function SearchOverlay<K extends string>(props: SearchOverlayProps<K>) {
  const isOpen = useSearchOpen()
  // A fresh field every time it opens: the panel mounts when it opens.
  return isOpen ? (
    <View style={{ position: 'absolute', top: props.top, left: 0, right: 0, bottom: 0 }}>
      <SearchPanel {...props} />
    </View>
  ) : null
}

function SearchPanel<K extends string>({
  bottomInset,
  kinds: allKinds,
  source,
  recents,
  onOpen,
  placeholder,
  label,
  prompt,
  renderArtwork,
  renderState,
  perGroup = 5,
  settleMs = 350,
}: SearchOverlayProps<K>) {
  const { theme, text: words, icon } = useShell()
  const { colors, pagePadding } = theme
  const kinds = chipKinds(allKinds)
  const [text, setText] = useState(() => searchState().seed)
  const query = useSettled(text, settleMs).trim().slice(0, QUERY_MAX)
  // The header's title follows the settled query.
  useEffect(() => setSearchQuery(query), [query])
  // The chip: "All" shows a few of each kind; a kind shows only it, page after page. It lasts while
  // typing and starts over at "All" each time search opens.
  const [kind, setKind] = useState<K | null>(null)
  const typed = kind !== null && query.length > 0
  const all = source.useAll(query, query.length > 0 && !typed)
  const list = source.useList(kind, query, typed)
  const [keyboard, setKeyboard] = useState(0)
  const [reduceMotion, setReduceMotion] = useState(false)
  const [slide] = useState(() => new Animated.Value(0))

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion)
    const show = Keyboard.addListener('keyboardDidShow', (event) => setKeyboard(event.endCoordinates.height))
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0))
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSearch()
      return true
    })
    return () => {
      show.remove()
      hide.remove()
      back.remove()
    }
  }, [])

  useEffect(() => {
    Animated.timing(slide, { toValue: 1, duration: reduceMotion ? 100 : 180, useNativeDriver: true }).start()
  }, [reduceMotion, slide])

  const data = query && !typed ? all.data : undefined
  const groups = data ? kinds.map((k) => ({ kind: k, hits: data[k.key] ?? [] })).filter((group) => group.hits.length > 0) : []
  const listHits = typed ? (list.hits ?? []) : []
  const total = typed ? listHits.length : groups.reduce((sum, group) => sum + group.hits.length, 0)
  const settled = typed ? list.hits !== undefined : data !== undefined
  const fetching = query.length > 0 && (typed ? list.isFetching : all.isFetching)

  // Screen readers hear how many results came back, once per settled search.
  useEffect(() => {
    if (settled) AccessibilityInfo.announceForAccessibility(words.resultCount(total))
  }, [settled, total, words])

  const open = (hit: ShellHit<K>) => {
    recents.add(text)
    Keyboard.dismiss()
    closeSearch()
    onOpen(hit)
  }
  const spoken = (key: K) => {
    const found = kinds.find((k) => k.key === key)
    return found?.spoken ?? found?.label ?? ''
  }
  const renderHit = (hit: ShellHit<K>) => (
    <ResultRow
      key={`${hit.kind}:${hit.id}`}
      hit={hit}
      spokenKind={spoken(hit.kind)}
      query={query}
      artwork={renderArtwork?.(hit)}
      onOpen={open}
    />
  )
  const state = (value: SearchMessage) => <>{renderState ? renderState(value) : <Message state={value} />}</>
  const bottomSpace = keyboard + bottomInset + 24
  const filters: { key: K | null; label: string }[] = [
    { key: null, label: words.all },
    ...kinds.map((k) => ({ key: k.key, label: k.label })),
  ]
  const pad = { paddingHorizontal: pagePadding }
  const link = { color: colors.accent }

  return (
    <Animated.View
      accessibilityViewIsModal
      onAccessibilityEscape={closeSearch}
      style={[
        styles.fill,
        {
          backgroundColor: colors.page,
          opacity: slide,
          transform: reduceMotion ? [] : [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }],
        },
      ]}
    >
      {/* The field and Cancel, full width under the header. */}
      <View style={[styles.bar, { paddingLeft: pagePadding }]}>
        <View style={styles.field}>
          <TextInput
            value={text}
            onChangeText={setText}
            onSubmitEditing={() => {
              recents.add(text)
              Keyboard.dismiss()
            }}
            placeholder={placeholder}
            placeholderTextColor={colors.muted}
            autoFocus
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            accessibilityLabel={label}
            selectionColor={colors.accent}
            cursorColor={colors.accent}
            maxLength={QUERY_MAX}
            style={[styles.input, { paddingRight: text ? 48 : 16, backgroundColor: colors.surface, color: colors.text }]}
          />
          {/* After the field, so it's drawn on top of the field's background. */}
          <View style={styles.fieldIcon} pointerEvents="none">
            {icon('search', 20, colors.muted)}
          </View>
          {text ? (
            <Pressable accessibilityRole="button" accessibilityLabel={words.clear} onPress={() => setText('')} style={styles.clear}>
              {icon('close', 20, colors.muted)}
            </Pressable>
          ) : null}
        </View>
        <Pressable
          onPress={closeSearch}
          accessibilityRole="button"
          style={({ pressed }) => [styles.cancel, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.cancelText, link]}>{words.cancel}</Text>
        </Pressable>
      </View>
      {/* Thin bar while a search is on its way; the last results stay meanwhile. */}
      <View style={[styles.progress, { backgroundColor: fetching ? colors.accent : 'transparent' }]} />
      {query ? (
        <View accessibilityRole="tablist" accessibilityLabel={words.filters} style={[styles.chips, pad]}>
          {filters.map((filter) => (
            <Chip key={filter.key ?? '*'} label={filter.label} selected={kind === filter.key} onPress={() => setKind(filter.key)} />
          ))}
        </View>
      ) : null}

      {!query ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingTop: 8, paddingBottom: bottomSpace, flexGrow: 1 }}
        >
          {recents.items.length > 0 ? (
            <View>
              <View style={[styles.heading, { paddingLeft: pagePadding }]}>
                <Text accessibilityRole="header" style={[styles.headingText, { color: colors.text }]}>
                  {words.recent}
                </Text>
                <Pressable
                  onPress={recents.clear}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.link, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <Text style={[styles.linkText, link]}>{words.clearRecent}</Text>
                </Pressable>
              </View>
              {recents.items.map((recent) => (
                <View key={recent} style={styles.recentRow}>
                  <Pressable
                    onPress={() => setText(recent)}
                    accessibilityRole="button"
                    accessibilityLabel={recent}
                    android_ripple={{ color: theme.ripple }}
                    style={[styles.recent, { paddingLeft: pagePadding }]}
                  >
                    {icon('history', 20, colors.muted)}
                    <Text numberOfLines={1} style={[styles.recentText, { color: colors.text }]}>
                      {recent}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => recents.remove(recent)}
                    accessibilityRole="button"
                    accessibilityLabel={words.removeRecent(recent)}
                    style={styles.remove}
                  >
                    {icon('close', 18, colors.muted)}
                  </Pressable>
                </View>
              ))}
            </View>
          ) : (
            state({ type: 'prompt', ...prompt })
          )}
        </ScrollView>
      ) : typed ? (
        <FlatList
          data={listHits}
          keyExtractor={(hit) => `${hit.kind}:${hit.id}`}
          renderItem={({ item }) => renderHit(item)}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (list.hasMore && !list.isFetchingMore) list.loadMore()
          }}
          contentContainerStyle={{ paddingTop: 4, paddingBottom: bottomSpace, flexGrow: 1 }}
          ListEmptyComponent={
            list.isError
              ? state({ type: 'error', title: words.errorTitle, retry: list.retry })
              : list.hits
                ? state({ type: 'empty', title: words.noResultsTitle(query), body: words.noResultsBody })
                : undefined
          }
          ListFooterComponent={list.isFetchingMore ? <ActivityIndicator color={colors.accent} style={styles.more} /> : undefined}
        />
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingTop: 4, paddingBottom: bottomSpace, flexGrow: 1 }}
        >
          {all.isError && !data ? (
            state({ type: 'error', title: words.errorTitle, retry: all.retry })
          ) : data && groups.length === 0 ? (
            state({ type: 'empty', title: words.noResultsTitle(query), body: words.noResultsBody })
          ) : (
            <View style={styles.groups}>
              {groups.map((group) => (
                <View key={group.kind.key}>
                  <View style={[styles.heading, { paddingLeft: pagePadding }]}>
                    <Text accessibilityRole="header" style={[styles.headingText, { color: colors.text }]}>
                      {group.kind.title}
                    </Text>
                    {group.hits.length > perGroup ? (
                      <Pressable
                        onPress={() => setKind(group.kind.key)}
                        accessibilityRole="button"
                        accessibilityLabel={`${words.seeAll}: ${group.kind.title}`}
                        style={({ pressed }) => [styles.link, { opacity: pressed ? 0.6 : 1 }]}
                      >
                        <Text style={[styles.linkText, link]}>{words.seeAll}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                  {group.hits.slice(0, perGroup).map(renderHit)}
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </Animated.View>
  )
}

/** One filter: equal widths across the row, never scrolling; text only, at one size. */
function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useShell().theme
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? colors.brand : colors.surface,
          borderColor: selected ? colors.brand : colors.border,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      <Text numberOfLines={1} style={[styles.chipText, { color: selected ? colors.brandInk : colors.text }]}>
        {label}
      </Text>
    </Pressable>
  )
}

type RowProps<K extends string> = {
  hit: ShellHit<K>
  spokenKind: string
  query: string
  artwork: ReactNode
  onOpen: (hit: ShellHit<K>) => void
}

function ResultRowInner<K extends string>({ hit, spokenKind, query, artwork, onOpen }: RowProps<K>) {
  const { theme } = useShell()
  const { colors } = theme
  const parts = highlightParts(hit.title, query)
  const hasMatch = parts.some((part) => part.match)
  return (
    <Pressable
      onPress={() => onOpen(hit)}
      accessibilityRole="button"
      accessibilityLabel={spokenKind ? `${hit.title}, ${spokenKind}` : hit.title}
      android_ripple={{ color: theme.ripple }}
      style={({ pressed }) => [styles.row, { paddingHorizontal: theme.pagePadding, opacity: pressed ? 0.7 : 1 }]}
    >
      {artwork}
      <View style={styles.rowText}>
        <Text numberOfLines={1} style={[styles.rowTitle, { color: colors.text }]}>
          {/* Found by something other than its name: the plain title, nothing dimmed. */}
          {parts.map((part, index) => (
            <Text key={index} style={part.match ? [styles.rowMatch, { color: colors.text }] : hasMatch ? { color: colors.muted } : null}>
              {part.text}
            </Text>
          ))}
        </Text>
        {hit.subtitle ? (
          <Text numberOfLines={1} style={[styles.rowSubtitle, { color: colors.muted }]}>
            {hit.subtitle}
          </Text>
        ) : null}
      </View>
    </Pressable>
  )
}
const ResultRow = memo(ResultRowInner) as typeof ResultRowInner

/** The default prompt, empty and error states: a centred title and line, Retry on errors. */
function Message({ state }: { state: SearchMessage }) {
  const { theme, text } = useShell()
  const { colors } = theme
  return (
    <View style={styles.message}>
      <Text accessibilityRole="header" style={[styles.messageTitle, { color: colors.text }]}>
        {state.title}
      </Text>
      {state.type !== 'error' ? <Text style={[styles.messageBody, { color: colors.muted }]}>{state.body}</Text> : null}
      {state.type === 'error' ? (
        <Pressable onPress={state.retry} accessibilityRole="button" style={[styles.retry, { backgroundColor: colors.brand }]}>
          <Text style={[styles.linkText, { color: colors.brandInk }]}>{text.retry}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}
