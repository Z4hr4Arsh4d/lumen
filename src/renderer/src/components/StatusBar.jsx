import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { basename } from '@/lib/paths'
import { Icon } from './Icon'

export function StatusBar() {
  const gitStatus = useStore((state) => state.gitStatus)
  const activePath = useStore((state) => state.activePath)
  const cursor = useStore((state) => state.cursor)
  const dirty = useStore((state) => state.dirty)

  return (
    <footer className="status-bar">
      {gitStatus?.isRepo && <BranchItem branch={gitStatus.branch} />}
      {gitStatus?.isRepo && (gitStatus.ahead > 0 || gitStatus.behind > 0) && (
        <span className="status-item" title="Commits ahead / behind the remote">
          {gitStatus.ahead > 0 && `↑${gitStatus.ahead}`}
          {gitStatus.behind > 0 && ` ↓${gitStatus.behind}`}
        </span>
      )}

      <div className="status-spacer" />

      <CompletionsItem />

      {activePath && (
        <>
          {dirty[activePath] && (
            <span className="status-item accent" title="Unsaved changes — Ctrl+S to save">
              unsaved
            </span>
          )}
          {cursor && (
            <span className="status-item">
              Ln {cursor.line}, Col {cursor.column}
            </span>
          )}
          <span className="status-item" title={activePath}>
            {basename(activePath)}
          </span>
        </>
      )}
    </footer>
  )
}

function CompletionsItem() {
  const on = useStore((state) => state.aiCompletions)
  const toggleCompletions = useStore((state) => state.toggleCompletions)
  return (
    <button
      className={`status-item ${on ? 'accent' : ''}`}
      title={`AI completions ${on ? 'on' : 'off'} — click to toggle`}
      onClick={toggleCompletions}
    >
      ✦ {on ? 'ai on' : 'ai off'}
    </button>
  )
}

function BranchItem({ branch }) {
  const [open, setOpen] = useState(false)
  const [branches, setBranches] = useState([])
  const pickerRef = useRef(null)
  const refreshGit = useStore((state) => state.refreshGit)
  const showError = useStore((state) => state.showError)

  const openPicker = async () => {
    try {
      const result = await window.lumen.git.branches()
      setBranches(result.all)
      setOpen(true)
    } catch (error) {
      showError(String(error))
    }
  }

  const checkout = async (name) => {
    setOpen(false)
    if (name === branch) return
    try {
      await window.lumen.git.checkout(name)
    } catch (error) {
      showError(String(error))
    }
    void refreshGit()
  }

  useEffect(() => {
    if (!open) return
    const close = (event) => {
      if (!pickerRef.current?.contains(event.target)) setOpen(false)
    }
    const escape = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <>
      <button className="status-item" title="Switch branch" onClick={() => void openPicker()}>
        <Icon name="branch" size={13} />
        {branch}
      </button>

      {open && (
        <div className="branch-picker" ref={pickerRef}>
          <div className="picker-title">Switch branch</div>
          {branches.map((name) => (
            <button key={name} className="branch-option" onClick={() => void checkout(name)}>
              <span className="check">
                {name === branch ? <Icon name="check" size={12} /> : null}
              </span>
              {name}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
