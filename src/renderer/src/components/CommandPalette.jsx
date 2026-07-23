import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '@/store'

/**
 * The command palette (M8): Ctrl+Shift+P, type to filter, Enter to run.
 * Commands read the store at run time, so the list stays declarative.
 */

function buildCommands(state) {
  return [
    { id: 'open', label: 'Open Folder…', keys: 'Ctrl+O', run: () => void state.openFolder() },
    {
      id: 'save',
      label: 'Save File',
      keys: 'Ctrl+S',
      enabled: Boolean(state.activePath),
      run: () => void state.saveFile(state.activePath)
    },
    { id: 'terminal', label: 'Toggle Terminal', keys: 'Ctrl+`', run: () => state.toggleTerminal() },
    { id: 'chat', label: 'Toggle Assistant', keys: 'Ctrl+L', run: () => state.toggleChat() },
    {
      id: 'edit',
      label: 'Inline AI Edit (selection)',
      keys: 'Ctrl+K',
      enabled: Boolean(state.activePath),
      run: () => state.startInlineEdit()
    },
    {
      id: 'index',
      label: 'Build / Refresh Codebase Index',
      enabled: Boolean(state.root) && state.aiKeySet !== false,
      run: () => void state.buildIndex()
    },
    {
      id: 'completions',
      label: `${state.aiCompletions ? 'Disable' : 'Enable'} AI Completions`,
      run: () => state.toggleCompletions()
    },
    {
      id: 'theme',
      label: `Switch to ${state.theme === 'dark' ? 'Light' : 'Dark'} Theme`,
      run: () => state.toggleTheme()
    },
    { id: 'clear-chat', label: 'Clear Assistant Conversation', run: () => state.clearChat() },
    { id: 'explorer', label: 'Show Explorer', run: () => state.setView('files') },
    { id: 'git', label: 'Show Source Control', run: () => state.setView('git') }
  ].filter((command) => command.enabled !== false)
}

/** Simple subsequence match: every query char appears in order. */
function fuzzy(query, label) {
  const q = query.toLowerCase()
  const l = label.toLowerCase()
  let qi = 0
  for (let li = 0; li < l.length && qi < q.length; li++) {
    if (l[li] === q[qi]) qi++
  }
  return qi === q.length
}

export function CommandPalette() {
  const open = useStore((state) => state.paletteOpen)
  const togglePalette = useStore((state) => state.togglePalette)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setSelected(0)
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [open])

  const commands = useMemo(() => {
    if (!open) return []
    const all = buildCommands(useStore.getState())
    return query ? all.filter((command) => fuzzy(query, command.label)) : all
  }, [open, query])

  if (!open) return null

  const run = (command) => {
    togglePalette()
    command.run()
  }

  return (
    <div className="modal-backdrop palette-backdrop" onMouseDown={togglePalette}>
      <div className="palette" onMouseDown={(event) => event.stopPropagation()}>
        <input
          ref={inputRef}
          placeholder="Type a command…"
          value={query}
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value)
            setSelected(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') togglePalette()
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setSelected((value) => Math.min(value + 1, commands.length - 1))
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault()
              setSelected((value) => Math.max(value - 1, 0))
            }
            if (event.key === 'Enter' && commands[selected]) run(commands[selected])
          }}
        />
        <div className="palette-list">
          {commands.map((command, index) => (
            <button
              key={command.id}
              className={`palette-item ${index === selected ? 'selected' : ''}`}
              onMouseEnter={() => setSelected(index)}
              onClick={() => run(command)}
            >
              <span>{command.label}</span>
              {command.keys && <kbd>{command.keys}</kbd>}
            </button>
          ))}
          {commands.length === 0 && <div className="palette-empty">No matching commands</div>}
        </div>
      </div>
    </div>
  )
}
