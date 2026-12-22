window.__ModuleLoader__.load({
  id: 'dsh-full-conversation-search',
  factory(require) {
    const React = require('react')
    const BINDING_WAIT_MS = 6000
    const LOAD_WAIT_MS = 12000
    const TAB_WAIT_MS = 800
    const CHAT_NODE_WAIT_MS = 8000
    const ELEMENT_WAIT_MS = 6000
    const HIDDEN_REVEAL_WAIT_MS = 1500
    const SCROLL_SETTLE_MS = 30
    const OCCURRENCE_WAIT_MS = 2000
    const OCCURRENCE_STABILIZE_DELAYS = [80, 180, 280, 400]
    const DEFAULT_HIGHLIGHT_COLOR = '#22c55e'
    const SETTINGS_NAMESPACE = 'full-conversation-search'
    const SETTINGS_SECTION_ID = 'full-conversation-search'
    const LOCALE_NAMESPACE = 'fullConversationSearch'
    const HIGHLIGHT_NAME = 'dsh-full-conversation-search-match'
    const COUNT_HIGHLIGHT_NAME = 'dsh-full-conversation-search-count'
    const PRESET_COLORS = [
      { color: '#22c55e', key: 'green' },
      { color: '#fde047', key: 'yellow' },
      { color: '#60a5fa', key: 'blue' },
      { color: '#c084fc', key: 'purple' },
      { color: '#f472b6', key: 'pink' },
      { color: '#fb923c', key: 'orange' },
      { color: '#2dd4bf', key: 'teal' },
    ]
    const SETTINGS_EN = {
      nav: 'Question and conclusion search',
      title: 'Match highlight color',
      description: 'Matched text in the conversation uses this background color after you open a search result. Green is the default; the text color adapts for contrast.',
      custom: 'Custom color',
      reset: 'Reset to default green',
      loading: 'Loading...',
      saving: 'Saving...',
      saveFailed: 'Save failed. Try again.',
      previewLabel: 'Preview:',
      preview: 'matched text',
      matchCountOne: '{count} match',
      matchCountMany: '{count} matches',
      metaUngrouped: 'Ungrouped',
      metaLastActive: 'Last active {time}',
      metaTooltip: 'Workspace: {workspace} · Last active: {time}',
      activityNow: 'now',
      activityMinutes: '{count}m ago',
      activityHours: '{count}h ago',
      activityDays: '{count}d ago',
      activityMonths: '{count}mo ago',
      activityYears: '{count}y ago',
      green: 'Green',
      yellow: 'Yellow',
      blue: 'Blue',
      purple: 'Purple',
      pink: 'Pink',
      orange: 'Orange',
      teal: 'Teal',
      storageTitle: 'Search history storage',
      storageDescription: 'The local index stores question and answer text in plain text. Choose a private folder. Choosing a new location moves all stored search data there.',
      storageLocation: 'Storage location',
      storageSize: 'Total size of search history data',
      storageEntries: 'Indexed sessions',
      storageDefault: 'Default location',
      chooseLocation: 'Choose location',
      clearCache: 'Clear search history cache',
      clearConfirm: 'Clear all stored search history data at the current location? This cannot be undone.',
      confirmClear: 'Confirm clear',
      cancel: 'Cancel',
      operationFailed: 'Operation failed',
      working: 'Working...',
      moved: 'Search history data moved to the new location.',
      cleared: 'Search history cache cleared.',
    }
    const SETTINGS_ZH = {
      nav: '提问与结论搜索',
      title: '匹配文字底色',
      description: '搜索定位到消息后，匹配到的文字会使用这个底色。默认为绿色，文字颜色会自动调整为可读颜色。',
      custom: '自定义颜色',
      reset: '恢复默认绿色',
      loading: '加载中...',
      saving: '保存中...',
      saveFailed: '保存失败，请重试。',
      previewLabel: '预览：',
      preview: '匹配文字',
      matchCountOne: '{count} 次匹配',
      matchCountMany: '{count} 次匹配',
      metaUngrouped: '未分组',
      metaLastActive: '最后对话 {time}',
      metaTooltip: '工作区：{workspace} · 最后对话：{time}',
      activityNow: '刚刚',
      activityMinutes: '{count} 分钟前',
      activityHours: '{count} 小时前',
      activityDays: '{count} 天前',
      activityMonths: '{count} 个月前',
      activityYears: '{count} 年前',
      green: '绿色',
      yellow: '黄色',
      blue: '蓝色',
      purple: '紫色',
      pink: '粉色',
      orange: '橙色',
      teal: '青色',
      storageTitle: '历史搜索存储',
      storageDescription: '索引在本地以明文保存提问和回答正文，所有关键词共用。请选择私密目录。选择新位置会把已保存的历史搜索数据全部移动到新位置。',
      storageLocation: '存储位置',
      storageSize: '历史搜索数据总大小',
      storageEntries: '已索引会话',
      storageDefault: '默认位置',
      chooseLocation: '选择位置',
      clearCache: '清空历史搜索缓存',
      clearConfirm: '确认清空当前位置保存的所有历史搜索数据？此操作不可恢复。',
      confirmClear: '确认清空',
      cancel: '取消',
      operationFailed: '操作失败',
      working: '处理中...',
      moved: '历史搜索数据已移动到新位置。',
      cleared: '历史搜索缓存已清空。',
    }

    return {
      inject: ['sessions', 'uiWorkspace', 'uiConversation', 'locale'],
      apply(ctx, config) {
        const sessions = ctx.sessions
        const workspace = ctx.uiWorkspace
        const workspaceMethod = findMethod(workspace, 'openSession')
        const sessionsMethod = findMethod(sessions, 'search')
        if (workspaceMethod === undefined || sessionsMethod === undefined) {
          console.warn('[full-conversation-search] search navigation hooks are unavailable')
          return
        }

        const translate = ctx.locale.bind(LOCALE_NAMESPACE)
        ctx.effect(
          () => ctx.locale.register(LOCALE_NAMESPACE, { en: SETTINGS_EN, zh: SETTINGS_ZH }),
          'full-conversation-search: locale',
        )
        const formatMatchCount = (count) => translate(
          count === 1 ? 'matchCountOne' : 'matchCountMany',
          { count },
        )

        const originalOpenSession = workspaceMethod.descriptor.value
        const originalSearch = sessionsMethod.descriptor.value
        let searchToken = 0
        let lastSearchAt = -Infinity
        let pendingMatches = new Map()
        let pendingOpen = null
        let activeSearch = null
        let searchItems = []
        let countLabels = new Map()
        let countRefreshTimer
        let countObserver
        let metaRefreshTimer
        let metaClockTimer
        let metaSessionUnsubscribe
        let jumpToken = 0
        let cancelJump = null

        const colorRef = config && config.highlightColor
        const appearanceStore = createAppearanceStore({
          color: readColorFromRef(colorRef) ?? DEFAULT_HIGHLIGHT_COLOR,
          writable: true,
          ready: false,
          saving: false,
          error: false,
        })
        const styleElement = createHighlightStyleElement()
        const applyHighlightStyle = () => {
          if (styleElement !== undefined) {
            styleElement.textContent = highlightStyleText(appearanceStore.getSnapshot().color)
          }
        }
        applyHighlightStyle()
        const syncAppearanceFromRef = () => {
          if (appearanceStore.getSnapshot().ready) return
          const color = readColorFromRef(colorRef)
          if (color !== undefined) appearanceStore.set({ color })
        }
        ctx.effect(() => {
          const offAppearance = appearanceStore.subscribe(applyHighlightStyle)
          const offColor = colorRef && typeof colorRef.subscribe === 'function'
            ? colorRef.subscribe(syncAppearanceFromRef)
            : undefined
          syncAppearanceFromRef()
          return () => {
            if (typeof offAppearance === 'function') offAppearance()
            if (typeof offColor === 'function') offColor()
          }
        }, 'full-conversation-search: highlight color')

        const storageStore = createStorageStore({
          directory: '',
          defaultDirectory: '',
          sizeBytes: 0,
          entryCount: 0,
          ready: false,
          busy: false,
          error: '',
          notice: '',
        })
        const storageUrl = (path) => {
          const relative = (`dsh-full-conversation-search/storage${path}`).replace(/^\/+/, '')
          if (typeof document === 'undefined') return `/${relative}`
          return new URL(relative, document.baseURI).pathname
        }
        const applyStoragePayload = (payload) => {
          if (!payload || typeof payload !== 'object') return
          const current = storageStore.getSnapshot()
          storageStore.set({
            directory: typeof payload.directory === 'string' ? payload.directory : current.directory,
            defaultDirectory: typeof payload.defaultDirectory === 'string'
              ? payload.defaultDirectory
              : current.defaultDirectory,
            sizeBytes: Number.isFinite(payload.sizeBytes) ? payload.sizeBytes : 0,
            progress: payload.progress,
            entryCount: Number.isFinite(payload.entryCount) ? payload.entryCount : 0,
            ready: true,
          })
        }
        const storageErrorText = (error) => (
          error && typeof error.message === 'string' ? error.message : String(error)
        )
        const refreshStorageState = async () => {
          try {
            const response = await fetch(storageUrl(''), {
              cache: 'no-store',
              credentials: 'same-origin',
            })
            const payload = await response.json().catch(() => undefined)
            if (!response.ok) {
              throw new Error((payload && payload.error) || `HTTP ${response.status}`)
            }
            applyStoragePayload(payload)
            storageStore.set({ error: '' })
          } catch (error) {
            storageStore.set({ ready: true, error: storageErrorText(error) })
          }
        }
        const postStorage = async (path, body) => {
          const response = await fetch(storageUrl(path), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body || {}),
            cache: 'no-store',
            credentials: 'same-origin',
          })
          const payload = await response.json().catch(() => undefined)
          if (!response.ok) {
            throw new Error((payload && payload.error) || `HTTP ${response.status}`)
          }
          return payload
        }
        const chooseSearchStorageLocation = async () => {
          storageStore.set({ busy: true, error: '', notice: '' })
          try {
            let picked
            const bridge = globalThis.__DSH_DIRECTORY_PICKER__
            if (bridge && typeof bridge.pick === 'function') {
              picked = await bridge.pick()
            } else {
              picked = await workspace.pickDirectory()
            }
            if (picked === null || picked === undefined || picked === '') {
              storageStore.set({ busy: false })
              return false
            }
            const payload = await postStorage('/select', { directory: picked })
            applyStoragePayload(payload)
            storageStore.set({ busy: false, error: '', notice: 'moved' })
            return true
          } catch (error) {
            storageStore.set({ busy: false, error: storageErrorText(error), notice: '' })
            return false
          }
        }
        const clearSearchHistoryCache = async () => {
          storageStore.set({ busy: true, error: '', notice: '' })
          try {
            const payload = await postStorage('/clear', {})
            applyStoragePayload(payload)
            storageStore.set({ busy: false, error: '', notice: 'cleared' })
            return true
          } catch (error) {
            storageStore.set({ busy: false, error: storageErrorText(error), notice: '' })
            return false
          }
        }
        void refreshStorageState()

        const searchWrapper = async function search(query, signal) {
          clearTextHighlight()
          clearCountHighlights()
          const token = ++searchToken
          pendingMatches = new Map()
          pendingOpen = null
          activeSearch = token
          searchItems = []
          countLabels = new Map()
          scheduleSearchMetaRefresh()
          if (signal && typeof signal.addEventListener === 'function') {
            signal.addEventListener('abort', () => {
              if (token !== searchToken) return
              pendingMatches = new Map()
              pendingOpen = null
              activeSearch = null
              searchItems = []
              countLabels = new Map()
              clearCountHighlights()
              cleanupSearchMetadata()
            }, { once: true })
          }

          // Keep isolated searches immediate. Coalesce rapid, cancellable input.
          const now = performance.now()
          const rapid = now - lastSearchAt < 200
          lastSearchAt = now
          if (rapid && signal?.addEventListener) {
            await sleep(200, signal)
            if (token !== searchToken) return { ok: true, value: { items: [], hasMore: false } }
          }
          const result = await originalSearch.call(this, query, signal)
          if (signal && signal.aborted) return result
          if (token !== searchToken) return result
          if (result && result.ok && result.value && Array.isArray(result.value.items)) {
            const matches = new Map()
            const items = []
            const seen = new Set()
            const labels = new Map()
            for (const item of result.value.items) {
              if (!item || typeof item.sessionId !== 'string') continue
              // One content row per session. The shipped sidebar also dedupes
              // content against local title/workspace hits.
              if (seen.has(item.sessionId)) continue
              seen.add(item.sessionId)
              const matchState = buildMatchState(item, query)
              if (matchState !== undefined) matches.set(item.sessionId, matchState)
              const count = matchState !== undefined
                ? matchState.total
                : Number.isSafeInteger(item.matchCount) && item.matchCount > 0
                  ? item.matchCount
                  : 0
              const label = count > 0 ? formatMatchCount(count) : ''
              if (label !== '') labels.set(item.sessionId, label)
              const snippet = typeof item.snippet === 'string' ? item.snippet : ''
              items.push({
                sessionId: item.sessionId,
                snippet: label === '' ? snippet : `${label} · ${snippet}`,
              })
            }
            pendingMatches = matches
            searchItems = items
            countLabels = labels
            scheduleCountHighlightRefresh()
            scheduleSearchMetaRefresh()
            return {
              ...result,
              value: {
                ...result.value,
                items,
              },
            }
          }
          return result
        }

        function scheduleCountHighlightRefresh() {
          if (countRefreshTimer !== undefined) return
          countRefreshTimer = window.setTimeout(() => {
            countRefreshTimer = undefined
            refreshCountHighlights()
          }, 0)
        }

        function refreshCountHighlights() {
          clearCountHighlights()
          if (activeSearch === null || countLabels.size === 0) return
          if (typeof document === 'undefined' || !supportsTextHighlight()) return
          let highlight
          try {
            highlight = new window.Highlight()
          } catch {
            return
          }
          let count = 0
          for (const row of document.querySelectorAll('[data-sidebar-list-area] [role="treeitem"]')) {
            const result = readSearchResult(row)
            if (!result || typeof result.id !== 'string') continue
            const label = countLabels.get(result.id)
            if (!label || typeof result.snippet !== 'string' || !result.snippet.startsWith(label)) continue
            const spans = typeof row.querySelectorAll === 'function' ? row.querySelectorAll('span') : []
            let snippet
            for (const candidate of spans) {
              if (candidate.children && candidate.children.length === 0
                && candidate.textContent === result.snippet) {
                snippet = candidate
                break
              }
            }
            if (snippet === undefined) continue
            const textNode = firstTextNode(snippet)
            if (!textNode || textNode.nodeType !== 3 || typeof textNode.nodeValue !== 'string') continue
            if (textNode.nodeValue.length < label.length) continue
            const range = document.createRange()
            if (typeof range.setStart !== 'function' || typeof range.setEnd !== 'function') continue
            range.setStart(textNode, 0)
            range.setEnd(textNode, label.length)
            highlight.add(range)
            count += 1
          }
          if (count === 0) return
          try {
            window.CSS.highlights.set(COUNT_HIGHLIGHT_NAME, highlight)
          } catch {
            // The label keeps its normal text style when the registry refuses it.
          }
        }

        function formatSearchActivityTime(updatedAt, now) {
          if (!Number.isFinite(updatedAt) || updatedAt <= 0) return ''
          const elapsed = Math.max(0, now - updatedAt)
          if (elapsed < 60_000) return translate('activityNow')
          const minutes = Math.floor(elapsed / 60_000)
          if (minutes < 60) return translate('activityMinutes', { count: minutes })
          const hours = Math.floor(elapsed / 3_600_000)
          if (hours < 24) return translate('activityHours', { count: hours })
          const days = Math.floor(elapsed / 86_400_000)
          if (days < 30) return translate('activityDays', { count: days })
          if (days < 365) {
            return translate('activityMonths', { count: Math.max(1, Math.floor(days / 30)) })
          }
          return translate('activityYears', { count: Math.max(1, Math.floor(days / 365)) })
        }

        function formatSearchActivityAbsolute(updatedAt) {
          if (!Number.isFinite(updatedAt) || updatedAt <= 0) return ''
          const date = new Date(updatedAt)
          if (Number.isNaN(date.getTime())) return ''
          const pad = value => String(value).padStart(2, '0')
          return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
            + `${pad(date.getHours())}:${pad(date.getMinutes())}`
        }

        function searchResultMetaParts(row) {
          let injected
          const managed = []
          for (const child of row.children || []) {
            if (typeof child.hasAttribute === 'function' && child.hasAttribute('data-fcs-search-meta')) {
              injected = child
            } else {
              managed.push(child)
            }
          }
          const metaLine = managed[1]
          const workspaceEl = metaLine && metaLine.children && metaLine.children[0]
          return { injected, metaLine, workspaceEl }
        }

        function createSearchResultMetaRow() {
          const metaRow = document.createElement('div')
          metaRow.setAttribute('data-fcs-search-meta', '')
          metaRow.style.display = 'flex'
          metaRow.style.alignItems = 'baseline'
          metaRow.style.gap = '6px'
          metaRow.style.minWidth = '0'
          metaRow.style.margin = '0 0 2px calc(16px + var(--dsh-sidebar-label-gap))'
          metaRow.style.overflow = 'hidden'
          metaRow.style.whiteSpace = 'nowrap'
          metaRow.style.fontSize = '12px'
          metaRow.style.lineHeight = '17px'

          const workspace = document.createElement('span')
          workspace.setAttribute('data-fcs-search-meta-workspace', '')
          workspace.style.flex = '0 1 auto'
          workspace.style.minWidth = '0'
          workspace.style.overflow = 'hidden'
          workspace.style.textOverflow = 'ellipsis'
          workspace.style.whiteSpace = 'nowrap'
          workspace.style.fontWeight = '500'

          const separator = document.createElement('span')
          separator.setAttribute('aria-hidden', 'true')
          separator.textContent = '·'
          separator.style.flex = 'none'

          const time = document.createElement('span')
          time.setAttribute('data-fcs-search-meta-time', '')
          time.style.flex = 'none'
          time.style.fontVariantNumeric = 'tabular-nums'

          metaRow.appendChild(workspace)
          metaRow.appendChild(separator)
          metaRow.appendChild(time)
          return metaRow
        }

        function refreshSearchMetadata() {
          if (activeSearch === null || typeof document === 'undefined') return
          const listSnapshot = sessions.list && typeof sessions.list.getSnapshot === 'function'
            ? sessions.list.getSnapshot()
            : undefined
          const now = Date.now()
          for (const row of document.querySelectorAll('[data-sidebar-list-area] [role="treeitem"]')) {
            const result = readSearchResult(row)
            if (!result || typeof result.id !== 'string') continue
            const parts = searchResultMetaParts(row)
            const oldWorkspace = parts.workspaceEl && typeof parts.workspaceEl.textContent === 'string'
              ? parts.workspaceEl.textContent.trim()
              : ''
            const resultWorkspace = typeof result.workspace === 'string' ? result.workspace.trim() : ''
            const workspaceLabel = resultWorkspace || oldWorkspace || translate('metaUngrouped')
            const summary = listSnapshot && listSnapshot.byId ? listSnapshot.byId[result.id] : undefined
            const updatedAt = summary && Number.isFinite(summary.updatedAt) ? summary.updatedAt : 0
            const relative = formatSearchActivityTime(updatedAt, now)
            const absolute = formatSearchActivityAbsolute(updatedAt)
            const timeLabel = relative === '' ? '' : translate('metaLastActive', { time: relative })

            let metaRow = parts.injected
            if (metaRow === undefined) {
              metaRow = createSearchResultMetaRow()
              row.insertBefore(metaRow, row.firstElementChild)
            }
            if (!metaRow.children || metaRow.children.length < 3) continue
            const workspaceSpan = metaRow.children[0]
            const separator = metaRow.children[1]
            const timeSpan = metaRow.children[2]

            if (parts.workspaceEl) {
              if (!parts.workspaceEl.hasAttribute('data-fcs-search-meta-hidden-workspace')) {
                parts.workspaceEl.setAttribute(
                  'data-fcs-search-meta-original-display',
                  parts.workspaceEl.style.display || '',
                )
                parts.workspaceEl.setAttribute('data-fcs-search-meta-hidden-workspace', '')
              }
              if (parts.workspaceEl.style.display !== 'none') parts.workspaceEl.style.display = 'none'
            }

            if (workspaceSpan.textContent !== workspaceLabel) workspaceSpan.textContent = workspaceLabel
            if (timeSpan.textContent !== timeLabel) timeSpan.textContent = timeLabel
            workspaceSpan.style.display = workspaceLabel === '' ? 'none' : ''
            separator.style.display = workspaceLabel !== '' && timeLabel !== '' ? '' : 'none'
            timeSpan.style.display = timeLabel === '' ? 'none' : ''

            const textColor = result.archived === true
              ? 'var(--dsw-alias-label-caption)'
              : 'var(--dsw-alias-label-secondary)'
            workspaceSpan.style.color = textColor
            timeSpan.style.color = textColor
            separator.style.color = result.archived === true
              ? textColor
              : 'var(--dsw-alias-label-tertiary)'

            const tooltipTime = absolute || relative
            const tooltip = tooltipTime === ''
              ? workspaceLabel
              : translate('metaTooltip', { workspace: workspaceLabel, time: tooltipTime })
            if (metaRow.title !== tooltip) metaRow.title = tooltip
          }
        }

        function scheduleSearchMetaRefresh() {
          if (activeSearch === null || metaRefreshTimer !== undefined) return
          metaRefreshTimer = window.setTimeout(() => {
            metaRefreshTimer = undefined
            refreshSearchMetadata()
          }, 0)
        }

        function cleanupSearchMetadata() {
          if (typeof document === 'undefined') return
          for (const metaRow of document.querySelectorAll('[data-fcs-search-meta]')) {
            if (metaRow.parentNode) metaRow.parentNode.removeChild(metaRow)
          }
          for (const workspaceEl of document.querySelectorAll('[data-fcs-search-meta-hidden-workspace]')) {
            const original = workspaceEl.getAttribute('data-fcs-search-meta-original-display') || ''
            workspaceEl.style.display = original
            workspaceEl.removeAttribute('data-fcs-search-meta-hidden-workspace')
            workspaceEl.removeAttribute('data-fcs-search-meta-original-display')
          }
        }

        const openWrapper = function openSession(target) {
          clearTextHighlight()
          const sessionId = typeof target === 'string' ? target : undefined
          const pending = pendingOpen !== null && pendingOpen.sessionId === sessionId
            ? pendingOpen
            : undefined
          pendingOpen = null

          const result = originalOpenSession.call(this, target)
          if (cancelJump !== null) {
            cancelJump()
            cancelJump = null
          }
          jumpToken += 1
          const token = jumpToken
          if (pending !== undefined && sessionId !== undefined) {
            const controller = new AbortController()
            cancelJump = () => controller.abort()
            window.setTimeout(() => {
              if (controller.signal.aborted || token !== jumpToken) return
              void jumpToMatch(ctx, sessionId, pending.target, controller.signal, () => token === jumpToken)
                .catch((error) => {
                  if (!controller.signal.aborted) {
                    console.warn('[full-conversation-search] could not reveal the search match:', error)
                  }
                })
                .finally(() => {
                  if (token === jumpToken) cancelJump = null
                })
            }, 0)
          }
          return result
        }

        const onSearchResultClick = (event) => {
          if (activeSearch === null) return
          const target = event.target
          if (!target || typeof target.closest !== 'function') return
          if (target.closest('button, a, input, textarea, select, [role="button"]') !== null) return
          const row = target.closest('[role="treeitem"]')
          if (row === null) return
          if (row.closest('[data-sidebar-list-area]') === null) return
          if (typeof row.getAttribute === 'function'
            && row.getAttribute('aria-description') !== null) return
          const result = readSearchResult(row)
          let sessionId
          if (result !== undefined) {
            if (result.archived === true || typeof result.id !== 'string') return
            sessionId = result.id
          } else {
            sessionId = findSessionIdBySnippet(row, searchItems)
            if (sessionId === undefined) return
          }
          event.preventDefault()
          event.stopPropagation()
          event.stopImmediatePropagation()
          // Bypass the shipped result handler, which clears the query and
          // collapses search. Opening the session ourselves leaves both intact.
          const match = pendingMatches.get(sessionId)
          pendingOpen = null
          if (match !== undefined && match.total > 0) {
            const flatIndex = match.nextIndex % match.total
            const next = targetAtCycleIndex(match, flatIndex)
            if (next !== undefined) {
              match.nextIndex = (flatIndex + 1) % match.total
              pendingOpen = { sessionId, target: next }
            }
          }
          ctx.uiWorkspace.openSession(sessionId)
        }

        document.addEventListener('click', onSearchResultClick, true)
        sessionsMethod.proto.search = searchWrapper
        workspaceMethod.proto.openSession = openWrapper
        const sidebarList = document.querySelector('[data-sidebar-list-area]') || document.body
        if (sidebarList && typeof window.MutationObserver === 'function') {
          countObserver = new window.MutationObserver(() => {
            if (activeSearch === null) return
            if (countLabels.size > 0) scheduleCountHighlightRefresh()
            scheduleSearchMetaRefresh()
          })
          countObserver.observe(sidebarList, {
            childList: true,
            subtree: true,
            characterData: true,
          })
        }
        if (sessions.list && typeof sessions.list.subscribe === 'function') {
          metaSessionUnsubscribe = sessions.list.subscribe(scheduleSearchMetaRefresh)
        }
        if (typeof window.setInterval === 'function') {
          metaClockTimer = window.setInterval(() => {
            if (activeSearch !== null) scheduleSearchMetaRefresh()
          }, 60_000)
        }
        ctx.effect(() => () => {
          document.removeEventListener('click', onSearchResultClick, true)
          clearTextHighlight()
          clearCountHighlights()
          if (countObserver !== undefined) {
            countObserver.disconnect()
            countObserver = undefined
          }
          if (countRefreshTimer !== undefined) {
            window.clearTimeout(countRefreshTimer)
            countRefreshTimer = undefined
          }
          if (metaRefreshTimer !== undefined) {
            window.clearTimeout(metaRefreshTimer)
            metaRefreshTimer = undefined
          }
          if (metaClockTimer !== undefined) {
            if (typeof window.clearInterval === 'function') window.clearInterval(metaClockTimer)
            metaClockTimer = undefined
          }
          if (typeof metaSessionUnsubscribe === 'function') {
            metaSessionUnsubscribe()
            metaSessionUnsubscribe = undefined
          }
          cleanupSearchMetadata()
          if (styleElement !== undefined && styleElement.parentNode !== null) {
            styleElement.parentNode.removeChild(styleElement)
          }
          if (workspaceMethod.proto.openSession === openWrapper) {
            Object.defineProperty(workspaceMethod.proto, 'openSession', workspaceMethod.descriptor)
          }
          if (sessionsMethod.proto.search === searchWrapper) {
            Object.defineProperty(sessionsMethod.proto, 'search', sessionsMethod.descriptor)
          }
          if (cancelJump !== null) {
            cancelJump()
            cancelJump = null
          }
          activeSearch = null
          pendingMatches = new Map()
          pendingOpen = null
          searchItems = []
          countLabels = new Map()
        }, 'full-conversation-search: jump to search match')

        if (typeof ctx.inject === 'function') {
          ctx.inject(['slots', 'configForms'], (uiCtx) => {
            const form = uiCtx.configForms.get(SETTINGS_NAMESPACE)
            const syncForm = () => {
              const snapshot = form.getSnapshot()
              const value = snapshot.value
              const color = value && typeof value === 'object'
                ? normalizeHexColor(value.highlightColor)
                : undefined
              const current = appearanceStore.getSnapshot()
              appearanceStore.set({
                color: color ?? current.color,
                writable: snapshot.writable === true,
                ready: snapshot.status === 'ready',
              })
            }
            uiCtx.effect(() => {
              const off = form.subscribe(syncForm)
              syncForm()
              return off
            }, 'full-conversation-search: settings form')

            const setConversationSearchColor = async (input) => {
              const color = normalizeHexColor(input)
              if (color === undefined) return false
              const current = appearanceStore.getSnapshot()
              if (!current.ready || !current.writable) return false
              appearanceStore.set({ saving: true, error: false })
              let ok = false
              try {
                ok = await form.set('highlightColor', color)
              } catch {
                ok = false
              }
              if (ok) {
                appearanceStore.set({ color, saving: false, error: false })
                return true
              }
              appearanceStore.set({ saving: false, error: true })
              return false
            }
            const resetConversationSearchColor = () => setConversationSearchColor(DEFAULT_HIGHLIGHT_COLOR)
            const settingsInject = () => ({
              hooks: { searchSettings: appearanceStore, searchStorage: storageStore },
              setConversationSearchColor,
              resetConversationSearchColor,
              chooseSearchStorageLocation,
              clearSearchHistoryCache,
              refreshSearchStorage: refreshStorageState,
            })

            uiCtx.effect(() => uiCtx.configForms.whileServed(
              [SETTINGS_NAMESPACE],
              () => {
                const disposeSection = uiCtx.slots.inject('settings.section', () => uiCtx.slots.register({
                  name: 'settings.section',
                  id: SETTINGS_SECTION_ID,
                  order: 40,
                  label: () => translate('nav'),
                  locale: LOCALE_NAMESPACE,
                  inject: settingsInject,
                }, SearchSettingsSection))
                const disposeBundle = uiCtx.slots.inject('plugins.bundle.config', () => uiCtx.slots.register({
                  name: 'plugins.bundle.config',
                  key: 'dsh-full-conversation-search',
                  locale: LOCALE_NAMESPACE,
                  inject: settingsInject,
                }, SearchSettingsSection))
                return () => {
                  if (typeof disposeSection === 'function') disposeSection()
                  if (typeof disposeBundle === 'function') disposeBundle()
                }
              },
            ), 'full-conversation-search: settings surfaces')
          })
        }

        async function jumpToMatch(ctx, sessionId, target, signal, isCurrent) {
          const binding = await waitForBinding(ctx, sessionId, signal, isCurrent)
          if (signal.aborted || !isCurrent()) return
          await ensureSessionReady(binding, target, signal, isCurrent)
          if (signal.aborted || !isCurrent()) return
          await ensureChatView(signal, isCurrent)
          if (signal.aborted || !isCurrent()) return

          const conversation = ctx.uiConversation.binding(sessionId)
          const chatSource = conversation.target('chat')
          conversation.activate('chat')
          let node = await waitForChatNode(chatSource, target, signal, isCurrent)
          if (node === undefined) {
            const state = conversation.snapshot.getSnapshot()
            if (state && state.inheritedHistoryFolded === true) {
              conversation.setInheritedHistoryFolded(false)
              node = await waitForChatNode(chatSource, target, signal, isCurrent)
            }
          }
          if (node === undefined) throw new Error('matching conversation row was not found')

          let element = await waitForRenderedTarget(node.key, target, signal, isCurrent)
          revealHiddenAncestors(element)
          await waitForElementVisible(element, signal, isCurrent)
          if (signal.aborted || !isCurrent()) return

          let occurrence
          const direct = findTargetOccurrence(element, target)
          if (direct.found && direct.range !== undefined && rangeHasSize(direct.range)) {
            occurrence = direct.range
          } else {
            // Some content is materialized only once its row enters the
            // viewport. Reveal the row, then wait for the matched text.
            centerElementInScrollableAncestors(element)
            await sleep(SCROLL_SETTLE_MS, signal)
            if (signal.aborted || !isCurrent()) return
            element = await waitForRenderedTarget(node.key, target, signal, isCurrent)
            revealHiddenAncestors(element)
            await waitForElementVisible(element, signal, isCurrent)
            if (signal.aborted || !isCurrent()) return
            occurrence = await waitForOccurrence(element, target, signal, isCurrent)
          }
          if (signal.aborted || !isCurrent()) return
          if (occurrence === undefined || !rangeHasSize(occurrence)) {
            centerElementInScrollableAncestors(element)
            highlightElement(element)
            return
          }
          setHighlightedRange(occurrence)
          centerOccurrence(occurrence, element)
          highlightElement(element)
          const outlinedElement = element
          const stabilized = await stabilizeOccurrence(node.key, target, element, occurrence, signal, isCurrent)
          if (signal.aborted || !isCurrent()) return
          element = stabilized.element
          occurrence = stabilized.occurrence
          setHighlightedRange(occurrence)
          if (element !== outlinedElement) highlightElement(element)
        }

        async function waitForBinding(ctx, sessionId, signal, isCurrent) {
          const deadline = Date.now() + BINDING_WAIT_MS
          for (;;) {
            if (signal.aborted) signal.throwIfAborted()
            if (!isCurrent()) throw new Error('navigation superseded')
            const binding = ctx.sessions.binding(sessionId)
            if (binding !== undefined) return binding
            if (Date.now() >= deadline) throw new Error('session did not become active')
            await sleep(30, signal)
          }
        }

        async function ensureSessionReady(binding, target, signal, isCurrent) {
          const session = binding.session
          const deadline = Date.now() + LOAD_WAIT_MS
          for (;;) {
            if (signal.aborted) signal.throwIfAborted()
            if (!isCurrent()) throw new Error('navigation superseded')
            const snapshot = session.getSnapshot()
            if (snapshot.openState === 'error') throw new Error('session failed to open')
            if (snapshot.openState === 'open') break
            if (Date.now() >= deadline) throw new Error('session did not finish opening')
            await sleep(30, signal)
          }

          if (typeof session.loadThrough !== 'function') return
          for (;;) {
            if (signal.aborted) signal.throwIfAborted()
            if (!isCurrent()) throw new Error('navigation superseded')
            const window = binding.eventSource.getSnapshot()
            if (windowCovers(window, target.seq)) return
            if (!window.hasMore) throw new Error('target message is not in the loaded session history')
            const snapshot = session.getSnapshot()
            if (snapshot.historyLoadStatus === 'error') throw new Error('session history failed to load')
            if (Date.now() >= deadline) throw new Error('timed out loading the target message')
            if (snapshot.loadingOlder) {
              await sleep(40, signal)
              continue
            }
            try {
              await session.loadThrough(target.seq)
            } catch (error) {
              if (signal.aborted) throw error
            }
            if (windowCovers(binding.eventSource.getSnapshot(), target.seq)) return
            if (Date.now() >= deadline) throw new Error('timed out loading the target message')
            await sleep(40, signal)
          }
        }

        function windowCovers(window, seq) {
          if (!window || !Array.isArray(window.entries)) return false
          let first
          for (const entry of window.entries) {
            if (!entry || entry.type !== 'event' || !entry.event) continue
            const eventSeq = entry.event.seq
            if (!Number.isSafeInteger(eventSeq)) continue
            if (first === undefined || eventSeq < first) first = eventSeq
          }
          return first !== undefined && first <= seq
        }

        async function ensureChatView(signal, isCurrent) {
          const deadline = Date.now() + TAB_WAIT_MS
          for (;;) {
            if (signal.aborted) signal.throwIfAborted()
            if (!isCurrent()) return
            const firstTab = document.querySelector('[data-conversation-tabs] [role="tab"]')
            if (firstTab !== null) {
              // Chat is the fixed first View in DSH's tab strip. If the session
              // was last left on Trajectory (or another View), return to Chat so
              // its rows can be located.
              if (firstTab.getAttribute('aria-selected') !== 'true') {
                firstTab.click()
                await sleep(80, signal)
              }
              return
            }
            if (document.querySelector('[data-chat-node-key]') !== null) return
            if (Date.now() >= deadline) return
            await sleep(50, signal)
          }
        }

        function waitForChatNode(source, target, signal, isCurrent) {
          return new Promise((resolve) => {
            let settled = false
            let timer
            let unsubscribe
            const finish = (node) => {
              if (settled) return
              settled = true
              if (timer !== undefined) clearTimeout(timer)
              if (typeof unsubscribe === 'function') unsubscribe()
              signal.removeEventListener('abort', onAbort)
              resolve(node)
            }
            const onAbort = () => finish(undefined)
            const check = () => {
              if (settled) return
              if (signal.aborted || !isCurrent()) {
                finish(undefined)
                return
              }
              let snapshot
              try {
                snapshot = source.getSnapshot()
              } catch {
                return
              }
              if (!snapshot) return
              const node = findTargetChatNode(snapshot, target)
              if (node !== undefined) finish(node)
            }
            signal.addEventListener('abort', onAbort, { once: true })
            timer = setTimeout(() => finish(undefined), CHAT_NODE_WAIT_MS)
            try {
              unsubscribe = source.subscribe(check)
            } catch {
              finish(undefined)
              return
            }
            check()
          })
        }

        function findTargetChatNode(snapshot, target) {
          if (!snapshot || !snapshot.nodes || typeof snapshot.nodes.values !== 'function') return undefined
          const nodes = snapshot.nodes.values()
          if (target.type === 'user/message') {
            return nodes.find(node => (
              (node.kind === 'user' || node.kind === 'steering')
              && (node.anchorSeq === target.seq || (node.data && node.data.seq === target.seq))
            ))
          }
          if (target.type === 'assistant/message') {
            const assistants = nodes.filter(node => node.kind === 'assistant-step')
            const exact = assistants.find(node => (
              node.data && node.data.finalNode && node.data.finalNode.seq === target.seq
            ))
            if (exact !== undefined) return exact
            if (Number.isSafeInteger(target.turn) && Number.isSafeInteger(target.step)) {
              const located = assistants.find(node => (
                node.data && node.data.turn === target.turn && node.data.step === target.step
              ))
              if (located !== undefined) return located
            }
            return assistants.find(node => node.anchorSeq === target.seq)
          }
          return undefined
        }

        async function waitForRenderedTarget(nodeKey, target, signal, isCurrent) {
          const deadline = Date.now() + ELEMENT_WAIT_MS
          for (;;) {
            if (signal.aborted) signal.throwIfAborted()
            if (!isCurrent()) throw new Error('navigation superseded')
            const rendered = findRenderedTarget(nodeKey, target)
            if (rendered !== undefined) return rendered
            if (Date.now() >= deadline) throw new Error('matching conversation row did not render')
            await sleep(50, signal)
          }
        }

        function revealHiddenAncestors(element) {
          let current = element
          while (current && current !== document.body) {
            if (current.hasAttribute && current.hasAttribute('hidden')) {
              try {
                current.dispatchEvent(new Event('beforematch'))
              } catch {
                // A host that does not support searchable hiding needs no reveal.
              }
            }
            current = current.parentElement
          }
        }

        async function waitForElementVisible(element, signal, isCurrent) {
          const deadline = Date.now() + HIDDEN_REVEAL_WAIT_MS
          for (;;) {
            if (signal.aborted) signal.throwIfAborted()
            if (!isCurrent()) return
            const rect = element.getBoundingClientRect()
            if (rect.height > 0 && rect.width > 0) return
            if (Date.now() >= deadline) throw new Error('matching conversation row stayed hidden')
            await sleep(50, signal)
          }
        }

        async function waitForOccurrence(element, target, signal, isCurrent) {
          const deadline = Date.now() + OCCURRENCE_WAIT_MS
          for (;;) {
            if (signal.aborted) signal.throwIfAborted()
            if (!isCurrent()) throw new Error('navigation superseded')
            const found = findTargetOccurrence(element, target)
            if (found.found && found.range !== undefined && rangeHasSize(found.range)) {
              return found.range
            }
            if (Date.now() >= deadline) return found.range
            if (found.range !== undefined) {
              const parent = found.range.startContainer && found.range.startContainer.parentElement
              if (parent) revealHiddenAncestors(parent)
            } else {
              revealHiddenAncestors(element)
            }
            await sleep(50, signal)
          }
        }

        async function stabilizeOccurrence(nodeKey, target, initialElement, initialRange, signal, isCurrent) {
          let element = initialElement
          let occurrence = initialRange
          let userMoved = false
          const scroller = findConversationScroller(initialElement)
          const onUserIntent = () => { userMoved = true }
          const intentTypes = ['wheel', 'pointerdown', 'touchstart', 'keydown']
          if (scroller && typeof scroller.addEventListener === 'function') {
            for (const type of intentTypes) {
              scroller.addEventListener(type, onUserIntent, { capture: true, passive: true })
            }
          }
          try {
            for (const delay of OCCURRENCE_STABILIZE_DELAYS) {
              await sleep(delay, signal)
              if (signal.aborted || !isCurrent() || userMoved) break
              const current = findRenderedTarget(nodeKey, target)
              if (current === undefined) continue
              const rect = current.getBoundingClientRect()
              revealHiddenAncestors(current)
              if (rect.width <= 0 || rect.height <= 0) continue
              const found = findTargetOccurrence(current, target)
              if (!found.found || found.range === undefined || !rangeHasSize(found.range)) continue
              element = current
              occurrence = found.range
              setHighlightedRange(occurrence)
              centerOccurrence(occurrence, element)
            }
          } finally {
            if (scroller && typeof scroller.removeEventListener === 'function') {
              for (const type of intentTypes) {
                scroller.removeEventListener(type, onUserIntent, { capture: true })
              }
            }
          }
          return { element, occurrence }
        }

        function highlightElement(element) {
          if (typeof element.animate !== 'function' || prefersReducedMotion()) return
          try {
            element.animate([
              {
                outline: '2px solid var(--dsw-alias-brand-primary)',
                outlineOffset: '2px',
              },
              {
                outline: '2px solid transparent',
                outlineOffset: '2px',
              },
            ], { duration: 2200, easing: 'ease-out' })
          } catch {
            // The jump already landed; highlighting is best-effort.
          }
        }

        function sleep(ms, signal) {
          return new Promise((resolve, reject) => {
            if (signal.aborted) {
              reject(signal.reason)
              return
            }
            let timer
            const onAbort = () => {
              clearTimeout(timer)
              reject(signal.reason)
            }
            timer = setTimeout(() => {
              signal.removeEventListener('abort', onAbort)
              resolve()
            }, ms)
            signal.addEventListener('abort', onAbort, { once: true })
          })
        }
      },
    }

    function findMethod(service, name) {
      let proto = service === undefined || service === null ? undefined : Object.getPrototypeOf(service)
      while (proto && proto !== Object.prototype) {
        const descriptor = Object.getOwnPropertyDescriptor(proto, name)
        if (descriptor && typeof descriptor.value === 'function') return { proto, descriptor }
        proto = Object.getPrototypeOf(proto)
      }
      return undefined
    }

    function normalizeMatchText(value) {
      return value.replace(/\s+/gu, ' ').trim().toLocaleLowerCase()
    }

    function findRenderedTarget(nodeKey, target) {
      const candidates = []
      for (const element of document.querySelectorAll('[data-chat-node-key]')) {
        if (element.getAttribute('data-chat-node-key') === nodeKey) candidates.push(element)
      }
      if (candidates.length === 0) return undefined
      const query = normalizeMatchText(target.query)
      const preferred = candidates.filter(element => (
        element.getAttribute('data-chat-group-part') !== 'reasoning'
      ))
      const withMatch = query === ''
        ? undefined
        : preferred.find(element => normalizeMatchText(element.textContent || '').includes(query))
      if (withMatch !== undefined) return withMatch
      if (preferred.length > 0) return preferred[0]
      return candidates[0]
    }

    function readSearchResult(element) {
      const key = Object.getOwnPropertyNames(element).find(name => (
        name.startsWith('__reactFiber$') || name.startsWith('__reactInternalInstance$')
      ))
      let fiber = key === undefined ? undefined : element[key]
      while (fiber) {
        const result = fiber.memoizedProps && fiber.memoizedProps.result
        if (result && typeof result === 'object' && typeof result.id === 'string') return result
        fiber = fiber.return
      }
      return undefined
    }

    function findSessionIdBySnippet(row, items) {
      const text = row.textContent || ''
      if (text === '') return undefined
      let found
      for (const item of items) {
        if (!item || typeof item.sessionId !== 'string') continue
        if (typeof item.snippet !== 'string' || item.snippet === '') continue
        if (!text.includes(item.snippet)) continue
        if (found !== undefined && found !== item.sessionId) return undefined
        found = item.sessionId
      }
      return found
    }

    function prefersReducedMotion() {
      return typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    }

    function normalizeHexColor(value) {
      if (typeof value !== 'string') return undefined
      const color = value.trim().toLowerCase()
      return /^#[0-9a-f]{6}$/.test(color) ? color : undefined
    }

    function readColorFromRef(ref) {
      if (!ref || typeof ref.get !== 'function') return undefined
      try {
        return normalizeHexColor(ref.get())
      } catch {
        return undefined
      }
    }

    function hexToRgb(hex) {
      return {
        r: Number.parseInt(hex.slice(1, 3), 16),
        g: Number.parseInt(hex.slice(3, 5), 16),
        b: Number.parseInt(hex.slice(5, 7), 16),
      }
    }

    function readableTextColor(color) {
      const { r, g, b } = hexToRgb(color)
      const linear = channel => {
        const value = channel / 255
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      }
      const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
      return luminance > 0.179 ? '#000000' : '#ffffff'
    }

    function createAppearanceStore(initial) {
      let state = { ...initial }
      const listeners = new Set()
      return {
        getSnapshot() {
          return state
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set(patch) {
          const next = { ...state, ...patch }
          if (patch.color !== undefined) {
            const color = normalizeHexColor(patch.color)
            if (color === undefined) delete next.color
            else next.color = color
          }
          if (next.color === state.color
            && next.writable === state.writable
            && next.ready === state.ready
            && next.saving === state.saving
            && next.error === state.error) return
          state = next
          for (const listener of [...listeners]) listener()
        },
      }
    }

    function createStorageStore(initial) {
      let state = { ...initial }
      const listeners = new Set()
      return {
        getSnapshot() {
          return state
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set(patch) {
          let changed = false
          for (const key of Object.keys(patch)) {
            if (state[key] !== patch[key]) {
              changed = true
              break
            }
          }
          if (!changed) return
          state = { ...state, ...patch }
          for (const listener of [...listeners]) listener()
        },
      }
    }

    function formatBytes(bytes) {
      if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
      const units = ['B', 'KB', 'MB', 'GB', 'TB']
      let value = bytes
      let index = 0
      while (value >= 1024 && index < units.length - 1) {
        value /= 1024
        index += 1
      }
      return `${index === 0 ? value : value.toFixed(1)} ${units[index]}`
    }

    function highlightStyleText(color) {
      const background = normalizeHexColor(color) ?? DEFAULT_HIGHLIGHT_COLOR
      const foreground = readableTextColor(background)
      return [
        `::highlight(${HIGHLIGHT_NAME}) { background-color: ${background}; color: ${foreground}; }`,
        `::highlight(${COUNT_HIGHLIGHT_NAME}) { background-color: ${background}; color: ${foreground}; }`,
      ].join('\n')
    }

    function createHighlightStyleElement() {
      if (typeof document === 'undefined'
        || typeof document.createElement !== 'function'
        || !document.head
        || typeof document.head.appendChild !== 'function') return undefined
      const style = document.createElement('style')
      style.setAttribute('data-dsh-full-conversation-search', 'highlight')
      document.head.appendChild(style)
      return style
    }

    function supportsTextHighlight() {
      return typeof window !== 'undefined'
        && typeof window.Highlight === 'function'
        && typeof window.CSS !== 'undefined'
        && window.CSS !== null
        && typeof window.CSS.highlights !== 'undefined'
        && window.CSS.highlights !== null
        && typeof window.CSS.highlights.set === 'function'
    }

    function clearTextHighlight() {
      if (!supportsTextHighlight()) return
      try {
        window.CSS.highlights.delete(HIGHLIGHT_NAME)
      } catch {
        // Highlight gaps are allowed to degrade to the row outline.
      }
    }

    function clearCountHighlights() {
      if (typeof window === 'undefined'
        || typeof window.CSS === 'undefined'
        || window.CSS === null
        || typeof window.CSS.highlights === 'undefined'
        || window.CSS.highlights === null) return
      try {
        window.CSS.highlights.delete(COUNT_HIGHLIGHT_NAME)
      } catch {
        // Count labels stay readable as secondary text when highlights are unavailable.
      }
    }

    function firstTextNode(element) {
      if (typeof document === 'undefined'
        || typeof document.createTreeWalker !== 'function') return undefined
      const showText = typeof window !== 'undefined' && window.NodeFilter
        ? window.NodeFilter.SHOW_TEXT
        : 4
      const walker = document.createTreeWalker(element, showText)
      return walker.nextNode() || undefined
    }

    function domPatternSource(query) {
      const parts = query.trim().split(/\s+/u).filter(Boolean)
      if (parts.length === 0) return undefined
      return parts
        .map(part => part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
        .join('\\s+')
    }

    function occurrenceIndexOf(target) {
      return Number.isSafeInteger(target.occurrenceIndex) && target.occurrenceIndex >= 0
        ? target.occurrenceIndex
        : 0
    }

    function findTargetOccurrence(element, target) {
      const query = typeof target.query === 'string' ? target.query : ''
      return findOccurrenceRange(element, query, occurrenceIndexOf(target))
    }

    function findOccurrenceRange(element, query, targetIndex) {
      if (typeof document === 'undefined'
        || typeof document.createRange !== 'function'
        || typeof document.createTreeWalker !== 'function') return { found: false, range: undefined }
      const source = domPatternSource(query)
      if (source === undefined) return { found: false, range: undefined }
      const pattern = new RegExp(source, 'giu')
      const showText = typeof window !== 'undefined' && window.NodeFilter
        ? window.NodeFilter.SHOW_TEXT
        : 4
      const walker = document.createTreeWalker(element, showText)
      let index = 0
      let last
      let node = walker.nextNode()
      while (node !== null) {
        const parent = node.parentElement
        if (!parent || parent.closest('[hidden], [aria-hidden="true"]') === null) {
          const text = node.nodeValue || ''
          if (text !== '') {
            pattern.lastIndex = 0
            let match
            while ((match = pattern.exec(text)) !== null) {
              if (match[0].length === 0) {
                pattern.lastIndex += 1
                continue
              }
              const range = document.createRange()
              range.setStart(node, match.index)
              range.setEnd(node, match.index + match[0].length)
              if (index === targetIndex) return { found: true, range }
              last = range
              index += 1
            }
          }
        }
        node = walker.nextNode()
      }
      return { found: false, range: last }
    }

    function rangeHasSize(range) {
      if (!range || typeof range.getBoundingClientRect !== 'function') return true
      const rect = range.getBoundingClientRect()
      return rect.width > 0 || rect.height > 0
    }

    function setHighlightedRange(range) {
      clearTextHighlight()
      if (!range || !supportsTextHighlight()) return
      try {
        const highlight = new window.Highlight()
        highlight.add(range)
        window.CSS.highlights.set(HIGHLIGHT_NAME, highlight)
      } catch {
        // The row outline remains as the fallback when the highlight registry rejects the range.
      }
    }

    function findConversationScroller(node) {
      let element = node && node.nodeType === 1 ? node : node && node.parentElement
      while (element) {
        if (typeof element.hasAttribute === 'function'
          && element.hasAttribute('data-conversation-scroll')) return element
        element = element.parentElement
      }
      return undefined
    }

    function isScrollableElement(element) {
      if (!element || typeof element.getBoundingClientRect !== 'function') return false
      if (element.scrollHeight <= element.clientHeight + 1
        && element.scrollWidth <= element.clientWidth + 1) return false
      if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return false
      const style = window.getComputedStyle(element)
      return /(auto|scroll|overlay)/.test(style.overflowY)
        || /(auto|scroll|overlay)/.test(style.overflowX)
    }

    function visibleScrollBand(element) {
      const box = element.getBoundingClientRect()
      const band = { top: box.top, bottom: box.bottom }
      const composer = typeof element.querySelector === 'function'
        ? element.querySelector('[data-composer-seat]')
        : null
      if (composer !== null) {
        const composerRect = composer.getBoundingClientRect()
        if (composerRect.height > 0 && composerRect.top > box.top + 1 && composerRect.top < box.bottom - 1) {
          band.bottom = composerRect.top
        }
      }
      if (band.bottom - band.top < 1) band.bottom = box.bottom
      return band
    }

    function notifyChatReaderIntent(primary, fallbackElement, current) {
      if (!primary || typeof Event !== 'function') return
      const target = fallbackElement || current
      if (!target || typeof target.dispatchEvent !== 'function') return
      if (typeof primary.contains === 'function' && !primary.contains(target)) return
      try {
        target.dispatchEvent(new Event('beforematch', { bubbles: true, cancelable: true }))
      } catch {
        // The chat viewport may not expose reading intent in every embed.
      }
    }

    function centerInScrollableAncestors(getRect, startNode, fallbackElement) {
      const initialRect = getRect()
      if (!initialRect || (initialRect.width <= 0 && initialRect.height <= 0)) {
        if (fallbackElement && typeof fallbackElement.scrollIntoView === 'function') {
          fallbackElement.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' })
        }
        return false
      }
      let current = startNode
      if (current && current.nodeType !== 1) current = current.parentElement
      if (!current) current = fallbackElement
      if (!current) return false
      const primary = findConversationScroller(current)
      notifyChatReaderIntent(primary, fallbackElement, current)
      let handled = false
      for (let element = current; element; element = element.parentElement) {
        const atPrimary = element === primary
        if (!isScrollableElement(element)) {
          if (atPrimary) break
          continue
        }
        const rect = getRect()
        if (!rect || (rect.width <= 0 && rect.height <= 0)) break
        handled = true
        const style = window.getComputedStyle(element)
        const box = element.getBoundingClientRect()
        const band = visibleScrollBand(element)
        let top = element.scrollTop
        let left = element.scrollLeft
        if (/(auto|scroll|overlay)/.test(style.overflowY)) {
          const max = Math.max(0, element.scrollHeight - element.clientHeight)
          const desired = element.scrollTop + (rect.top + rect.height / 2)
            - (band.top + band.bottom) / 2
          top = Math.max(0, Math.min(desired, max))
        }
        if (/(auto|scroll|overlay)/.test(style.overflowX)) {
          const max = Math.max(0, element.scrollWidth - element.clientWidth)
          const desired = element.scrollLeft + (rect.left + rect.width / 2)
            - (box.left + box.right) / 2
          left = Math.max(0, Math.min(desired, max))
        }
        if (Math.abs(top - element.scrollTop) > 1 || Math.abs(left - element.scrollLeft) > 1) {
          if (typeof element.scrollTo === 'function') {
            element.scrollTo({ top, left, behavior: 'auto' })
          } else {
            element.scrollTop = top
            element.scrollLeft = left
          }
        }
        if (atPrimary) break
      }
      if (!handled && primary === undefined) {
        const view = typeof window !== 'undefined'
          && typeof window.scrollTo === 'function'
          && typeof window.innerHeight === 'number'
          ? window
          : undefined
        const scrolling = typeof document !== 'undefined'
          ? (document.scrollingElement || document.documentElement)
          : undefined
        if (view && scrolling && scrolling.scrollHeight > scrolling.clientHeight + 1 && view.innerHeight > 0) {
          const rect = getRect()
          if (rect && (rect.width > 0 || rect.height > 0)) {
            const current = typeof view.scrollY === 'number' ? view.scrollY : scrolling.scrollTop
            const desired = current + (rect.top + rect.height / 2) - view.innerHeight / 2
            view.scrollTo({ top: Math.max(0, desired), behavior: 'auto' })
            handled = true
          }
        }
      }
      if (!handled && fallbackElement && typeof fallbackElement.scrollIntoView === 'function') {
        fallbackElement.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' })
      }
      return handled
    }

    function centerRangeInScrollableAncestors(range, fallbackElement) {
      if (!range || typeof range.getBoundingClientRect !== 'function') {
        if (fallbackElement && typeof fallbackElement.scrollIntoView === 'function') {
          fallbackElement.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' })
        }
        return false
      }
      let startNode = range.startContainer
      if (!startNode && range.commonAncestorContainer) startNode = range.commonAncestorContainer
      return centerInScrollableAncestors(
        () => range.getBoundingClientRect(),
        startNode,
        fallbackElement,
      )
    }

    function centerElementInScrollableAncestors(element) {
      if (!element || typeof element.getBoundingClientRect !== 'function') return false
      return centerInScrollableAncestors(
        () => element.getBoundingClientRect(),
        element,
        element,
      )
    }

    function centerOccurrence(range, fallbackElement) {
      return centerRangeInScrollableAncestors(range, fallbackElement)
    }

    function buildMatchState(item, query) {
      const targets = []
      if (Array.isArray(item.targets)) {
        const seen = new Set()
        for (const raw of item.targets) {
          if (!raw || !Number.isSafeInteger(raw.seq)
            || !Number.isSafeInteger(raw.occurrences) || raw.occurrences <= 0) continue
          if (raw.type !== 'user/message' && raw.type !== 'assistant/message') continue
          if (seen.has(raw.seq)) continue
          seen.add(raw.seq)
          targets.push({
            seq: raw.seq,
            type: raw.type,
            ...(Number.isSafeInteger(raw.turn) ? { turn: raw.turn } : {}),
            ...(Number.isSafeInteger(raw.step) ? { step: raw.step } : {}),
            occurrences: raw.occurrences,
          })
        }
      }
      if (targets.length === 0) {
        const match = item.match
        if (match && Number.isSafeInteger(match.seq)
          && (match.type === 'user/message' || match.type === 'assistant/message')) {
          targets.push({
            seq: match.seq,
            type: match.type,
            ...(Number.isSafeInteger(match.turn) ? { turn: match.turn } : {}),
            ...(Number.isSafeInteger(match.step) ? { step: match.step } : {}),
            occurrences: 1,
          })
        }
      }
      if (targets.length === 0) return undefined
      targets.sort((a, b) => a.seq - b.seq)
      const total = targets.reduce((sum, target) => sum + target.occurrences, 0)
      if (total <= 0) return undefined
      const suppliedStart = Number.isSafeInteger(item.startIndex)
        && item.startIndex >= 0 && item.startIndex < total
      let start = suppliedStart ? item.startIndex : 0
      if (!suppliedStart) {
        let offset = 0
        for (const target of targets) {
          if (item.match && target.seq === item.match.seq) {
            start = offset
            break
          }
          offset += target.occurrences
        }
      }
      return {
        query: typeof query === 'string' ? query : '',
        targets,
        total,
        nextIndex: start,
      }
    }

    function targetAtCycleIndex(match, index) {
      let remaining = Number.isSafeInteger(index) && index >= 0 ? index : 0
      for (const target of match.targets) {
        if (remaining < target.occurrences) {
          return {
            seq: target.seq,
            type: target.type,
            ...(target.turn === undefined ? {} : { turn: target.turn }),
            ...(target.step === undefined ? {} : { step: target.step }),
            occurrences: target.occurrences,
            occurrenceIndex: remaining,
            query: match.query,
          }
        }
        remaining -= target.occurrences
      }
      return undefined
    }

    function SearchSettingsSection(props) {
      const h = React.createElement
      const t = props.t
      const state = props.useSearchSettings(snapshot => snapshot)
      const storage = props.useSearchStorage(snapshot => snapshot)
      const [confirmingClear, setConfirmingClear] = React.useState(false)
      React.useEffect(() => {
        void props.refreshSearchStorage()
      }, [])
      React.useEffect(() => {
        if (!storage.progress || storage.busy || storage.error) return
        const timer = setTimeout(() => void props.refreshSearchStorage(), 500)
        return () => clearTimeout(timer)
      }, [storage.progress, storage.busy, storage.error])
      const disabled = !state.ready || !state.writable || state.saving
      const color = state.color
      const storageDisabled = storage.busy || !storage.ready
      const storageStatus = storage.error
        ? `${t('operationFailed')}: ${storage.error}`
        : storage.busy
          ? t('working')
          : storage.notice
            ? t(storage.notice)
            : !storage.ready
              ? t('loading')
              : ''
      const storageButtonStyle = (isDisabled) => ({
        padding: '4px 10px',
        borderRadius: '6px',
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: '12px',
        lineHeight: '18px',
        cursor: isDisabled ? 'default' : 'pointer',
        opacity: isDisabled ? 0.5 : 1,
      })
      const swatches = PRESET_COLORS.map(preset => h('button', {
        key: preset.color,
        type: 'button',
        disabled,
        'aria-label': t(preset.key),
        'aria-pressed': color === preset.color,
        title: t(preset.key),
        onClick: () => { void props.setConversationSearchColor(preset.color) },
        style: {
          width: '28px',
          height: '28px',
          padding: 0,
          borderRadius: '999px',
          border: '1px solid var(--dsw-alias-border-l2)',
          backgroundColor: preset.color,
          boxShadow: color === preset.color
            ? '0 0 0 2px var(--dsw-alias-bg-base), 0 0 0 4px var(--dsw-alias-brand-primary)'
            : 'none',
          cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.5 : 1,
          boxSizing: 'border-box',
        },
      }))
      const status = state.error
        ? t('saveFailed')
        : state.saving
          ? t('saving')
          : !state.ready
            ? t('loading')
            : ''
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '560px' } },
        h('div', null,
          h('h3', { style: { margin: 0, fontSize: '14px', lineHeight: '20px', fontWeight: 600, color: 'var(--dsw-alias-label-primary)' } }, t('title')),
          h('p', { style: { margin: '4px 0 0', fontSize: '13px', lineHeight: '20px', color: 'var(--dsw-alias-label-secondary)' } }, t('description')),
        ),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' } }, swatches),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' } },
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--dsw-alias-label-primary)' } },
            t('custom'),
            h('input', {
              type: 'color',
              value: color,
              disabled,
              'aria-label': t('custom'),
              onChange: (event) => { void props.setConversationSearchColor(event.target.value) },
              style: {
                width: '34px',
                height: '28px',
                padding: 0,
                border: '1px solid var(--dsw-alias-border-l1)',
                borderRadius: '6px',
                background: 'var(--dsw-alias-bg-layer-1)',
                cursor: disabled ? 'default' : 'pointer',
                opacity: disabled ? 0.5 : 1,
              },
            }),
          ),
          h('span', { style: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } }, color.toUpperCase()),
          h('button', {
            type: 'button',
            disabled,
            onClick: () => { void props.resetConversationSearchColor() },
            style: {
              padding: '4px 10px',
              borderRadius: '6px',
              border: '1px solid var(--dsw-alias-border-l1)',
              background: 'var(--dsw-alias-bg-layer-2)',
              color: 'var(--dsw-alias-label-primary)',
              fontSize: '12px',
              lineHeight: '18px',
              cursor: disabled ? 'default' : 'pointer',
              opacity: disabled ? 0.5 : 1,
            },
          }, t('reset')),
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--dsw-alias-label-secondary)' } },
          t('previewLabel'),
          h('span', {
            style: {
              backgroundColor: color,
              color: readableTextColor(color),
              padding: '2px 6px',
              borderRadius: '4px',
            },
          }, t('preview')),
        ),
        h('div', {
          role: 'status',
          'aria-live': 'polite',
          style: {
            minHeight: '18px',
            fontSize: '12px',
            lineHeight: '18px',
            color: state.error ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-secondary)',
          },
        }, status),
        h('div', {
          style: {
            borderTop: '1px solid var(--dsw-alias-border-l1)',
            paddingTop: '14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          },
        },
          h('h3', { style: { margin: 0, fontSize: '14px', lineHeight: '20px', fontWeight: 600, color: 'var(--dsw-alias-label-primary)' } }, t('storageTitle')),
          h('p', { style: { margin: 0, fontSize: '13px', lineHeight: '20px', color: 'var(--dsw-alias-label-secondary)' } }, t('storageDescription')),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
            h('span', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } }, t('storageLocation')),
            h('code', {
              style: {
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                fontSize: '12px',
                lineHeight: '18px',
                color: 'var(--dsw-alias-label-primary)',
                wordBreak: 'break-all',
              },
            }, storage.directory || t('loading')),
            storage.directory !== '' && storage.directory === storage.defaultDirectory
              ? h('span', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } }, t('storageDefault'))
              : null,
          ),
          h('div', {
            style: {
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '16px',
              fontSize: '13px',
              color: 'var(--dsw-alias-label-primary)',
            },
          },
            h('span', null,
              `${t('storageSize')}: `,
              h('strong', { style: { fontWeight: 600 } }, formatBytes(storage.sizeBytes)),
            ),
            h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, `${t('storageEntries')}: ${storage.progress ? storage.progress.done + "/" + storage.progress.total : storage.entryCount}`),
          ),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' } },
            h('button', {
              type: 'button',
              disabled: storageDisabled,
              onClick: () => {
                setConfirmingClear(false)
                void props.chooseSearchStorageLocation()
              },
              style: storageButtonStyle(storageDisabled),
            }, t('chooseLocation')),
            h('button', {
              type: 'button',
              disabled: storageDisabled,
              onClick: () => setConfirmingClear(true),
              style: {
                ...storageButtonStyle(storageDisabled),
                border: '1px solid var(--dsw-alias-state-error-primary)',
                color: 'var(--dsw-alias-state-error-primary)',
              },
            }, t('clearCache')),
          ),
          confirmingClear
            ? h('div', {
              style: {
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                padding: '10px',
                borderRadius: '8px',
                border: '1px solid var(--dsw-alias-state-error-primary)',
                background: 'var(--dsw-alias-bg-layer-2)',
              },
            },
              h('span', { style: { fontSize: '13px', lineHeight: '20px', color: 'var(--dsw-alias-label-primary)' } }, t('clearConfirm')),
              h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '10px' } },
                h('button', {
                  type: 'button',
                  disabled: storageDisabled,
                  onClick: () => {
                    setConfirmingClear(false)
                    void props.clearSearchHistoryCache()
                  },
                  style: {
                    ...storageButtonStyle(storageDisabled),
                    border: '1px solid var(--dsw-alias-state-error-primary)',
                    color: 'var(--dsw-alias-state-error-primary)',
                  },
                }, t('confirmClear')),
                h('button', {
                  type: 'button',
                  disabled: storage.busy,
                  onClick: () => setConfirmingClear(false),
                  style: storageButtonStyle(storage.busy),
                }, t('cancel')),
              ),
            )
            : null,
          h('div', {
            role: 'status',
            'aria-live': 'polite',
            style: {
              minHeight: '18px',
              fontSize: '12px',
              lineHeight: '18px',
              color: storage.error ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-secondary)',
            },
          }, storageStatus),
        ),
      )
    }
  },
})
