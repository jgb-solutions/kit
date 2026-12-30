import { expect, test } from 'bun:test'
import { inspect } from 'node:util'
import { createRouterClient, ORPCError, onError, os } from '@orpc/server'
import { RPCHandler } from '@orpc/server/fetch'
import { z } from 'zod'
import { logFaults, withoutAnswer } from './orpc'

const SECRET = 'maria@example.com'
const PersonSchema = z.object({ email: z.string(), seen: z.date(), age: z.number().optional() })
const answer = (value: unknown) => value as never

const router = {
  people: {
    list: os
      .output(z.object({ items: z.array(PersonSchema) }))
      .handler(() => answer({ items: [{ email: SECRET, seen: new Date(), age: SECRET }] })),
    byEmail: os
      .output(z.record(z.string(), z.object({ tags: z.array(z.object({ name: z.string() })).nullable() })))
      .handler(() => answer({ [SECRET]: { tags: [{ name: 7 }] } })),
    byNumber: os.output(z.record(z.number(), z.object({ n: z.number() }))).handler(() => answer({ 15095551234: { n: 'x' } })),
    byMap: os.output(z.object({ ages: z.map(z.number(), z.string()) })).handler(() => answer({ ages: new Map([[15095551234, 7]]) })),
    pair: os.output(z.tuple([z.string(), z.object({ n: z.number() })])).handler(() => answer(['a', { n: 'x' }])),
    whole: os.output(PersonSchema).handler(() => answer(SECRET)),
    missing: os.handler(() => {
      throw new ORPCError('NOT_FOUND')
    }),
    broken: os.handler(() => {
      throw new Error('it broke')
    }),
  },
}

const client = createRouterClient(router, { interceptors: [withoutAnswer] })
const failure = (asked: Promise<unknown>): Promise<unknown> =>
  asked.then(
    () => null,
    (error: unknown) => error,
  )

test('oRPC’s own error holds the whole answer', async () => {
  expect(inspect(await failure(createRouterClient(router).people.list()), { depth: 20 })).toContain(SECRET)
})

test('an answer its contract refuses: the procedure and the fields, never the answer or a record’s key', async () => {
  const said = async (asked: Promise<unknown>) => {
    const error = await failure(asked)
    expect(error).toBeInstanceOf(ORPCError)
    expect(inspect(error, { depth: 20, showHidden: true })).not.toContain(SECRET)
    return error instanceof ORPCError && error.cause instanceof Error ? error.cause.message : ''
  }
  expect(await said(client.people.list())).toBe('people.list gave an answer its contract refuses, at: items.0.age')
  expect(await said(client.people.byEmail())).toBe('people.byEmail gave an answer its contract refuses, at: ….tags.0.name')
  expect(await said(client.people.byNumber())).toEndWith('at: ….n')
  expect(await said(client.people.byMap())).toEndWith('at: ages.…')
  expect(await said(client.people.pair())).toEndWith('at: 1.n')
  expect(await said(client.people.whole())).toBe('people.whole gave an answer its contract refuses, at: the whole of it')
})

test('over HTTP: every fault is logged once, an expected refusal never, and the caller hears the same', async () => {
  const lines: string[] = []
  const log = (line: string) => lines.push(line)
  const plain: unknown[] = []
  const ours = new RPCHandler(router, { interceptors: [logFaults({ log })], clientInterceptors: [withoutAnswer] })
  const theirs = new RPCHandler(router, { interceptors: [onError((error) => void plain.push(error))] })
  const ask = async (handler: typeof ours, name: string) => {
    const request = new Request(`http://site.example/rpc/people/${name}`, {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json' },
    })
    const { response } = await handler.handle(request, { prefix: '/rpc', context: {} })
    return [response?.status, await response?.text()]
  }
  for (const name of ['list', 'byEmail', 'missing', 'broken']) expect(await ask(ours, name)).toEqual(await ask(theirs, name))
  expect(lines).toHaveLength(3)
  expect(lines[0]).toStartWith('API call failed: ')
  expect(lines[0]).toContain('items.0.age')
  expect(lines[2]).toContain('it broke')
  expect(lines.join('\n')).not.toContain(SECRET)
  expect(inspect(plain, { depth: 20 })).toContain(SECRET)
})

test('logged without the other interceptor, it still says nothing of the answer', async () => {
  const lines: string[] = []
  const handler = new RPCHandler(router, { interceptors: [logFaults({ log: (line) => lines.push(line) })] })
  await handler.handle(
    new Request('http://site.example/rpc/people/list', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }),
    { prefix: '/rpc', context: {} },
  )
  expect(lines[0]).toContain("didn't pass its check, at: ….….…")
  expect(lines[0]).not.toContain(SECRET)
})
