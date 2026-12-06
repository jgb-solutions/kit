import { createContext, useContext, type ReactNode } from 'react'
import { Platform } from 'react-native'
import { shellText, type ShellText } from '../text'

/** The colours kit/shell paints with: the app passes its own. */
export type ShellTheme = {
  colors: {
    /** The screen behind the search panel. */
    page: string
    /** The menu, the search field, unselected chips. */
    surface: string
    /** The signed-out avatar's circle. */
    raised: string
    /** Chip and menu edges. */
    border: string
    /** Lines between the menu's groups. */
    line: string
    text: string
    muted: string
    /** The selected chip; `brandInk` must read on it. */
    brand: string
    brandInk: string
    /** Links, Cancel, the open search icon, the loading bar, danger rows. */
    accent: string
  }
  /** Android's touch ripple. */
  ripple: string
  /** Side padding of the search panel's rows. */
  pagePadding: number
}

export const shellDark: ShellTheme = {
  colors: {
    page: '#0b0b0e',
    surface: '#15151a',
    raised: '#212127',
    border: 'rgba(238, 238, 241, 0.16)',
    line: 'rgba(238, 238, 241, 0.1)',
    text: '#eeeef1',
    muted: '#aaaab2',
    brand: '#2f54c8',
    brandInk: '#ffffff',
    accent: '#9db0f2',
  },
  ripple: 'rgba(157, 176, 242, 0.14)',
  pagePadding: 16,
}

/**
 * The icons kit/shell draws, by name: `search`, `close`, `account`, `chevron` and `history`, plus the
 * names the app gives its menu rows. The app draws them with its own icon set, so they match the rest
 * of the app.
 */
export type ShellIcon = (name: string, size: number, color: string) => ReactNode

export type ShellConfig = { theme: ShellTheme; text: ShellText; icon: ShellIcon }

const ShellContext = createContext<ShellConfig>({ theme: shellDark, text: shellText('en'), icon: () => null })

/** Gives every kit/shell component the app's colours, words and icons. Wrap the app once. */
export function ShellProvider({ value, children }: { value: ShellConfig; children: ReactNode }) {
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>
}

export const useShell = (): ShellConfig => useContext(ShellContext)

/** The native stack header's height without the status bar (Material 64 dp, iOS 44 pt): where the search panel starts. */
export const HEADER_HEIGHT = Platform.OS === 'android' ? 64 : 44
