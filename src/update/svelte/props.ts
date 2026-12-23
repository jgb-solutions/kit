import type { Updates, UpdateText } from '../../update'

export interface UpdateNoteProps {
  updates: Updates
  text: UpdateText
  /** A line of its own, such as "Updating stops what's playing.", when there is something to say. */
  warning?: string | undefined
  class?: string | undefined
}
