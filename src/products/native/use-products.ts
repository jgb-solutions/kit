import { useCallback, useEffect, useState } from 'react'
import { fetchProducts, otherProducts, type FetchProductsOptions, type JgbProduct } from '../feed'

export type ProductsStatus = 'loading' | 'error' | 'ready'

/** The last list read this session, shared by every screen, so going back and forth fetches once. */
let session: JgbProduct[] | null = null
let pending: Promise<JgbProduct[]> | null = null

function load(options: FetchProductsOptions): Promise<JgbProduct[]> {
  pending ??= fetchProducts(options)
    .then((products) => {
      session = products
      return products
    })
    .finally(() => {
      pending = null
    })
  return pending
}

/** Forgets the session's list (tests). */
export function resetProductsCache(): void {
  session = null
  pending = null
}

/**
 * JGB's products for the screen, without the app itself (`currentId`). Reads the live feed once per
 * session. With `initial` (a copy bundled with the app), the screen shows it at once and swaps in the
 * live list when it arrives; a failed read then keeps the copy. Without it, the screen shows loading,
 * then the list or an error with `retry`.
 */
export function useJgbProducts(
  currentId: string,
  options: { initial?: readonly JgbProduct[] | undefined; feed?: FetchProductsOptions | undefined } = {},
): { products: JgbProduct[]; status: ProductsStatus; retry: () => void } {
  const { initial, feed } = options
  const [list, setList] = useState<readonly JgbProduct[] | null>(session ?? initial ?? null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (session && attempt === 0) return
    let live = true
    setFailed(false)
    load(feed ?? {}).then(
      (products) => live && setList(products),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
    // `feed` is read once: a screen doesn't change where its feed lives.
  }, [attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const products = list ? otherProducts(list, currentId) : []
  const status: ProductsStatus = list ? 'ready' : failed ? 'error' : 'loading'
  return { products, status, retry }
}
