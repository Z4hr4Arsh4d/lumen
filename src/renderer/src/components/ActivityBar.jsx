import { useStore } from '@/store'
import { Icon } from './Icon'

export function ActivityBar() {
  const view = useStore((state) => state.view)
  const setView = useStore((state) => state.setView)
  const toggleTerminal = useStore((state) => state.toggleTerminal)
  const terminalOpen = useStore((state) => state.terminalOpen)
  const toggleChat = useStore((state) => state.toggleChat)
  const chatOpen = useStore((state) => state.chatOpen)
  const gitStatus = useStore((state) => state.gitStatus)

  const changeCount = gitStatus ? gitStatus.staged.length + gitStatus.changes.length : 0

  return (
    <nav className="activity-bar" aria-label="Primary">
      <button
        className={`activity-btn ${view === 'files' ? 'active' : ''}`}
        title="Explorer"
        aria-label="Explorer"
        onClick={() => setView('files')}
      >
        <Icon name="files" size={19} />
      </button>

      <button
        className={`activity-btn ${view === 'git' ? 'active' : ''}`}
        title="Source control"
        aria-label="Source control"
        onClick={() => setView('git')}
      >
        <Icon name="git" size={19} />
        {changeCount > 0 && <span className="badge">{changeCount > 99 ? '99+' : changeCount}</span>}
      </button>

      <button
        className={`activity-btn ${chatOpen ? 'active' : ''}`}
        title="Assistant (Ctrl+L)"
        aria-label="Toggle assistant"
        onClick={toggleChat}
      >
        <Icon name="sparkle" size={19} />
      </button>

      <div className="activity-spacer" />

      <button
        className={`activity-btn ${terminalOpen ? 'active' : ''}`}
        title="Terminal (Ctrl+`)"
        aria-label="Toggle terminal"
        onClick={toggleTerminal}
      >
        <Icon name="terminal" size={19} />
      </button>
    </nav>
  )
}
