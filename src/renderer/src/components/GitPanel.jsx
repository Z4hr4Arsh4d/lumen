import { useState } from 'react'

import { useStore } from '@/store'
import { basename, dirname } from '@/lib/paths'
import { Icon } from './Icon'

const STATE_LETTER = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  untracked: 'U',
  conflicted: '!',
}

export function GitPanel() {
  const root = useStore((state) => state.root)
  const status = useStore((state) => state.gitStatus)
  const refreshGit = useStore((state) => state.refreshGit)
  const openDiff = useStore((state) => state.openDiff)
  const showError = useStore((state) => state.showError)
  const [message, setMessage] = useState('')
  const [committing, setCommitting] = useState(false)

  if (!root) {
    return (
      <div className="sidebar-empty">
        <p>Open a folder to see its source control.</p>
      </div>
    )
  }

  if (!status) {
    return <div className="sidebar-empty">Reading repository…</div>
  }

  if (!status.isRepo) {
    return (
      <div className="sidebar-empty">
        <p>This folder isn't a git repository.</p>
        <p style={{ marginTop: 8 }}>
          Run <code>git init</code> in the terminal to start one.
        </p>
      </div>
    )
  }

  const run = async (action) => {
    try {
      await action()
    } catch (error) {
      showError(String(error))
    } finally {
      void refreshGit()
    }
  }

  const commit = () =>
    run(async () => {
      setCommitting(true)
      try {
        await window.lumen.git.commit(message)
        setMessage('')
      } finally {
        setCommitting(false)
      }
    })

  const clean = status.staged.length === 0 && status.changes.length === 0

  return (
    <div className="git-panel">
      <div className="commit-box">
        <textarea
          placeholder={`Commit message (on ${status.branch})`}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') void commit()
          }}
        />

        <button
          className="btn primary"
          disabled={committing || !message.trim() || status.staged.length === 0}
          title={status.staged.length === 0 ? 'Stage changes first' : 'Commit staged changes'}
          onClick={() => void commit()}
        >
          {committing ? 'Committing…' : `Commit to ${status.branch}`}
        </button>
      </div>

      {clean && <div className="git-clean">Working tree clean — nothing to commit.</div>}

      {status.staged.length > 0 && (
        <section>
          <div className="git-section-title">
            <span>Staged · {status.staged.length}</span>
          </div>
          {status.staged.map((file) => (
            <FileRow
              key={`staged:${file.path}`}
              file={file}
              onOpen={() => openDiff({ path: file.path, staged: true })}
              action={{
                icon: 'minus',
                title: 'Unstage',
                onClick: () => run(() => window.lumen.git.unstage([file.path])),
              }}
            />
          ))}
        </section>
      )}

      {status.changes.length > 0 && (
        <section>
          <div className="git-section-title">
            <span>Changes · {status.changes.length}</span>
          </div>
          {status.changes.map((file) => (
            <FileRow
              key={`change:${file.path}`}
              file={file}
              onOpen={() => openDiff({ path: file.path, staged: false })}
              action={{
                icon: 'plus',
                title: 'Stage',
                onClick: () => run(() => window.lumen.git.stage([file.path])),
              }}
            />
          ))}
        </section>
      )}
    </div>
  )
}

function FileRow({ file, onOpen, action }) {
  const dir = dirname(file.path)

  return (
    <div className="git-file-row" role="button" tabIndex={0} onClick={onOpen}>
      <span className="name">{basename(file.path)}</span>
      {dir !== file.path && <span className="dir">{dir}</span>}
      <button
        className="row-action"
        title={action.title}
        aria-label={`${action.title} ${file.path}`}
        onClick={(event) => {
          event.stopPropagation()
          action.onClick()
        }}
      >
        <Icon name={action.icon} size={13} />
      </button>
      <span className={`state ${file.state}`} title={file.state}>
        {STATE_LETTER[file.state]}
      </span>
    </div>
  )
}
