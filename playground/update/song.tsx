import { useLoaderData } from '@tanstack/react-router'

declare const FIELD: 'title' | 'name'
export type SongData = Record<'title' | 'name', { text: string }>

/** The old build reads `title`, which the new build's answers don't have. */
export function Song() {
  const data = useLoaderData({ strict: false }) as SongData
  return <h1>{data[FIELD].text}</h1>
}
