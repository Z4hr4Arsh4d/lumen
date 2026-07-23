import { create } from 'zustand'

import { basename } from '@/lib/paths'
import {
  disposeModel,
  getOrCreateModel,
  isModelDirty,
  markSaved,
  getActiveFileContext,
  getSelectionForEdit,
  monaco,
} from '@/lib/monaco'

let toastId = 0

export const useStore = create((set, get) => ({
  root: null,
  view: 'files',
  loadedDirs: {},
  tabs: [],
  activePath: null,
  dirty: {},
  diffTarget: null,
  gitStatus: null,
  terminalOpen: false,
  cursor: null,
  toasts: [],

  // --- AI chat (M4) & codebase index (M5) ---
  chatOpen: false,
  aiKeySet: null, // null = unknown yet
  chatMessages: [], // { role: 'user'|'assistant', text, contextFiles?, error? }
  chatStreamingId: null,
  chatAwaiting: false,
  ragStatus: null, // { state, fileCount, chunkCount, error }
  ragProgress: null, // { done, total } while building

  // --- M6 rename, M7 inline edit + completions, M8 palette/theme ---
  rename: null, // { path, name, references, scopeType }
  inlineEdit: null, // { path, range, code, phase: 'input'|'loading'|'review', instruction, result }
  aiCompletions: localStorage.getItem('lumen.completions') === 'on',
  paletteOpen: false,
  theme: localStorage.getItem('lumen.theme') === 'light' ? 'light' : 'dark',

  async openFolder() {
    const root = await window.lumen.workspace.openFolder()
    if (!root) return

    // A new workspace: drop everything belonging to the old one.
    for (const tab of get().tabs) disposeModel(tab.path)
    set({
      root,
      loadedDirs: {},
      tabs: [],
      activePath: null,
      dirty: {},
      diffTarget: null,
      gitStatus: null,
      view: 'files',
      chatMessages: [],
      chatStreamingId: null,
      chatAwaiting: false,
      ragStatus: null,
      ragProgress: null,
    })
    void get().refreshRagStatus()
    await Promise.all([get().loadDir(root), get().refreshGit()])
  },

  async loadDir(path) {
    try {
      const entries = await window.lumen.fs.readDir(path)
      set((state) => ({ loadedDirs: { ...state.loadedDirs, [path]: entries } }))
    } catch (error) {
      get().showError(String(error))
    }
  },

  async openFile(path) {
    const { tabs } = get()
    try {
      await getOrCreateModel(path)
    } catch (error) {
      get().showError(`Couldn't open ${basename(path)}: ${String(error)}`)
      return
    }

    if (!tabs.some((tab) => tab.path === path)) {
      set({ tabs: [...tabs, { path, name: basename(path) }] })
    }
    set({ activePath: path, diffTarget: null })
  },

  closeTab(path) {
    const { tabs, activePath, dirty } = get()
    const index = tabs.findIndex((tab) => tab.path === path)
    if (index === -1) return

    const nextTabs = tabs.filter((tab) => tab.path !== path)
    let nextActive = activePath

    if (activePath === path) {
      const neighbor = nextTabs[index] ?? nextTabs[index - 1]
      nextActive = neighbor ? neighbor.path : null
    }

    const nextDirty = { ...dirty }
    delete nextDirty[path]

    disposeModel(path)
    set({ tabs: nextTabs, activePath: nextActive, dirty: nextDirty })
  },

  setActive(path) {
    set({ activePath: path, diffTarget: null })
  },

  updateDirty(path) {
    const value = isModelDirty(path)
    set((state) =>
      state.dirty[path] === value ? state : { dirty: { ...state.dirty, [path]: value } },
    )
  },

  async saveFile(path) {
    const { monaco } = await import('@/lib/monaco')
    const model = monaco.editor.getModel(monaco.Uri.file(path))
    if (!model) return

    try {
      await window.lumen.fs.writeFile(path, model.getValue())
      markSaved(path)
      get().updateDirty(path)
      void get().refreshGit()
    } catch (error) {
      get().showError(`Couldn't save ${basename(path)}: ${String(error)}`)
    }
  },

  openDiff(target) {
    set({ diffTarget: target })
  },

  closeDiff() {
    set({ diffTarget: null })
  },

  setView(view) {
    set({ view })
    if (view === 'git') void get().refreshGit()
  },

  toggleTerminal() {
    set((state) => ({ terminalOpen: !state.terminalOpen }))
  },

  setCursor(cursor) {
    set({ cursor })
  },

  async refreshGit() {
    if (!get().root) return
    try {
      const status = await window.lumen.git.status()
      set({ gitStatus: status })
    } catch {
      // Status is best-effort; a failed refresh shouldn't interrupt editing.
    }
  },

  showError(message) {
    const id = ++toastId
    set((state) => ({ toasts: [...state.toasts, { id, message }] }))
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }))
    }, 6000)
  },

  // ---------------------------------------------------------------------
  // AI chat (M4)
  // ---------------------------------------------------------------------

  toggleChat() {
    set((state) => ({ chatOpen: !state.chatOpen }))
    if (get().aiKeySet === null) void get().refreshAiKeyStatus()
  },

  async refreshAiKeyStatus() {
    try {
      const { hasKey } = await window.lumen.ai.keyStatus()
      set({ aiKeySet: hasKey })
    } catch {
      set({ aiKeySet: false })
    }
  },

  async saveApiKey(key) {
    await window.lumen.ai.setKey(key)
    set({ aiKeySet: true })
  },

  /**
   * Send a chat turn. The assistant's reply streams in through the events
   * wired up in initAiEvents() below.
   */
  async sendChat(text, { includeFile, useCodebase }) {
    const trimmed = text.trim()
    if (!trimmed || get().chatStreamingId !== null || get().chatAwaiting) return

    const history = get()
      .chatMessages.filter((message) => message.text && !message.error)
      .map((message) => ({ role: message.role, text: message.text }))

    const file = includeFile ? getActiveFileContext(get().activePath) : null

    set((state) => ({
      chatAwaiting: true,
      chatMessages: [
        ...state.chatMessages,
        { role: 'user', text: trimmed },
        { role: 'assistant', text: '', contextFiles: [] },
      ],
    }))

    try {
      const id = await window.lumen.ai.chat({
        history,
        message: trimmed,
        file,
        useCodebase: Boolean(useCodebase),
      })
      set({ chatStreamingId: id })
    } catch (error) {
      set({ chatAwaiting: false, chatStreamingId: null })
      patchLastAssistant(set, () => ({ error: String(error?.message ?? error) }))
    }
  },

  cancelChat() {
    const id = get().chatStreamingId
    if (id !== null) window.lumen.ai.cancel(id)
  },

  clearChat() {
    if (get().chatStreamingId !== null) get().cancelChat()
    set({ chatMessages: [], chatStreamingId: null, chatAwaiting: false })
  },

  // ---------------------------------------------------------------------
  // Codebase index (M5)
  // ---------------------------------------------------------------------

  async refreshRagStatus() {
    try {
      const status = await window.lumen.rag.status()
      set({ ragStatus: status })
    } catch {
      /* best-effort */
    }
  },

  async buildIndex() {
    set({ ragProgress: { done: 0, total: 0 } })
    try {
      const status = await window.lumen.rag.build()
      set({ ragStatus: status, ragProgress: null })
    } catch (error) {
      set({ ragProgress: null })
      get().showError(String(error?.message ?? error))
      void get().refreshRagStatus()
    }
  },

  // ---------------------------------------------------------------------
  // Rename symbol (M6)
  // ---------------------------------------------------------------------

  async startRename(offset) {
    const path = get().activePath
    if (!path) return
    const model = monaco.editor.getModel(monaco.Uri.file(path))
    if (!model) return

    try {
      const result = await window.lumen.refactor.analyze({
        content: model.getValue(),
        languageId: model.getLanguageId(),
        path,
        offset,
      })
      if (!result.ok) {
        get().showError(result.reason)
        return
      }
      set({ rename: { path, ...result } })
    } catch (error) {
      get().showError(String(error?.message ?? error))
    }
  },

  applyRename(newName) {
    const rename = get().rename
    if (!rename) return
    const model = monaco.editor.getModel(monaco.Uri.file(rename.path))
    if (!model) return

    const edits = rename.references.map((reference) => ({
      range: new monaco.Range(
        reference.startLine,
        reference.startColumn,
        reference.endLine,
        reference.endColumn
      ),
      text: reference.shorthand ? `${rename.name}: ${newName}` : newName,
    }))

    model.pushEditOperations([], edits, () => null)
    get().updateDirty(rename.path)
    set({ rename: null })
  },

  cancelRename() {
    set({ rename: null })
  },

  // ---------------------------------------------------------------------
  // Inline AI edit (M7)
  // ---------------------------------------------------------------------

  startInlineEdit() {
    const path = get().activePath
    if (!path) return
    const target = getSelectionForEdit(path)
    if (!target || !target.text.trim()) {
      get().showError('Select some code (or put the cursor on a line) first.')
      return
    }
    set({ inlineEdit: { path, ...target, phase: 'input', instruction: '', result: null } })
  },

  async submitInlineEdit(instruction) {
    const edit = get().inlineEdit
    if (!edit || !instruction.trim()) return
    const model = monaco.editor.getModel(monaco.Uri.file(edit.path))
    if (!model) return

    set({ inlineEdit: { ...edit, phase: 'loading', instruction } })

    try {
      const { code } = await window.lumen.ai.edit({
        code: edit.text,
        instruction,
        languageId: model.getLanguageId(),
        path: edit.path,
      })
      const current = get().inlineEdit
      if (!current || current.path !== edit.path) return
      set({ inlineEdit: { ...current, phase: 'review', result: code } })
    } catch (error) {
      get().showError(String(error?.message ?? error))
      set({ inlineEdit: { ...edit, phase: 'input', instruction } })
    }
  },

  acceptInlineEdit() {
    const edit = get().inlineEdit
    if (!edit || edit.phase !== 'review') return
    const model = monaco.editor.getModel(monaco.Uri.file(edit.path))
    if (model) {
      model.pushEditOperations(
        [],
        [
          {
            range: new monaco.Range(
              edit.range.startLineNumber,
              edit.range.startColumn,
              edit.range.endLineNumber,
              edit.range.endColumn
            ),
            text: edit.result,
          },
        ],
        () => null
      )
      get().updateDirty(edit.path)
    }
    set({ inlineEdit: null })
  },

  cancelInlineEdit() {
    set({ inlineEdit: null })
  },

  // ---------------------------------------------------------------------
  // Completions, palette, theme (M7/M8)
  // ---------------------------------------------------------------------

  toggleCompletions() {
    const next = !get().aiCompletions
    localStorage.setItem('lumen.completions', next ? 'on' : 'off')
    set({ aiCompletions: next })
  },

  togglePalette() {
    set((state) => ({ paletteOpen: !state.paletteOpen }))
  },

  toggleTheme() {
    const next = get().theme === 'dark' ? 'light' : 'dark'
    localStorage.setItem('lumen.theme', next)
    set({ theme: next })
  },
}))

// ---------------------------------------------------------------------------
// A single debounced git refresh shared by everything that touches the tree.
// ---------------------------------------------------------------------------

let gitTimer = null

export function scheduleGitRefresh() {
  if (gitTimer) clearTimeout(gitTimer)
  gitTimer = setTimeout(() => {
    gitTimer = null
    void useStore.getState().refreshGit()
  }, 400)
}

// ---------------------------------------------------------------------------
// Streamed AI events -> store. Registered once from App so a closed chat
// panel never drops chunks mid-answer.
// ---------------------------------------------------------------------------

function patchLastAssistant(set, patch) {
  set((state) => {
    const messages = [...state.chatMessages]
    for (let index = messages.length - 1; index >= 0; index--) {
      if (messages[index].role === 'assistant') {
        messages[index] = { ...messages[index], ...patch(messages[index]) }
        break
      }
    }
    return { chatMessages: messages }
  })
}

function isCurrentRequest(state, id) {
  return state.chatStreamingId === id || (state.chatAwaiting && state.chatStreamingId === null)
}

export function initAiEvents() {
  const set = useStore.setState
  const get = useStore.getState

  const unsubscribers = [
    window.lumen.ai.onContext((id, files) => {
      if (!isCurrentRequest(get(), id)) return
      patchLastAssistant(set, () => ({ contextFiles: files }))
    }),

    window.lumen.ai.onChunk((id, text) => {
      if (!isCurrentRequest(get(), id)) return
      patchLastAssistant(set, (message) => ({ text: message.text + text }))
    }),

    window.lumen.ai.onDone((id) => {
      if (!isCurrentRequest(get(), id)) return
      set({ chatStreamingId: null, chatAwaiting: false })
    }),

    window.lumen.ai.onError((id, message) => {
      if (!isCurrentRequest(get(), id)) return
      set({ chatStreamingId: null, chatAwaiting: false })
      patchLastAssistant(set, () => ({ error: message }))
    }),

    window.lumen.rag.onProgress((progress) => {
      set({ ragProgress: progress })
    }),
  ]

  return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
}
