/**
 * kit/ui: the design system's core components. Plain HTML elements with `data-slot`, `data-variant`
 * and state attributes, styled by `@jgb-solutions/kit/ui/core.css` from the page's tokens
 * (`@jgb-solutions/kit/tokens`). No behaviour library and no class strings: each renders on the
 * server as it will look, and an app bundles only the ones it imports. Names, parts and variants
 * follow shadcn's.
 */
export { AdSlot, pickHouseAd, type AdSize, type AdSlotProps, type HouseAd } from './ad'
export { Button, type ButtonProps, type ButtonSize, type ButtonVariant } from './button'
export {
  Avatar,
  avatarTone,
  Badge,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardLink,
  CardTitle,
  Chip,
  ChipCount,
  initials,
  Kbd,
  Poster,
  Separator,
  VisuallyHidden,
  type AvatarProps,
  type BadgeProps,
  type CardProps,
  type ChipProps,
  type PosterProps,
  type SeparatorProps,
  type Tone,
} from './display'
export {
  AlertDialog,
  ConfirmDialog,
  Dialog,
  DialogBody,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Drawer,
  DrawerHandle,
  focusBackTo,
  type AlertDialogProps,
  type ConfirmDialogProps,
  type DialogCloseProps,
  type DialogDismiss,
  type DialogProps,
  type DrawerProps,
  type FinalFocus,
} from './dialog'
export {
  Alert,
  AlertActions,
  AlertDescription,
  AlertTitle,
  Empty,
  EmptyActions,
  EmptyDescription,
  EmptyMedia,
  EmptyTitle,
  Skeleton,
  Spinner,
  type AlertProps,
  type SpinnerProps,
} from './feedback'
export {
  Checkbox,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Input,
  NativeSelect,
  Radio,
  Switch,
  Textarea,
  type FieldProps,
  type NativeSelectProps,
} from './field'
export {
  LazyOverlay,
  lazyOverlay,
  useOverlay,
  type LazyOverlayModule,
  type LazyOverlayProps,
  type OverlayProps,
  type OverlayState,
  type UseOverlayOptions,
} from './lazy'
export {
  Rail,
  RailArrows,
  RailDescription,
  RailHeader,
  RailHeading,
  RailItem,
  RailMore,
  RailTitle,
  RailTrack,
  type RailArrowsProps,
  type RailProps,
} from './rail'
export { cx, type RenderProp } from './render'
export { ShareButtons, shareEmailHref, shareLinks, type ShareButtonsProps, type ShareNetwork } from './share'
export {
  DrawerNav,
  DrawerSection,
  NavLink,
  SiteHeader,
  SiteHeaderActions,
  SiteHeaderBrand,
  SiteHeaderNav,
  SiteHeaderSearch,
  SkipLink,
  TabBar,
  TabBarItem,
  TabBarSpacer,
  type DrawerSectionProps,
  type NavLinkProps,
  type TabBarItemProps,
} from './shell'
export { uiTextEn, uiTextEs, uiTextFr, uiTextHt, type UiText } from './text'
