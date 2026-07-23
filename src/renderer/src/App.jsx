import { useCallback, useEffect, useRef, useState } from 'react'
import { useStore, scheduleGitRefresh, initAiEvents } from '@/store'
import { dirname } from '@/lib/paths'
import { applyExternalUpdate, isModelDirty } from '@/lib/monaco'
import { ActivityBar } from '@/components/ActivityBar'
import { FileTree } from '@/components/FileTree'
import { GitPanel } from '@/components/GitPanel'
import { TabBar } from '@/components/TabBar'
import { EditorPane } from '@/components/EditorPane'
import { DiffPane } from '@/components/DiffPane'
import { TerminalPanel } from '@/components/TerminalPanel'
import { StatusBar } from '@/components/StatusBar'
import { WelcomeView } from '@/components/WelcomeView'
import { ChatPanel } from '@/components/ChatPanel'
import { RenameDialog } from '@/components/RenameDialog'
import { CommandPalette } from '@/components/CommandPalette'
import { ensureTheme, monaco } from '@/lib/monaco'

export default function App() {
  const root = useStore((state) => state.root)
  const view = useStore((state) => state.view)
  const tabs = useStore((state) => state.tabs)
  const activePath = useStore((state) => state.activePath)
  const diffTarget = useStore((state) => state.diffTarget)
  const terminalOpen = useStore((state) => state.terminalOpen)
  const chatOpen = useStore((state) => state.chatOpen)
  const toasts = useStore((state) => state.toasts)

  useWorkspaceEvents()
  useGlobalShortcuts()
  useEffect(() => initAiEvents(), [])

  // M8: theme switching — CSS variables + Monaco follow the store.
  const theme = useStore((state) => state.theme)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    ensureTheme()
    monaco.editor.setTheme(theme === 'light' ? 'lumen-light' : 'lumen-dark')
  }, [theme])

  const [sidebarWidth, setSidebarWidth] = useState(260)
  const [terminalHeight, setTerminalHeight] = useState(240)
  const [chatWidth, setChatWidth] = useState(380)

  const showEditor = tabs.length > 0 && activePath && !diffTarget
  const showEmpty = !diffTarget && !showEditor

  return (
    <div className="app">
      <div className="app-body">
        <ActivityBar />

        <aside className="sidebar" style={{ width: sidebarWidth }}>
          <div className="sidebar-header">
            <span>{view === 'files' ? 'Explorer' : 'Source control'}</span>
          </div>
          <div className="sidebar-body">{view === 'files' ? <FileTree /> : <GitPanel />}</div>
        </aside>

        <ResizeHandle
          direction="vertical"
          onDelta={(delta) => setSidebarWidth((width) => clamp(width + delta, 170, 520))}
        />

        <div className="main-column">
          <div className="editor-region">
            <TabBar />
            {diffTarget && <DiffPane target={diffTarget} />}
            {showEditor && <EditorPane />}
            {showEmpty && (root ? <div className="welcome" /> : <WelcomeView />)}
          </div>

          {terminalOpen && root && (
            <>
              <ResizeHandle
                direction="horizontal"
                onDelta={(delta) => setTerminalHeight((height) => clamp(height - delta, 100, 600))}
              />

              <div style={{ height: terminalHeight, flexShrink: 0, minHeight: 0 }}>
                <TerminalPanel />
              </div>
            </>
          )}
        </div>

        {chatOpen && (
          <>
            <ResizeHandle
              direction="vertical"
              onDelta={(delta) => setChatWidth((width) => clamp(width - delta, 300, 620))}
            />

            <div style={{ width: chatWidth, flexShrink: 0, minWidth: 0, display: 'flex' }}>
              <ChatPanel />
            </div>
          </>
        )}
      </div>

      <StatusBar />
      <RenameDialog />
      <CommandPalette />

      {toasts.length > 0 && (
        <div className="toasts" role="alert">
          {toasts.map((toast) => (
            <div key={toast.id} className="toast">
              {toast.message}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/**
 * React to the workspace watcher: refresh loaded folders in the tree, reload
 * clean open files whose contents changed on disk, and nudge git status.
 * Files with unsaved edits are left alone — the editor's version wins until
 * the user saves.
 */
function useWorkspaceEvents() {
  useEffect(() => {
    return window.lumen.workspace.onFsEvent((event) => {
      const state = useStore.getState()

      if (event.kind === 'created' || event.kind === 'deleted') {
        const parent = dirname(event.path)
        if (state.loadedDirs[parent]) void state.loadDir(parent)
      }

      if (
        event.kind === 'changed' &&
        !event.isDirectory &&
        state.tabs.some((tab) => tab.path === event.path) &&
        !isModelDirty(event.path)
      ) {
        void window.lumen.fs
          .readFile(event.path)
          .then((content) => applyExternalUpdate(event.path, content))
          .catch(() => undefined)
      }

      scheduleGitRefresh()
    })
  }, [])
}

function useGlobalShortcuts() {
  useEffect(() => {
    const onKeyDown = (event) => {
      const mod = event.ctrlKey || event.metaKey
      if (!mod) return

      if (event.key.toLowerCase() === 'o') {
        event.preventDefault()
        event.stopPropagation()
        void useStore.getState().openFolder()
      }

      if (event.key === '`') {
        event.preventDefault()
        event.stopPropagation()
        useStore.getState().toggleTerminal()
      }

      if (event.key.toLowerCase() === 'l') {
        event.preventDefault()
        event.stopPropagation()
        useStore.getState().toggleChat()
      }

      if (event.shiftKey && event.key.toLowerCase() === 'p') {
        event.preventDefault()
        event.stopPropagation()
        useStore.getState().togglePalette()
      }
    }

    // capture: true — run before Monaco and the terminal grab the keystroke.
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])
}

function ResizeHandle({ direction, onDelta }) {
  const [dragging, setDragging] = useState(false)
  const last = useRef(0)

  const onMouseDown = useCallback(
    (event) => {
      event.preventDefault()
      setDragging(true)
      last.current = direction === 'vertical' ? event.clientX : event.clientY

      const onMove = (move) => {
        const position = direction === 'vertical' ? move.clientX : move.clientY
        onDelta(position - last.current)
        last.current = position
      }
      const onUp = () => {
        setDragging(false)
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [direction, onDelta],
  )

  return (
    <div
      className={`resize-handle ${direction} ${dragging ? 'dragging' : ''}`}
      onMouseDown={onMouseDown}
      role="separator"
      aria-orientation={direction}
    />
  )
}
