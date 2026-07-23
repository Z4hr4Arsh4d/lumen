import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { useStore, scheduleGitRefresh } from '@/store'
import { Icon } from './Icon'

const XTERM_DARK = {
  background: '#1a1c21',
  foreground: '#d6d9df',
  cursor: '#e3a94c',
  cursorAccent: '#1a1c21',
  selectionBackground: '#2e3441',
  black: '#15161a',
  red: '#e06c75',
  green: '#6fbf7a',
  yellow: '#e3a94c',
  blue: '#61afef',
  magenta: '#c678dd',
  cyan: '#56b6c2',
  white: '#d6d9df',
  brightBlack: '#5c616b',
  brightRed: '#ef8088',
  brightGreen: '#84d18f',
  brightYellow: '#edb75f',
  brightBlue: '#79bdf5',
  brightMagenta: '#d38ce6',
  brightCyan: '#6cc7d3',
  brightWhite: '#f0f2f5',
}

const XTERM_LIGHT = {
  background: '#f1efe8',
  foreground: '#2b2c30',
  cursor: '#b07f2e',
  cursorAccent: '#f1efe8',
  selectionBackground: '#e0dac7',
  black: '#2b2c30',
  red: '#c2453c',
  green: '#3f8a48',
  yellow: '#b07f2e',
  blue: '#3465a4',
  magenta: '#8f4e8b',
  cyan: '#2a7f88',
  white: '#f5f4f0',
  brightBlack: '#7a766c',
  brightRed: '#d05c52',
  brightGreen: '#4f9e58',
  brightYellow: '#c18f3c',
  brightBlue: '#4478c0',
  brightMagenta: '#a15e9d',
  brightCyan: '#37929c',
  brightWhite: '#ffffff',
}

export function TerminalPanel() {
  const root = useStore((state) => state.root)
  const [sessions, setSessions] = useState([])
  const [activeId, setActiveId] = useState(null)
  const creating = useRef(false)

  const createSession = async () => {
    if (!root || creating.current) return
    creating.current = true
    try {
      const id = await window.lumen.pty.create({ cwd: root, cols: 80, rows: 24 })
      setSessions((previous) => [...previous, id])
      setActiveId(id)
    } finally {
      creating.current = false
    }
  }

  // One shell appears the first time the panel opens.
  useEffect(() => {
    if (root && sessions.length === 0) void createSession()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root])

  // Drop tabs whose shell exited (e.g. the user typed `exit`).
  useEffect(() => {
    return window.lumen.pty.onExit((id) => {
      setSessions((previous) => {
        const next = previous.filter((sessionId) => sessionId !== id)
        setActiveId((current) => (current === id ? (next[next.length - 1] ?? null) : current))
        return next
      })
    })
  }, [])

  const closeSession = (id) => {
    window.lumen.pty.kill(id)
    setSessions((previous) => {
      const next = previous.filter((sessionId) => sessionId !== id)
      setActiveId((current) => (current === id ? (next[next.length - 1] ?? null) : current))
      return next
    })
  }

  return (
    <div className="terminal-panel" style={{ height: '100%' }}>
      <div className="terminal-header">
        <span className="title">Terminal</span>
        {sessions.map((id, index) => (
          <button
            key={id}
            className={`terminal-tab ${id === activeId ? 'active' : ''}`}
            onClick={() => setActiveId(id)}
          >
            {index + 1}
            <span
              role="button"
              aria-label={`Close terminal ${index + 1}`}
              onClick={(event) => {
                event.stopPropagation()
                closeSession(id)
              }}
            >
              <Icon name="close" size={11} />
            </span>
          </button>
        ))}
        <div className="spacer" />
        <button className="icon-btn" title="New terminal" onClick={() => void createSession()}>
          <Icon name="plus" size={14} />
        </button>
        <button
          className="icon-btn"
          title="Hide panel"
          onClick={() => useStore.getState().toggleTerminal()}
        >
          <Icon name="close" size={13} />
        </button>
      </div>

      <div className="terminal-body">
        {sessions.map((id) => (
          <TerminalView key={id} id={id} visible={id === activeId} />
        ))}
      </div>
    </div>
  )
}

function TerminalView({ id, visible }) {
  const hostRef = useRef(null)
  const theme = useStore((state) => state.theme)
  const terminalRef = useRef(null)

  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.options.theme = theme === 'light' ? XTERM_LIGHT : XTERM_DARK
    }
  }, [theme])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const terminal = new Terminal({
      theme: useStore.getState().theme === 'light' ? XTERM_LIGHT : XTERM_DARK,
      fontFamily:
        "ui-monospace, 'JetBrains Mono', 'Cascadia Code', 'SF Mono', Menlo, Consolas, monospace",
      fontSize: 13,
      lineHeight: 1.25,
      cursorBlink: true,
      scrollback: 5000,
    })
    terminalRef.current = terminal
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(host)

    // Measuring can race with mounting/unmounting (React dev mode remounts
    // components), and xterm throws if its renderer isn't ready yet — so
    // every fit is deferred a frame, size-checked, and wrapped.
    let disposed = false
    const safeFit = () => {
      requestAnimationFrame(() => {
        if (disposed || host.clientWidth === 0 || host.clientHeight === 0) return
        try {
          fit.fit()
          if (terminal.cols > 0 && terminal.rows > 0) {
            window.lumen.pty.resize(id, terminal.cols, terminal.rows)
          }
        } catch {
          // Renderer not ready or terminal mid-dispose — the next resize
          // observation will fit it.
        }
      })
    }
    safeFit()

    // Keystrokes go to the shell; shell output comes back.
    const input = terminal.onData((data) => window.lumen.pty.write(id, data))
    const output = window.lumen.pty.onData((sessionId, data) => {
      if (sessionId === id && !disposed) {
        terminal.write(data)
        // Terminal commands often change files and git state.
        scheduleGitRefresh()
      }
    })

    // Refit whenever the panel is resized or shown.
    const observer = new ResizeObserver(safeFit)
    observer.observe(host)

    return () => {
      disposed = true
      observer.disconnect()
      input.dispose()
      output()
      terminalRef.current = null
      terminal.dispose()
    }
  }, [id])

  return <div ref={hostRef} className={`terminal-view ${visible ? '' : 'hidden'}`} />
}
