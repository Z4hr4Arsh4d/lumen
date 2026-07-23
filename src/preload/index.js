import { contextBridge, ipcRenderer } from 'electron'

/**
 * The only door between the UI and the operating system.
 *
 * Everything exposed here is deliberate and typed (see shared/ipc-contract.js).
 * The renderer never gets `ipcRenderer` itself — only these functions.
 */

function subscribe(channel, listener) {
  const wrapped = (_event, ...args) => listener(...args)
  ipcRenderer.on(channel, wrapped)
  return () => ipcRenderer.removeListener(channel, wrapped)
}

const api = {
  workspace: {
    openFolder: () => ipcRenderer.invoke('workspace:open-folder'),
    onFsEvent: (listener) => subscribe('workspace:fs-event', listener),
  },

  fs: {
    readDir: (path) => ipcRenderer.invoke('fs:read-dir', path),
    readFile: (path) => ipcRenderer.invoke('fs:read-file', path),
    writeFile: (path, content) => ipcRenderer.invoke('fs:write-file', path, content),
  },

  pty: {
    create: (options) => ipcRenderer.invoke('pty:create', options),
    write: (id, data) => ipcRenderer.send('pty:write', id, data),
    resize: (id, cols, rows) => ipcRenderer.send('pty:resize', id, cols, rows),
    kill: (id) => ipcRenderer.send('pty:kill', id),
    onData: (listener) => subscribe('pty:data', listener),
    onExit: (listener) => subscribe('pty:exit', listener),
  },

  git: {
    status: () => ipcRenderer.invoke('git:status'),
    stage: (paths) => ipcRenderer.invoke('git:stage', paths),
    unstage: (paths) => ipcRenderer.invoke('git:unstage', paths),
    commit: (message) => ipcRenderer.invoke('git:commit', message),
    branches: () => ipcRenderer.invoke('git:branches'),
    checkout: (branch) => ipcRenderer.invoke('git:checkout', branch),
    diff: (path, staged) => ipcRenderer.invoke('git:diff', path, staged),
  },

  ai: {
    keyStatus: () => ipcRenderer.invoke('ai:key-status'),
    setKey: (key) => ipcRenderer.invoke('ai:set-key', key),
    clearKey: () => ipcRenderer.invoke('ai:clear-key'),
    chat: (request) => ipcRenderer.invoke('ai:chat', request),
    edit: (request) => ipcRenderer.invoke('ai:edit', request),
    complete: (request) => ipcRenderer.invoke('ai:complete', request),
    cancel: (id) => ipcRenderer.send('ai:cancel', id),
    onContext: (listener) => subscribe('ai:context', listener),
    onChunk: (listener) => subscribe('ai:chunk', listener),
    onDone: (listener) => subscribe('ai:done', listener),
    onError: (listener) => subscribe('ai:error', listener),
  },

  refactor: {
    analyze: (request) => ipcRenderer.invoke('refactor:analyze', request),
  },

  rag: {
    status: () => ipcRenderer.invoke('rag:status'),
    build: () => ipcRenderer.invoke('rag:build'),
    onProgress: (listener) => subscribe('rag:progress', listener),
  },
}

contextBridge.exposeInMainWorld('lumen', api)
