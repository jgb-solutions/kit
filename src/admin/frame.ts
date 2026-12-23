/**
 * kit/admin/frame: the admin look every app shares (a top bar, the sections in a column or a drawer, the page
 * header), its list page and its toasts. React 19. They come together: a list shows its toasts in the frame's.
 *
 * Styles, once each: kit/tokens.css, kit/tokens/themes/admin.css, kit/ui/core.css, kit/admin/frame.css, and
 * kit/admin/list.css for a list page. The styles hang on `data-slot` attributes alone, so a page that isn't
 * React can use them with the same markup.
 *
 * The older components stay in kit/admin until apps have moved.
 */
export * from '../admin-next/feedback'
export * from '../admin-next/frame'
export * from '../admin-next/list'
