# 提问与结论搜索

搜索侧边栏原有的会话搜索框，只替换它的**内容检索**部分。标题、工作区和会话 ID 的本地匹配保持原样。输入框的占位文字仍可能是旧文案“搜索会话名称”。

## 安装脚本

仓库根目录包含 Windows 和 macOS 的安装脚本，用于把当前仓库安装到 DSH Desktop 的 `desktop` profile。脚本会调用 DSH 安装自带的 `dsh plugin` 命令，以本地 `link:` 方式安装这个目录，并确认 `dsh.profile.bundles` 已选中该插件；不下载外部脚本。

前提：至少启动过一次 DSH，且 `desktop` profile 已初始化。

### Windows

- 双击 `install.cmd`，或在 **独立的** PowerShell 窗口中运行：

  ```powershell
  powershell -ExecutionPolicy Bypass -File .\install.ps1
  ```

- 如果 DSH 正在运行，脚本会提示你保存工作，然后关闭 DSH、安装插件，并重新打开 DSH。加 `-Yes` 可跳过关闭确认。
- 其他参数：`-Check` 只显示检测结果、不修改任何内容；`-NoRestart` 安装后不重新打开 DSH；`-AppPath` 指定 `DeepSeek Harness.exe` 或安装目录；`-CliPath` 指定 `dsh.cmd`。

### macOS

- 双击 `install.command`，或在 **独立的** 终端中运行：

  ```sh
  chmod +x install.sh
  ./install.sh
  ```

- 如果 macOS 阻止直接打开 `install.command`，可右键选择“打开”，或直接在终端执行 `bash install.sh`。
- 如果 DSH 正在运行，脚本会提示你保存工作，然后关闭 DSH、安装插件，并重新打开 DSH。加 `--yes` 可跳过关闭确认。
- 其他参数：`--check` 只显示检测结果、不修改任何内容；`--no-restart` 安装后不重新打开 DSH；`--app` 指定 `DeepSeek Harness.app` 或可执行文件；`--cli` 指定 `dsh`。

### 注意事项

- DSH Desktop 的 `desktop` profile 在运行期间由桌面应用独占，安装时 DSH 必须完全退出。脚本会自动关闭并重新打开 DSH；不要从 DSH 的内置终端运行它，否则关闭 DSH 也会终止安装进程。脚本检测到这种环境时会拒绝继续，请从 Windows Terminal/PowerShell 或 macOS 终端运行。
- 如果安装时 DSH 没有运行，脚本只写入 profile，不会自动启动 DSH；下次启动后生效。安装完成后可在 **Plugins** 页面确认插件已启用。
- 脚本默认使用正在运行的 DSH 安装自带的 CLI 和 profile 路径；如果没有运行中的 DSH 且使用了自定义 `DSH_HOME`，请先在终端设置同名环境变量。

## 搜索范围

对所有可见工作区的普通会话，按不区分大小写的字面文本匹配会话日志中的以下内容：

- 用户实际输入的提问（`user/message`，来源为 `user` 且带有 `rpcId`；不含可选插件合成的无 `rpcId` 的 `user` 通知）；
- 助手结论回复的文本（`assistant/message`，且该消息不含工具调用块）。

不搜索以下内容：

- 工具调用参数、命令调用和命令输出；
- 带工具调用的助手中间回复；
- 思考内容（reasoning）；
- 运行时注入的上下文、技能目录、时间上下文、审批文本等非用户输入；
- 请求头、系统/开发者消息；
- 图片和附件。

匹配的是会话日志中出现过的提问和结论，因此已经被压缩或替换的旧消息仍可能命中；后续的阴影化不会删除已经在结果中的匹配。它支持匹配较大词内的片段，以及紧邻中文字符的文本，例如 `端口8000`、`0x8000`、`48000` 中的 `8000`。

## 点击结果跳转

点击内容搜索结果会打开关联会话，并定位到匹配的具体文字：

1. 等待会话打开，必要时切回 Chat 视图；
2. 加载会话历史，直到窗口覆盖匹配事件（包含等待正在进行的单页历史加载结束）；
3. 展开被折叠的流程行；
4. 直接定位当前命中的具体文字，并把它滚动到会话滚动区域的**可见阅读区**中央；这个阅读区会扣除底部输入框等固定区域。即使目标消息（例如很长的用户输入）高于整个视口，也以实际命中文字为准，不会只把整条消息居中；
5. 点击后的一小段时间内会反复确认滚动位置：窗口尺寸、侧栏、输入框高度变化，或会话恢复、折叠展开导致重新排版时，会继续校正到命中文字；用户自己滚动或按键后会立即停止校正；
6. 用设置中的底色只标记当前匹配的文字（默认绿色），并用主题品牌色的短暂描边标出整条消息（开启减少动态效果时跳过描边动画）。

标题、工作区和会话 ID 的本地匹配没有内容事件可定位，因此点击后只打开会话，不跳转。多个匹配时第一次定位到搜索选中的最佳匹配消息中的第一个命中。侧边栏最多显示 20 条合并结果，没有分页。跳转意图只在对应搜索结果仍显示期间有效；清空搜索后即失效。如果历史加载或定位失败，会话仍会打开，失败原因写入浏览器控制台。跳转只滚动并高亮消息，不移动键盘焦点，也不触发读屏播报。

同一个会话已打开时再次点击结果，会重新定位到本次选择的命中，而不是停在会话原来的阅读位置。两处命中如果已在同一屏的同一行，页面可能不需要产生纵向滚动，但当前命中的着色会切换。

## 结果展示与重复点击

- 内容结果以会话为单位返回；侧栏还会把本地标题、工作区和会话 ID 的匹配与内容结果按会话合并，因此一个会话只显示一次。
- 每条搜索结果会在标题上方显示所属工作区和该会话的**最后对话时间**。时间取自当前会话列表的最近活动时间，显示为相对时间（例如 `最后对话 5 分钟前`），悬停可看完整日期时间；会话活动变化或搜索结果保持打开期间会自动更新。
- 每条内容结果的摘要前会标明该会话内的命中次数，例如 `3 次匹配 · …`。次数是该会话中所有实际用户提问和助手结论里命中次数的总和，同一条消息里出现多次也会逐次计数。次数文字会使用配置的匹配底色突出显示。
- 第一次点击从搜索选中的最佳匹配消息的第一个命中开始。再次点击同一个搜索结果会在该会话内跳到下一个命中；同一条消息里有多个命中时也会逐个跳转。到达最后一个命中后，下一次点击会循环回前面的命中。
- 每个搜索结果会话各自保存下一次点击的位置；发起新的搜索会重置这些位置。
- 首次点击会等待目标消息及其中具体匹配文字渲染完成，并在必要时重新读取滚动后重新渲染的消息行，再把该文字滚动到可见阅读区中央；窗口不是全屏、布局重排或会话恢复滚动位置时也会重新校正，避免需要点击第二次才显示高亮或停在原来的消息位置。

## 点击后的搜索状态与增量索引

- 点击搜索结果只打开会话并跳转，不关闭搜索框，也不清空或收起结果；可以继续点击其他结果或再次点击同一个结果。
- 点击行内的归档恢复按钮等原有按钮仍按原逻辑工作；已归档会话仍显示原来的不可打开提示。
- 原有清除按钮 **X** 仍会清空并收起搜索；`Esc` 保留界面原有的清空行为。
- 所有关键词共享按会话组织的正文索引。启动后尝试后台预热，宿主仅在请求中提供服务时由首次搜索建立索引。最多同时读取 3 个会话，设置页可查看检查进度。
- 每次搜索先检查会话列表和快照。事件数增加时按追加处理，事件数减少或数量不变但版本变化时重建该会话。旧内容改写同时事件数增长、或宿主未更新版本时可能需要手动清空索引。
- 新关键词在内存中匹配正文。最近 20 个关键词的结果仅缓存在内存，更新会话后对应结果自动失效。
- 索引默认位于 profile 目录的 `.full-conversation-search/search-cache.json`，包含明文提问和回答。请使用私密目录，注意备份和同步范围。
- 增量索引保存在磁盘上：刷新页面、重新加载插件或重启 DSH 后仍会加载并继续增量搜索；可在插件页的“历史搜索存储”中选择保存位置或清空缓存。
- “点击结果不关闭搜索”通过拦截当前搜索结果的点击、读取该行的会话标识并自行打开会话实现，依赖当前 DSH 版本的侧栏渲染结构；升级 DSH 后需要复查。

## 匹配文字底色

在 Plugins 中打开本插件后，颜色选择会直接显示在插件描述下方；Settings 中也有独立的“提问与结论搜索”页。默认绿色（`#22c55e`），可使用预设色或自定义颜色；文字颜色会根据亮度自动选为深色或浅色，保证对比度。

颜色保存在插件配置的 `highlightColor` 字段中，修改后即时生效。它用于打开搜索结果后对匹配文字的背景高亮，也会用于会话结果摘要前的“N 次匹配”计数文字，避免计数在摘要里太浅而看不清；再次搜索、打开其他会话或停用插件时会清除旧的文字高亮。该效果使用浏览器的 CSS Custom Highlight API；运行环境不支持时仍保留整条消息的描边提示。

## 历史搜索缓存存储

Plugins 页中本插件的设置区域（以及 Settings 中的独立页）在“匹配文字底色”下方额外显示“历史搜索存储”：

- **存储位置**：显示当前历史搜索数据（增量索引缓存）所在目录；默认位于 profile 目录下的 `.full-conversation-search`。配置项为 `searchCacheDir`，留空表示使用默认位置。
- **历史搜索数据总大小**：显示目标位置缓存文件的总字节大小（格式化为 B/KB/MB 等），同时显示已索引会话数量。
- **选择位置**：点击后用 Windows 原生目录选择器（Web 版使用 Host 目录选择）选择新目录；选择后会把当前内存中以及旧目录里已保存的历史搜索数据全部**移动**到新目录（若新目录已有缓存则合并），并更新配置。下次搜索会从新位置加载。
- **清空历史搜索缓存**：点击后先显示确认区，确认后删除目标位置保存的搜索缓存文件并清空内存索引；此操作不可恢复。

缓存以原子写入方式保存（先写临时文件再改名），搜索完成后稍作延迟持久化；在插件页打开或执行选择/清空前会先落盘当前缓存。

旧版关键词缓存无法复用，升级后会重建一次。清空缓存会删除本地索引，下次搜索时重新建立。

## 使用与性能

安装并启用后直接使用侧边栏原有的会话搜索框，不需要新的入口。子代理会话和旁支会话不会进入结果，因为它们本来就不出现在侧边栏中；已归档会话仍按侧边栏当前的归档过滤规则显示。

建立索引时通过 DSH 会话读取层读取本地日志，不修改原会话。读取失败的会话会跳过，下次查询重试。缺少增量读取服务时仍回退到逐会话读取。

## 停用与兼容性

停用插件后会恢复 DSH 原有的 Host 搜索实现，并移除客户端的结果跳转、搜索保持、文字高亮、结果元信息行和颜色设置页，同时释放 Host 增量索引。本插件针对当前运行的 DSH `0.3.0-rc.4` 替换 `sessionController.search`，以及客户端的 `sessions.search` / `uiWorkspace.openSession` 行为，并拦截搜索结果点击；跳转依赖当前 Chat 视图的节点标记、`[data-conversation-scroll]` / `[data-composer-seat]` 标记（用于识别会话滚动区并避开底部输入框），以及 Chat 作为首个固定视图标签的布局。搜索结果顶部的工作区和最后对话时间依赖侧栏 `[data-sidebar-list-area]` 中的 `[role="treeitem"]` 行、其标题/元信息结构和会话列表的 `updatedAt`。升级 DSH 后，如果这些接口、标记或侧栏搜索结果行的渲染结构发生变化，需要同步更新插件。

## English summary

This plugin keeps the existing sidebar session search UI and its local title/workspace/session-id matching, but replaces the content-retrieval layer. It searches actual user questions (user messages with a user rpcId source) and assistant conclusions (assistant messages without tool-call blocks) across every visible workspace using case-insensitive literal matching, including substrings inside larger tokens and adjacent to CJK text. Tool-call arguments, command data, tool output, reasoning, injected context, and intermediate tool-using replies are excluded. Clicking a content result opens the session, switches back to Chat if needed, loads history through the matched message, reveals folded rows, centers the exact matching occurrence in the transcript's visible reading band above the docked composer, rechecks that position briefly after layout or restore changes, marks the current matching text with a configurable background color (green by default), and briefly outlines the row. A user scroll or key press stops the recheck. Search results stay open after a click; the X clear button still clears and closes them.

The Host stores a shared plain-text index of questions and answers in the profile directory under `.full-conversation-search/search-cache.json`. Use a private directory. Startup warmup or the first search rebuilds legacy caches. Searches check for changes and reuse unchanged text across keywords. The last 20 queries are memoized in memory. Growth is treated as an append. Clear the index if a rewrite coincides with growth or is not reflected in the session revision.

Search results remain session-level and one row per session. Every result row shows its workspace and the session's last activity time above the title; the time uses the current session-list activity time, is shown as a relative time such as `Last active 5m ago`, and has the full date and time in its tooltip. It refreshes when session activity changes and while an open search remains displayed. Each content row gets a localized count prefix such as `3 matches · …`; the count is the total number of occurrences across that session's matching user questions and assistant conclusions. The first click starts at the best matching message. Clicking the same result again advances through the remaining occurrences in the session (including multiple occurrences inside one message), wraps around at the end, and starts each click from the exact occurrence rather than centering only the whole message. Clicking waits for the target text to render, centers it in the visible transcript band above the docked composer, and rechecks that position for a short time after layout changes, restores, or fold transitions, so a long user message, a non-fullscreen window, or a result whose content arrives a moment later is highlighted on the first click. Two occurrences already on the same visible line may require no vertical scroll while their highlight still switches. Results are capped at 20 sessions with no paging.

The matched-text background color defaults to green (`#22c55e`) and can be set directly on the plugin's page in Plugins or in Settings using presets or a custom color; the text color is chosen automatically for contrast. The color is stored in the plugin config field `highlightColor` and applies to the highlighted occurrence after opening a result. It is also used to emphasize the `N matches` count in each sidebar result row so the count is readable against the secondary text color. The highlight uses the browser CSS Custom Highlight API, with the row outline as a fallback. Failed jumps still open the session and log to the browser console.

The plugin page also shows search history storage settings: the current directory, total size of the cached search data, and indexed session count. Choosing a new directory moves all persisted search data there (merging with any cache already present), and clearing the cache asks for confirmation before deleting the cache file at the current location and clearing the in-memory index.

The repository root includes install scripts for Windows (`install.cmd` / `install.ps1`) and macOS (`install.command` / `install.sh`). They use the running DSH Desktop installation's bundled `dsh plugin` command to link this checkout into the `desktop` profile, verify that the bundle is selected, and close and reopen DSH around the change. DSH must be fully closed while the profile is updated, so do not run the installer from inside DSH's own terminal. Use `-Check` / `--check` to inspect the detected paths without changing anything, or `-NoRestart` / `--no-restart` to install without reopening DSH.
