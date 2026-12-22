import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerHooks } from 'node:module'

// The DSH runtime supplies the settings schema. Stub just its fluent builder.
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name !== '@deepseek-ai/schemastery') return next(name, context)
    const stub = 'const schema = new Proxy({}, { get: () => () => schema }); export default schema'
    return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(stub) }
  },
})
const { apply } = await import('./index.js')
hooks.deregister()

test('shared index survives restart, invalidates changed sessions and clears disk', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const reads = []
  const rows = Array.from({length: 55}, (_, i) => ({
    header: { id: String(i), cwd: '/' }, revision: 1, eventCount: 1,
  }))
  const messages = ['缓存 优化 缓存']
  const events = cursor => messages.map((text, seq) => ({
    seq, time: seq, type: 'user/message',
    data: { source: { kind: 'user', rpcId: 'x' }, content: [{ type: 'text', text }] },
  })).slice(cursor)
  const services = {
    sessionQuery: { listSessions: async () => rows },
    sessions: new Map(),
    sessionPersistence: {
      list: async () => rows,
      open: async id => ({
        read: async cursor => {
          reads.push([id, cursor])
          return { events: events(cursor).slice(0, rows[Number(id)].eventCount - cursor) }
        },
        close: async () => {},
      }),
    },
  }
  const routes = new Map()
  let dispose
  class Controller { search() {} }
  const ctx = {
    get: name => services[name],
    sessionController: new Controller(),
    effect: setup => { dispose = setup() },
    inject: ([name], setup) => {
      if (name === 'webServer') setup({
        webServer: { register: route => { routes.set(route.path.split('/').pop(), route) } },
        effect() {},
      })
    },
  }
  ctx.sessionController.ctx = ctx
  const search = (query, signal) => ctx.sessionController.search({ query }, signal)
  const route = async name => {
    let status
    await routes.get(name).handler({ method: name === 'clear' ? 'POST' : 'GET' },
      { writeHead: code => { status = code }, end() {} })
    assert.equal(status, 200)
  }
  const start = () => apply(ctx, { searchCacheDir: dir })
  start()
  const [a,b] = await Promise.all([search('缓存'), search('优化')])
  assert.equal(a.items[0].matchCount, 2)
  assert.equal(b.items.length, 20)
  assert.equal(reads.length, 55)
  await route('storage')
  const file = join(dir, 'search-cache.json')
  assert.equal(JSON.parse(await readFile(file)).entries.length, 55)
  dispose()
  start()
  assert.equal((await search('缓存  优化')).items.length, 20)
  assert.equal(reads.length, 55)
  rows[0].eventCount++
  rows[0].revision++
  messages.push('新增')
  assert.equal((await search('新增')).items.length, 1)
  assert.deepEqual(reads.slice(55), [['0', 1]])
  messages[1] = '替换'
  rows[0].revision++
  assert.equal((await search('新增')).items.length, 0)
  assert.deepEqual(reads.at(-1), ['0', 0])
  services.sessions.set('0', { seq: 3, readEvents: async cursor => events(cursor) })
  messages.push('活跃')
  assert.equal((await search('活跃')).items.length, 1)
  rows.shift()
  assert.equal((await search('活跃')).items.length, 0)
  await assert.rejects(search('取消', AbortSignal.abort()), { name: 'AbortError' })
  await route('clear')
  await assert.rejects(readFile(file), { code: 'ENOENT' })
  dispose()
})
