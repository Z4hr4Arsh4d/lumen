import { ipcMain } from 'electron'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import simpleGit from 'simple-git'

import { workspace } from '../workspace'

/**
 * Source control for the open workspace. All git operations run in main and
 * use paths relative to the repository root (forward slashes), which is what
 * simple-git returns from `status`.
 */

function repo() {
  if (!workspace.root) throw new Error('No folder is open.')
  return simpleGit(workspace.root)
}

function stateFromCode(code) {
  switch (code) {
    case 'A':
      return 'added'
    case 'D':
      return 'deleted'
    case 'R':
      return 'renamed'
    case 'U':
      return 'conflicted'
    case '?':
      return 'untracked'
    default:
      return 'modified'
  }
}

const EMPTY_STATUS = {
  isRepo: false,
  branch: '',
  ahead: 0,
  behind: 0,
  staged: [],
  changes: [],
}

/** `git show` throws for paths that don't exist on that side of the diff. */
async function showOrEmpty(git, ref) {
  try {
    return await git.show([ref])
  } catch {
    return ''
  }
}

export function registerGitHandlers() {
  ipcMain.handle('git:status', async () => {
    const git = repo()
    if (!(await git.checkIsRepo())) return EMPTY_STATUS

    const status = await git.status()
    const staged = []
    const changes = []

    for (const file of status.files) {
      const path = file.path
      if (file.index !== ' ' && file.index !== '?') {
        staged.push({ path, state: stateFromCode(file.index) })
      }
      if (file.working_dir !== ' ') {
        changes.push({ path, state: stateFromCode(file.working_dir) })
      }
    }

    return {
      isRepo: true,
      branch: status.current ?? '(no branch)',
      ahead: status.ahead,
      behind: status.behind,
      staged,
      changes,
    }
  })

  ipcMain.handle('git:stage', async (_event, paths) => {
    await repo().add(paths)
  })

  ipcMain.handle('git:unstage', async (_event, paths) => {
    // `git reset -- <paths>` works whether or not HEAD exists yet.
    await repo().raw(['reset', '--', ...paths])
  })

  ipcMain.handle('git:commit', async (_event, message) => {
    const trimmed = message.trim()
    if (!trimmed) throw new Error('Commit message is empty.')
    await repo().commit(trimmed)
  })

  ipcMain.handle('git:branches', async () => {
    const summary = await repo().branchLocal()
    return { current: summary.current, all: summary.all }
  })

  ipcMain.handle('git:checkout', async (_event, branch) => {
    await repo().checkout(branch)
  })

  ipcMain.handle('git:diff', async (_event, path, staged) => {
    const git = repo()

    if (staged) {
      // Staged view: what HEAD has vs. what the index has.
      return {
        original: await showOrEmpty(git, `HEAD:${path}`),
        modified: await showOrEmpty(git, `:${path}`),
      }
    }

    // Working-tree view: what the index has vs. the file on disk.
    let onDisk = ''
    try {
      onDisk = await readFile(join(workspace.root, path), 'utf8')
    } catch {
      // Deleted from the working tree — the "after" side is empty.
    }

    return {
      original: await showOrEmpty(git, `:${path}`),
      modified: onDisk,
    }
  })
}
