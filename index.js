/**
 * Host half of the question/conclusion search.
 *
 * The sidebar keeps one incremental index per keyword for the most recent 20
 * keywords. Each index stores the last event sequence processed per session;
 * unchanged sessions are skipped and changed sessions are read only from that
 * cursor, so already-searched history is not searched again.
 */

import Schema from '@deepseek-ai/schemastery'
import { promises as fs } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

const MAX_RESULTS = 20
const SNIPPET_MAX_CODE_POINTS = 240
const MAX_QUERY_CODE_UNITS = 500
const SNIPPET_LEAD_IN_CODE_UNITS = 10
const SEARCH_CACHE_LIMIT = 20
const DEFAULT_HIGHLIGHT_COLOR = '#22c55e'
const CACHE_FILE_NAME = 'search-cache.json'
const CACHE_VERSION = 2
const STORAGE_ROUTE = '/dsh-full-conversation-search/storage'
const TYPE_RANK = {
  'user/message': 2,
  'assistant/message': 1,
}

export const Config = Schema.object({
  highlightColor: Schema.string()
    .pattern(/^#[0-9a-fA-F]{6}$/)
    .default(DEFAULT_HIGHLIGHT_COLOR)
    .volatile()
    .description('Background color for matched text in the conversation.'),
  searchCacheDir: Schema.string()
    .default('')
    .volatile()
    .description('Directory holding the persisted incremental search cache. Empty uses the profile directory.'),
})

export const inject = ['sessionController']

export function apply(ctx, config) {
  // The color and storage page is registered by this bundle's client half; do
  // not also generate a generic settings page for the same Config namespace.
  ctx.inject(['settings'], (child) => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber))
  })

  const controller = ctx.sessionController
  const proto = controller && Object.getPrototypeOf(controller)
  const descriptor = proto && Object.getOwnPropertyDescriptor(proto, 'search')
  if (!descriptor || typeof descriptor.value !== 'function') {
    console.warn('[full-conversation-search] sessionController.search is unavailable; search is unchanged')
    return
  }

  const originalSearch = descriptor.value
  const warnedSessions = new Set()
  const searchCache = new Map()

  const profile = ctx.get('profileContext')
  const defaultCacheDir = profile && typeof profile.dir === 'string' && profile.dir !== ''
    ? join(profile.dir, '.full-conversation-search')
    : join(process.cwd(), '.full-conversation-search')

  const configString = (name, fallback) => {
    const ref = config && config[name]
    if (typeof ref === 'string') return ref
    if (ref && typeof ref.get === 'function') {
      try {
        const value = ref.get()
        return typeof value === 'string' ? value : fallback
      } catch {
        return fallback
      }
    }
    return fallback
  }

  const readCacheDir = () => {
    const configured = configString('searchCacheDir', '').trim()
    return configured === '' ? defaultCacheDir : resolve(configured)
  }

  let writeChain = Promise.resolve()
  let persistTimer
  const enqueueWrite = (task) => {
    const run = writeChain.then(task, task)
    writeChain = run.catch(() => {})
    return run
  }

  const cacheFile = (dir = readCacheDir()) => join(dir, CACHE_FILE_NAME)
  const writeCacheFile = async (dir, content) => {
    await fs.mkdir(dir, { recursive: true })
    const target = join(dir, CACHE_FILE_NAME)
    const temp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`
    await fs.writeFile(temp, content, 'utf8')
    try {
      await fs.rename(temp, target)
    } catch {
      try {
        await fs.rm(target, { force: true })
      } catch {
        // The rename below reports the real failure if the target stays in place.
      }
      await fs.rename(temp, target)
    } finally {
      try {
        await fs.rm(temp, { force: true })
      } catch {
        // A temporary file left behind does not affect the atomic target.
      }
    }
  }
  const writeCacheSnapshot = async () => {
    if (searchCache.size === 0) return
    await writeCacheFile(readCacheDir(), serializeCacheMap(searchCache))
  }
  const flushPendingCache = async () => {
    if (persistTimer === undefined) return
    clearTimeout(persistTimer)
    persistTimer = undefined
    await enqueueWrite(writeCacheSnapshot)
  }
  const schedulePersist = () => {
    if (persistTimer !== undefined) clearTimeout(persistTimer)
    persistTimer = setTimeout(() => {
      persistTimer = undefined
      void enqueueWrite(writeCacheSnapshot).catch((error) => {
        console.warn(`[full-conversation-search] could not save search cache: ${errorMessage(error)}`)
      })
    }, 250)
    if (typeof persistTimer.unref === 'function') persistTimer.unref()
  }
  const loadCacheFromDisk = async () => {
    try {
      const text = await fs.readFile(cacheFile(), 'utf8')
      const loaded = parseCacheMap(text)
      for (const [key, state] of loaded) {
        if (!searchCache.has(key)) searchCache.set(key, state)
      }
      while (searchCache.size > SEARCH_CACHE_LIMIT) {
        searchCache.delete(searchCache.keys().next().value)
      }
    } catch (error) {
      if (!error || error.code !== 'ENOENT') {
        console.warn(`[full-conversation-search] could not read search cache: ${errorMessage(error)}`)
      }
    }
  }
  const cacheReady = loadCacheFromDisk()

  const replaceSearchCache = (map) => {
    searchCache.clear()
    for (const [key, state] of map) searchCache.set(key, state)
    while (searchCache.size > SEARCH_CACHE_LIMIT) {
      searchCache.delete(searchCache.keys().next().value)
    }
  }

  const buildStorageState = async () => {
    const directory = readCacheDir()
    let sizeBytes = 0
    try {
      const stat = await fs.stat(cacheFile(directory))
      if (stat.isFile()) sizeBytes = stat.size
    } catch (error) {
      if (!error || error.code !== 'ENOENT') {
        console.warn(`[full-conversation-search] could not stat search cache: ${errorMessage(error)}`)
      }
    }
    return {
      directory,
      defaultDirectory: defaultCacheDir,
      sizeBytes,
      entryCount: searchCache.size,
    }
  }

  const chooseStorageDirectory = async (rawDirectory) => {
    if (typeof rawDirectory !== 'string' || rawDirectory.trim() === '') {
      throw new Error('A directory path is required')
    }
    const trimmed = rawDirectory.trim()
    if (!isAbsolute(trimmed)) throw new Error('The selected directory must be an absolute path')
    await cacheReady
    const newDir = resolve(trimmed)
    const oldDir = readCacheDir()
    if (newDir === oldDir) return buildStorageState()

    const entry = ctx.fiber && ctx.fiber.entry
    const editor = ctx.get('configEditor')
    if (!entry || !editor || typeof editor.edit !== 'function') {
      throw new Error('Configuration cannot be saved in this profile')
    }
    if (persistTimer !== undefined) {
      clearTimeout(persistTimer)
      persistTimer = undefined
    }

    let rollback
    const previousMap = cloneCacheMap(searchCache)
    await enqueueWrite(async () => {
      const oldFile = join(oldDir, CACHE_FILE_NAME)
      const newFile = join(newDir, CACHE_FILE_NAME)
      let oldText
      let oldExisted = false
      try {
        oldText = await fs.readFile(oldFile, 'utf8')
        oldExisted = true
      } catch (error) {
        if (!error || error.code !== 'ENOENT') throw error
      }
      let targetText
      let targetExisted = false
      try {
        targetText = await fs.readFile(newFile, 'utf8')
        targetExisted = true
      } catch (error) {
        if (!error || error.code !== 'ENOENT') throw error
      }
      rollback = { oldText, oldExisted, targetText, targetExisted, previousMap }

      const merged = cloneCacheMap(previousMap)
      if (oldText !== undefined) {
        for (const [key, state] of parseCacheMap(oldText)) {
          if (!merged.has(key)) merged.set(key, state)
        }
      }
      if (targetText !== undefined) {
        for (const [key, state] of parseCacheMap(targetText)) {
          const existing = merged.get(key)
          if (existing === undefined) merged.set(key, state)
          else if ((state.updatedAt || 0) > (existing.updatedAt || 0)) {
            merged.delete(key)
            merged.set(key, state)
          }
        }
      }
      while (merged.size > SEARCH_CACHE_LIMIT) merged.delete(merged.keys().next().value)

      await fs.mkdir(newDir, { recursive: true })
      if (merged.size > 0 || targetText !== undefined) {
        await writeCacheFile(newDir, serializeCacheMap(merged))
      }
      replaceSearchCache(merged)
      if (resolve(oldFile) !== resolve(newFile)) {
        await fs.rm(oldFile, { force: true })
      }
    })

    try {
      await editor.edit(entry, current => ({ ...current, searchCacheDir: newDir }))
    } catch (error) {
      if (rollback) {
        try {
          const restoreFile = async (file, text, existed) => {
            if (existed && typeof text === 'string') await writeCacheFile(dirname(file), text)
            else await fs.rm(file, { force: true })
          }
          await enqueueWrite(async () => {
            await restoreFile(join(oldDir, CACHE_FILE_NAME), rollback.oldText, rollback.oldExisted)
            await restoreFile(join(newDir, CACHE_FILE_NAME), rollback.targetText, rollback.targetExisted)
          })
          replaceSearchCache(rollback.previousMap)
        } catch {
          // Keep the configuration error; a rollback problem is secondary.
        }
      }
      throw error
    }
    return buildStorageState()
  }

  const clearStorageCache = async () => {
    await cacheReady
    if (persistTimer !== undefined) {
      clearTimeout(persistTimer)
      persistTimer = undefined
    }
    const dir = readCacheDir()
    await enqueueWrite(async () => {
      let names = []
      try {
        names = await fs.readdir(dir)
      } catch (error) {
        if (!error || error.code !== 'ENOENT') throw error
      }
      for (const name of names) {
        if (name === CACHE_FILE_NAME || name.startsWith(`${CACHE_FILE_NAME}.`)) {
          await fs.rm(join(dir, name), { force: true })
        }
      }
    })
    searchCache.clear()
    return buildStorageState()
  }

  const sendJson = (response, status, payload) => {
    response.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    })
    response.end(JSON.stringify(payload))
  }
  const readJsonBody = async (request, maxBytes = 4096) => {
    const chunks = []
    let size = 0
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > maxBytes) throw new Error('request body too large')
      chunks.push(buffer)
    }
    if (chunks.length === 0) return {}
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  }
  ctx.inject(['webServer'], (webCtx) => {
    const server = webCtx.webServer
    if (!server || typeof server.register !== 'function') return
    const disposers = []
    const register = (route) => {
      const dispose = server.register(route)
      if (typeof dispose === 'function') disposers.push(dispose)
    }
    register({
      kind: 'exact',
      path: STORAGE_ROUTE,
      // The web server already enforces Host/Origin trust and a live Peer for
      // this required route. Re-admitting through connection.admit here
      // rejects otherwise authenticated browser fetches.
      auth: 'required',
      handler: async (request, response) => {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          response.writeHead(405, { allow: 'GET, HEAD' })
          response.end()
          return
        }
        try {
          await cacheReady
          await flushPendingCache()
          sendJson(response, 200, await buildStorageState())
        } catch (error) {
          sendJson(response, 500, { error: errorMessage(error) })
        }
      },
    })
    register({
      kind: 'exact',
      path: `${STORAGE_ROUTE}/select`,
      auth: 'required',
      handler: async (request, response) => {
        if (request.method !== 'POST') {
          response.writeHead(405, { allow: 'POST' })
          response.end()
          return
        }
        try {
          const body = await readJsonBody(request)
          sendJson(response, 200, await chooseStorageDirectory(body && body.directory))
        } catch (error) {
          sendJson(response, 400, { error: errorMessage(error) })
        }
      },
    })
    register({
      kind: 'exact',
      path: `${STORAGE_ROUTE}/clear`,
      auth: 'required',
      handler: async (request, response) => {
        if (request.method !== 'POST') {
          response.writeHead(405, { allow: 'POST' })
          response.end()
          return
        }
        try {
          sendJson(response, 200, await clearStorageCache())
        } catch (error) {
          sendJson(response, 500, { error: errorMessage(error) })
        }
      },
    })
    webCtx.effect(() => () => {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          // A route that was already removed needs no second removal.
        }
      }
    }, 'full-conversation-search: storage routes')
  })

  const replacement = async function search(request, signal) {
    const query = normalizeQuery(request && request.query)
    if (query === '') return { items: [], hasMore: false }

    const invocationCtx = this && this.ctx
    const getService = name => (
      invocationCtx && typeof invocationCtx.get === 'function'
        ? invocationCtx.get(name)
        : undefined
    )
    const provider = getService('sessionQuery')

    // Keep the shipped behavior when the query service is unavailable.
    if (!provider || typeof provider.listSessions !== 'function') {
      return originalSearch.call(this, request, signal)
    }

    await cacheReady
    const pattern = compilePattern(query)
    const records = await provider.listSessions(signal)
    const visible = records.filter(isSidebarSession)
    const persistence = getService('sessionPersistence')
    const sessionStore = getService('sessions')

    let hits
    if (persistence && sessionStore) {
      hits = await incrementalSearch({
        persistence,
        sessionStore,
        visible,
        pattern,
        query,
        signal,
        cache: searchCache,
        warnedSessions,
      })
      schedulePersist()
    } else if (typeof provider.readSurface === 'function') {
      hits = await fullSurfaceSearch(provider, visible, pattern, signal, warnedSessions)
    } else {
      return originalSearch.call(this, request, signal)
    }

    hits.sort(compareHits)
    const items = hits.slice(0, MAX_RESULTS).map(hitToItem)
    const remoteAccess = getService('remoteAccess')
    const authorized = remoteAccess && typeof remoteAccess.allows === 'function'
      ? items.filter(item => remoteAccess.allows({ kind: 'session', id: item.sessionId }))
      : items
    return { items: authorized, hasMore: hits.length > MAX_RESULTS }
  }

  proto.search = replacement
  ctx.effect(() => () => {
    if (proto.search === replacement) Object.defineProperty(proto, 'search', descriptor)
    if (persistTimer !== undefined) {
      clearTimeout(persistTimer)
      persistTimer = undefined
    }
    void enqueueWrite(writeCacheSnapshot).catch(() => {})
  }, 'full-conversation-search: replace sidebar content search')
}

async function incrementalSearch({
  persistence, sessionStore, visible, pattern, query, signal, cache, warnedSessions,
}) {
  const snapshotOptions = signal === undefined ? undefined : { signal }
  const snapshots = await persistence.list(snapshotOptions)
  const snapshotById = new Map(snapshots.map(snapshot => [snapshot.header.id, snapshot]))
  const state = searchStateFor(cache, query)

  for (const record of visible) {
    if (signal && signal.aborted) signal.throwIfAborted()
    const sessionId = record.header.id
    const snapshot = snapshotById.get(sessionId)
    if (snapshot && snapshot.formatStatus === 'migration-required') continue

    const live = typeof sessionStore.get === 'function' ? sessionStore.get(sessionId) : undefined
    if (live !== undefined) {
      await scanLiveSession(state, sessionId, live, snapshot, pattern, signal, warnedSessions)
    } else if (snapshot !== undefined) {
      await scanPersistedSession(
        state, sessionId, snapshot, persistence, pattern, signal, warnedSessions,
      )
    }
  }

  return collectHits(state, visible)
}

async function scanLiveSession(state, sessionId, live, snapshot, pattern, signal, warnedSessions) {
  const previous = state.sessions.get(sessionId)
  const cursor = previous === undefined ? 0 : previous.cursor
  const currentSeq = typeof live.seq === 'number' ? live.seq : undefined

  if (previous !== undefined && currentSeq !== undefined && currentSeq <= cursor) {
    if (snapshot !== undefined) previous.revision = snapshot.revision
    return
  }

  let events
  try {
    events = await live.readEvents(cursor)
  } catch (error) {
    if (signal && signal.aborted) throw error
    warnOnce(warnedSessions, sessionId, error)
    return
  }

  if (events.length > 0) {
    processSessionEvents(state, sessionId, events, pattern)
    const lastSeq = events[events.length - 1].seq
    state.sessions.set(sessionId, {
      cursor: Math.max(cursor, lastSeq + 1),
      ...(snapshot !== undefined
        ? { revision: snapshot.revision }
        : previous !== undefined && previous.revision !== undefined
          ? { revision: previous.revision }
          : {}),
    })
  } else if (previous === undefined) {
    state.sessions.set(sessionId, {
      cursor: 0,
      ...(snapshot !== undefined ? { revision: snapshot.revision } : {}),
    })
  } else if (snapshot !== undefined) {
    previous.revision = snapshot.revision
  }
}

async function scanPersistedSession(state, sessionId, snapshot, persistence, pattern, signal, warnedSessions) {
  const previous = state.sessions.get(sessionId)
  const cursor = previous === undefined ? 0 : previous.cursor

  if (previous !== undefined) {
    if (typeof snapshot.eventCount === 'number') {
      if (snapshot.eventCount <= cursor) {
        previous.revision = snapshot.revision
        return
      }
    } else if (previous.revision === snapshot.revision) {
      return
    }
  } else if (typeof snapshot.eventCount === 'number' && snapshot.eventCount === 0) {
    state.sessions.set(sessionId, { cursor: 0, revision: snapshot.revision })
    return
  }

  const openOptions = signal === undefined ? undefined : { signal }
  let handle
  try {
    handle = await persistence.open(sessionId, 'read', openOptions)
    const read = await handle.read(cursor, undefined, openOptions)
    const events = read.events
    if (events.length > 0) {
      processSessionEvents(state, sessionId, events, pattern)
      const lastSeq = events[events.length - 1].seq
      state.sessions.set(sessionId, {
        cursor: Math.max(cursor, lastSeq + 1),
        revision: snapshot.revision,
      })
    } else if (previous === undefined) {
      state.sessions.set(sessionId, { cursor: 0, revision: snapshot.revision })
    } else {
      previous.revision = snapshot.revision
    }
  } catch (error) {
    if (signal && signal.aborted) throw error
    warnOnce(warnedSessions, sessionId, error)
  } finally {
    if (handle !== undefined) {
      try {
        await handle.close()
      } catch {
        // A close failure after a successful read does not change the read result.
      }
    }
  }
}

async function fullSurfaceSearch(provider, visible, pattern, signal, warnedSessions) {
  const hits = []
  for (let index = 0; index < visible.length; index += 1) {
    if (signal && signal.aborted) signal.throwIfAborted()
    const record = visible[index]
    let surface
    try {
      surface = await provider.readSurface(record.header.id)
    } catch (error) {
      if (signal && signal.aborted) throw error
      warnOnce(warnedSessions, record.header.id, error)
      continue
    }
    if (!surface || !Array.isArray(surface.events)) continue
    const found = matchDocumentsFromEvents(surface.events, pattern)
    if (found.best === undefined) continue
    const best = { ...found.best, targets: found.targets }
    hits.push({
      sessionId: record.header.id,
      snippet: best.snippet,
      best,
      order: index,
    })
  }
  return hits
}

function collectHits(state, visible) {
  const orderById = new Map()
  for (let index = 0; index < visible.length; index += 1) {
    orderById.set(visible[index].header.id, index)
  }
  const hits = []
  for (const [sessionId, best] of state.matches) {
    const order = orderById.get(sessionId)
    if (order === undefined) continue
    hits.push({
      sessionId,
      snippet: best.snippet,
      best,
      order,
    })
  }
  return hits
}

function searchStateFor(cache, query) {
  const key = query.toLowerCase()
  const existing = cache.get(key)
  if (existing !== undefined) {
    cache.delete(key)
    cache.set(key, existing)
    existing.updatedAt = Date.now()
    return existing
  }
  const state = {
    sessions: new Map(),
    matches: new Map(),
    updatedAt: Date.now(),
  }
  cache.set(key, state)
  while (cache.size > SEARCH_CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    cache.delete(oldest)
  }
  return state
}

function serializeCacheMap(map) {
  const entries = []
  for (const [key, state] of map) {
    entries.push({
      key,
      updatedAt: Number.isFinite(state.updatedAt) ? state.updatedAt : 0,
      sessions: Array.from(state.sessions || [], ([id, info]) => [id, info]),
      matches: Array.from(state.matches || [], ([id, best]) => [id, best]),
    })
  }
  return JSON.stringify({ version: CACHE_VERSION, savedAt: new Date().toISOString(), entries })
}

function parseCacheMap(text) {
  const data = JSON.parse(text)
  if (!data || data.version !== CACHE_VERSION || !Array.isArray(data.entries)) return new Map()
  const result = new Map()
  for (const raw of data.entries) {
    if (!raw || typeof raw.key !== 'string' || raw.key === '') continue
    const sessions = new Map()
    if (Array.isArray(raw.sessions)) {
      for (const pair of raw.sessions) {
        if (Array.isArray(pair) && typeof pair[0] === 'string' && pair[1] && typeof pair[1] === 'object') {
          sessions.set(pair[0], pair[1])
        }
      }
    }
    const matches = new Map()
    if (Array.isArray(raw.matches)) {
      for (const pair of raw.matches) {
        if (!Array.isArray(pair) || typeof pair[0] !== 'string') continue
        const entry = parseCacheEntry(pair[1])
        if (entry !== undefined) matches.set(pair[0], entry)
      }
    }
    result.set(raw.key, {
      sessions,
      matches,
      updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
    })
  }
  while (result.size > SEARCH_CACHE_LIMIT) {
    result.delete(result.keys().next().value)
  }
  return result
}

function parseCacheEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  if (typeof raw.snippet !== 'string'
    || !Number.isSafeInteger(raw.seq)
    || !Number.isFinite(raw.count)
    || !Number.isFinite(raw.typeRank)
    || !Number.isFinite(raw.length)
    || !Number.isFinite(raw.time)
    || (raw.type !== 'user/message' && raw.type !== 'assistant/message')) return undefined
  if (!Array.isArray(raw.targets) || raw.targets.length === 0) return undefined
  const targets = []
  const seen = new Set()
  for (const target of raw.targets) {
    if (!target || typeof target !== 'object') return undefined
    if (!Number.isSafeInteger(target.seq)
      || (target.type !== 'user/message' && target.type !== 'assistant/message')
      || !Number.isSafeInteger(target.occurrences)
      || target.occurrences <= 0) return undefined
    if (seen.has(target.seq)) continue
    seen.add(target.seq)
    targets.push({
      seq: target.seq,
      type: target.type,
      ...(Number.isSafeInteger(target.turn) ? { turn: target.turn } : {}),
      ...(Number.isSafeInteger(target.step) ? { step: target.step } : {}),
      occurrences: target.occurrences,
    })
  }
  if (targets.length === 0 || !targets.some(target => target.seq === raw.seq)) return undefined
  targets.sort((a, b) => a.seq - b.seq)
  return {
    count: raw.count,
    typeRank: raw.typeRank,
    length: raw.length,
    time: raw.time,
    seq: raw.seq,
    type: raw.type,
    snippet: raw.snippet,
    ...(Number.isSafeInteger(raw.turn) ? { turn: raw.turn } : {}),
    ...(Number.isSafeInteger(raw.step) ? { step: raw.step } : {}),
    targets,
  }
}

function hitToItem(hit) {
  const targets = Array.isArray(hit.best.targets) ? hit.best.targets : []
  const normalizedTargets = targets.length > 0 ? targets : targetFromBest(hit.best)
  const matchCount = normalizedTargets.reduce((total, target) => total + target.occurrences, 0)
  return {
    sessionId: hit.sessionId,
    snippet: hit.snippet,
    match: toMatch(hit.best),
    matchCount,
    targets: normalizedTargets,
    startIndex: occurrenceStartIndex(normalizedTargets, hit.best),
  }
}

function targetFromBest(best) {
  if (!Number.isSafeInteger(best.count) || best.count <= 0) return []
  return [{
    seq: best.seq,
    type: best.type,
    ...(best.turn === undefined ? {} : { turn: best.turn }),
    ...(best.step === undefined ? {} : { step: best.step }),
    occurrences: best.count,
  }]
}

function occurrenceStartIndex(targets, best) {
  let index = 0
  for (const target of targets) {
    if (target.seq === best.seq) return index
    index += target.occurrences
  }
  return 0
}

function cloneCacheMap(map) {
  const copy = new Map()
  for (const [key, state] of map) {
    copy.set(key, {
      sessions: new Map(state.sessions || []),
      matches: new Map(Array.from(state.matches || [], ([id, entry]) => [
        id,
        entry && typeof entry === 'object'
          ? { ...entry, targets: Array.isArray(entry.targets) ? entry.targets.map(target => ({ ...target })) : [] }
          : entry,
      ])),
      updatedAt: Number.isFinite(state.updatedAt) ? state.updatedAt : 0,
    })
  }
  return copy
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function processSessionEvents(state, sessionId, events, pattern) {
  const found = matchDocumentsFromEvents(events, pattern)
  if (found.best === undefined) return
  const previous = state.matches.get(sessionId)
  const targets = previous && Array.isArray(previous.targets) ? previous.targets.slice() : []
  const seen = new Set(targets.map(target => target.seq))
  for (const target of found.targets) {
    if (seen.has(target.seq)) continue
    seen.add(target.seq)
    targets.push(target)
  }
  targets.sort((a, b) => a.seq - b.seq)
  const best = previous === undefined || isBetterMatch(found.best, previous)
    ? found.best
    : bestFields(previous)
  state.matches.set(sessionId, { ...best, targets })
}

function matchDocumentsFromEvents(events, pattern) {
  const documents = extractQuestionAndConclusionDocuments(events, pattern)
  const targets = []
  let best
  for (const document of documents) {
    const occurrences = countMatches(document.text, pattern)
    if (occurrences === 0) continue
    targets.push(targetForDocument(document, occurrences))
    const candidate = bestForDocument(document, occurrences, pattern)
    if (best === undefined || isBetterMatch(candidate, best)) best = candidate
  }
  targets.sort((a, b) => a.seq - b.seq)
  return { best, targets }
}

function targetForDocument(document, occurrences) {
  return {
    seq: document.seq,
    type: document.type,
    ...(document.turn === undefined ? {} : { turn: document.turn }),
    ...(document.step === undefined ? {} : { step: document.step }),
    occurrences,
  }
}

function bestForDocument(document, occurrences, pattern) {
  return {
    count: occurrences,
    typeRank: TYPE_RANK[document.type] || 0,
    length: document.text.length,
    time: document.time,
    seq: document.seq,
    type: document.type,
    ...(document.turn === undefined ? {} : { turn: document.turn }),
    ...(document.step === undefined ? {} : { step: document.step }),
    snippet: makeSnippet(document.text, pattern),
  }
}

function bestFields(entry) {
  return {
    count: entry.count,
    typeRank: entry.typeRank,
    length: entry.length,
    time: entry.time,
    seq: entry.seq,
    type: entry.type,
    ...(entry.turn === undefined ? {} : { turn: entry.turn }),
    ...(entry.step === undefined ? {} : { step: entry.step }),
    snippet: entry.snippet,
  }
}

function isBetterMatch(candidate, current) {
  if (candidate.count !== current.count) return candidate.count > current.count
  if (candidate.typeRank !== current.typeRank) return candidate.typeRank > current.typeRank
  if (candidate.length !== current.length) return candidate.length < current.length
  if (candidate.time !== current.time) return candidate.time > current.time
  return candidate.seq > current.seq
}

function compareHits(a, b) {
  if (a.best.count !== b.best.count) return b.best.count - a.best.count
  if (a.best.typeRank !== b.best.typeRank) return b.best.typeRank - a.best.typeRank
  if (a.best.length !== b.best.length) return a.best.length - b.best.length
  if (a.best.time !== b.best.time) return b.best.time - a.best.time
  return a.order - b.order
}

function normalizeQuery(value) {
  if (typeof value !== 'string') return ''
  const query = value.trim().replace(/\s+/gu, ' ')
  if (query.length > MAX_QUERY_CODE_UNITS) {
    throw new Error(`session search query must contain at most ${MAX_QUERY_CODE_UNITS} UTF-16 code units`)
  }
  if (query.includes('\0')) throw new Error('session search query must not contain NUL')
  return query
}

function compilePattern(query) {
  const source = query
    .split(/\s+/u)
    .filter(part => part.length > 0)
    .map(part => part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
    .join('\\s+')
  return new RegExp(source, 'iu')
}

function isSidebarSession(record) {
  const header = record && record.header
  return header !== undefined
    && typeof header.id === 'string'
    && header.cwd !== undefined
    && header.origin !== 'subagent'
    && header.origin !== 'side'
}

function extractQuestionAndConclusionDocuments(events, pattern) {
  const documents = []
  for (const event of events) {
    if (!event || typeof event !== 'object') continue
    if (event.type === 'user/message') {
      const source = event.data && event.data.source
      if (!source || source.kind !== 'user') continue
      // Browser/CLI prompts carry their RPC identity; plugin-injected "user"
      // notices do not. Keep only real user input.
      if (typeof source.rpcId !== 'string' || source.rpcId === '') continue
      const text = textOfContent(event.data.content)
      if (text === '' || !pattern.test(text)) continue
      documents.push({
        seq: event.seq,
        type: event.type,
        time: event.time,
        text,
      })
    } else if (event.type === 'assistant/message') {
      const content = event.data && event.data.message && event.data.message.content
      if (!Array.isArray(content)) continue
      // A message with a tool call is an intermediate step, not the conclusion.
      if (content.some(block => block && block.type === 'tool-call')) continue
      const text = textOfContent(content)
      if (text === '' || !pattern.test(text)) continue
      const turn = event.data.turn
      const step = event.data.step
      documents.push({
        seq: event.seq,
        type: event.type,
        time: event.time,
        text,
        ...(Number.isSafeInteger(turn) ? { turn } : {}),
        ...(Number.isSafeInteger(step) ? { step } : {}),
      })
    }
  }
  return documents
}

function textOfContent(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string') {
      const text = block.text.trim()
      if (text !== '') parts.push(text)
    }
  }
  return parts.join('\n')
}

function toMatch(best) {
  return {
    seq: best.seq,
    type: best.type,
    ...(best.turn === undefined ? {} : { turn: best.turn }),
    ...(best.step === undefined ? {} : { step: best.step }),
  }
}

function warnOnce(warnedSessions, sessionId, error) {
  if (warnedSessions.has(sessionId)) return
  warnedSessions.add(sessionId)
  console.warn(
    `[full-conversation-search] skipped unreadable session ${sessionId}: ${
      error instanceof Error ? error.message : String(error)
    }`,
  )
}

function countMatches(text, pattern) {
  const global = new RegExp(pattern.source, 'giu')
  let count = 0
  for (;;) {
    const match = global.exec(text)
    if (match === null) break
    count += 1
    if (match[0].length === 0) global.lastIndex += 1
  }
  return count
}

function makeSnippet(text, pattern) {
  const match = pattern.exec(text)
  if (match === null) return ''

  // The sidebar renders one narrow line. Keep only a short lead-in so the
  // matched literal stays visible instead of sitting behind the trailing ellipsis.
  let start = Math.max(0, match.index - SNIPPET_LEAD_IN_CODE_UNITS)
  let end = Math.min(text.length, match.index + match[0].length + 160)

  if (start > 0) {
    const code = text.charCodeAt(start)
    if (code >= 0xDC00 && code <= 0xDFFF) start += 1
  }
  if (end < text.length) {
    const code = text.charCodeAt(end - 1)
    if (code >= 0xD800 && code <= 0xDBFF) end -= 1
  }

  let snippet = text.slice(start, end).replace(/\s+/gu, ' ').trim()
  if (start > 0) snippet = `…${snippet}`
  if (end < text.length) snippet = `${snippet}…`

  const characters = Array.from(snippet)
  if (characters.length > SNIPPET_MAX_CODE_POINTS) {
    snippet = `${characters.slice(0, SNIPPET_MAX_CODE_POINTS - 1).join('')}…`
  }
  return snippet
}
