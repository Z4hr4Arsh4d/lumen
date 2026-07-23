/**
 * The renderer <-> main IPC contract, documented in one place.
 *
 * The renderer never touches Node APIs directly. Everything it can do is
 * listed here and exposed through the preload bridge as `window.lumen`.
 * When adding a channel: document it here, handle it in src/main/ipc/,
 * expose it in src/preload/index.js.
 *
 * window.lumen.workspace
 *   openFolder()                -> Promise<string|null>   folder path, or null if cancelled
 *   onFsEvent(listener)         -> unsubscribe fn         listener({ kind, path, isDirectory })
 *                                                         kind: 'created' | 'changed' | 'deleted'
 *
 * window.lumen.fs               (all paths must be inside the open folder)
 *   readDir(path)               -> Promise<[{ name, path, isDirectory }]>
 *   readFile(path)              -> Promise<string>
 *   writeFile(path, content)    -> Promise<void>
 *
 * window.lumen.pty
 *   create({ cwd, cols, rows }) -> Promise<number>        session id
 *   write(id, data)                                       keystrokes to the shell
 *   resize(id, cols, rows)
 *   kill(id)
 *   onData(listener)            -> unsubscribe fn         listener(id, data)
 *   onExit(listener)            -> unsubscribe fn         listener(id)
 *
 * window.lumen.git              (paths are relative to the repo root, forward slashes)
 *   status()                    -> Promise<{ isRepo, branch, ahead, behind, staged, changes }>
 *                                  staged/changes: [{ path, state }]
 *                                  state: 'modified' | 'added' | 'deleted' | 'renamed'
 *                                         | 'untracked' | 'conflicted'
 *   stage(paths) / unstage(paths) / commit(message)
 *   branches()                  -> Promise<{ current, all }>
 *   checkout(branch)
 *   diff(path, staged)          -> Promise<{ original, modified }>
 *
 * window.lumen.ai               (key + Gemini calls live only in main)
 *   keyStatus()                 -> Promise<{ hasKey }>
 *   setKey(key) / clearKey()
 *   chat({ history, message, file, useCodebase })
 *                               -> Promise<number>        request id; the answer
 *                                                         streams via the events below
 *   cancel(id)
 *   onContext(listener)         -> unsubscribe fn         listener(id, [{ path, startLine, endLine }])
 *   onChunk(listener)           -> unsubscribe fn         listener(id, text)
 *   onDone(listener)            -> unsubscribe fn         listener(id)
 *   onError(listener)           -> unsubscribe fn         listener(id, message)
 *
 * window.lumen.ai (continued — M7)
 *   edit({ code, instruction, languageId, path })
 *                               -> Promise<{ code }>      the rewritten snippet
 *   complete({ prefix, suffix, languageId, path })
 *                               -> Promise<{ text }>      ghost-text insertion
 *
 * window.lumen.refactor         (M6 — Tree-sitter)
 *   analyze({ content, languageId, path, offset })
 *                               -> Promise<{ ok, name, scopeType, references } | { ok: false, reason }>
 *                                  references: [{ startLine, startColumn, endLine,
 *                                                 endColumn, shorthand, lineText }]
 *
 * window.lumen.rag              (the codebase index)
 *   status()                    -> Promise<{ state, fileCount, chunkCount, error }>
 *                                  state: 'none' | 'building' | 'ready' | 'error'
 *   build()                     -> Promise<status>        progress via onProgress
 *   onProgress(listener)        -> unsubscribe fn         listener({ done, total })
 */
