import { useMemo, useState } from 'react'

import { useStore } from '@/store'
import { basename, relative } from '@/lib/paths'
import { Icon } from './Icon'

/**
 * The explorer. Folders load their children the first time they're opened
 * (lazy), so opening a huge repository stays instant. File names pick up a
 * tint from git status — the same colors the source-control panel uses.
 */

export function FileTree() {
  const root = useStore((state) => state.root)
  const openFolder = useStore((state) => state.openFolder)
  const entries = useStore((state) => (root ? state.loadedDirs[root] : undefined))

  const gitTint = useGitTint()

  if (!root) {
    return (
      <div className="sidebar-empty">
        <p>No folder is open yet.</p>
        <button className="btn" onClick={() => void openFolder()}>
          Open folder
        </button>
      </div>
    )
  }

  return (
    <div role="tree" aria-label="Files">
      <div className="git-section-title">{basename(root)}</div>
      {entries?.map((entry) => (
        <TreeNode key={entry.path} entry={entry} depth={0} gitTint={gitTint} />
      ))}
    </div>
  )
}

/** Map of workspace-relative path -> git state, for tinting names. */
function useGitTint() {
  const gitStatus = useStore((state) => state.gitStatus)

  return useMemo(() => {
    const tint = new Map()
    if (!gitStatus?.isRepo) return tint
    for (const file of gitStatus.staged) tint.set(file.path, file.state)
    for (const file of gitStatus.changes) tint.set(file.path, file.state) // working tree wins
    return tint
  }, [gitStatus])
}

function TreeNode({ entry, depth, gitTint }) {
  const [open, setOpen] = useState(false)
  const root = useStore((state) => state.root)
  const children = useStore((state) => state.loadedDirs[entry.path])
  const loadDir = useStore((state) => state.loadDir)
  const openFile = useStore((state) => state.openFile)
  const activePath = useStore((state) => state.activePath)

  const indent = { paddingLeft: 10 + depth * 14 }

  if (entry.isDirectory) {
    const toggle = () => {
      const next = !open
      setOpen(next)
      if (next && !children) void loadDir(entry.path)
    }

    return (
      <div role="treeitem" aria-expanded={open}>
        <button className="tree-row is-dir" style={indent} onClick={toggle}>
          <span className={`chevron ${open ? 'open' : ''}`}>
            <Icon name="chevron" size={13} />
          </span>
          <span className="icon">
            <Icon name="folder" size={15} />
          </span>
          <span className="name">{entry.name}</span>
        </button>
        {open &&
          children?.map((child) => (
            <TreeNode key={child.path} entry={child} depth={depth + 1} gitTint={gitTint} />
          ))}
      </div>
    )
  }

  const state = root ? gitTint.get(relative(root, entry.path)) : undefined
  const tintClass = state ? `git-${state}` : ''

  return (
    <button
      role="treeitem"
      className={`tree-row ${activePath === entry.path ? 'selected' : ''}`}
      style={{ ...indent, paddingLeft: indent.paddingLeft + 18 }}
      onClick={() => void openFile(entry.path)}
    >
      <span className="icon">
        <Icon name="file" size={15} />
      </span>
      <span className={`name ${tintClass}`}>{entry.name}</span>
    </button>
  )
}
