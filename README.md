# Lumen

A local code editor built with Electron — Monaco editing, an integrated terminal, a source-control panel, and a Gemini-powered assistant that can answer questions about your entire codebase.

Lumen runs entirely on your machine. It spawns real shells and reads and writes your files by design, which is exactly why it is local-only: exposing an IDE over a network is a remote-code-execution hole. Nothing you open in Lumen leaves your computer.

## What works today

**Editor.** Open any folder and browse it in a lazy-loading file tree (large folders like `node_modules` never slow it down). Files open in Monaco with syntax highlighting inferred from the extension, across multiple tabs with unsaved-change indicators. `Ctrl+S` saves. If a file changes on disk — from a terminal command, a formatter, another program — clean editors reload automatically; editors with unsaved work are left alone.

**Terminal.** A real shell (your login shell, or PowerShell on Windows) runs inside the app in the workspace directory, rendered with xterm.js and backed by node-pty in the main process. Multiple terminals, proper resize handling, clean shutdown on exit.

**Git.** The source-control panel shows staged and unstaged changes, stages and unstages files, commits, and switches branches from the status bar. Clicking a changed file opens a side-by-side diff in Monaco's diff editor. File names in the explorer are tinted by their git state, and status refreshes automatically after terminal commands.

**AI assistant.** A chat panel (`Ctrl+L`) talks to Gemini, streaming answers token-by-token with markdown and syntax-highlighted, copyable code blocks. Attach the active file or just your current selection to a question with one toggle. The API key is entered once in the panel's settings and stored encrypted via the OS keychain, in the main process only — it never enters the UI, the project folder, or git.

**Refactoring.** `F2` (or right-click → Rename Symbol) does *scope-aware* rename powered by Tree-sitter — it parses the real syntax tree, finds the binding scope, and renames only true references: shadowing variables, `obj.x` properties, object keys, strings, and Python keyword arguments are all left alone. JS shorthand like `{ x }` is expanded to `{ x: newName }` so object shapes survive. A preview dialog lists every reference before anything is touched.

**Inline AI edits.** Select code and press `Ctrl+K` — Cursor-style. Type an instruction ("add error handling"), and the rewritten code appears as a side-by-side diff over the editor: `Ctrl+Enter` accepts (applied as one undoable edit), `Esc` rejects. Quick actions cover Fix, Add comments, Write a test, and Explain (which routes to the chat with your selection attached).

**AI completions.** Optional Copilot-style ghost text: pause typing and a grey suggestion appears ahead of the cursor; `Tab` accepts. Off by default (every pause costs an API call) — toggle it in the assistant's settings or click the `✦` indicator in the status bar.

**Chat with the whole codebase.** Build the index from the assistant's settings and Lumen walks the workspace (respecting `.gitignore`, skipping binaries and `node_modules`), splits files into chunks, and embeds them with Gemini embeddings into a local vector index. Questions with the `codebase` toggle on retrieve the most relevant chunks and the answer cites the files it used — ask "where is authentication handled?" in an unfamiliar repo and get pointed at the right code. The index persists across restarts, and only changed files are re-embedded: edits picked up by the file watcher refresh their file's chunks in the background.

## Roadmap

| Milestone | Status |
| --- | --- |
| M0 — Skeleton, secure IPC | ✅ Done |
| M1 — Editor, file tree, tabs, save | ✅ Done |
| M2 — Integrated terminal | ✅ Done |
| M3 — Git integration | ✅ Done |
| M4 — AI chat (Gemini) | ✅ Done |
| M5 — RAG over the whole repo | ✅ Done |
| M6 — Tree-sitter rename | ✅ Done |
| M7 — Inline AI edits + completions | ✅ Done |
| M8 — Polish & packaging | ✅ Done |

## Getting started

Requirements: **Node.js 20+** and **git** on your PATH.

```bash
npm install     # also rebuilds node-pty against Electron's Node (see below)
npm run dev     # launch Lumen with hot reload
```

To use the assistant, create a free API key at [Google AI Studio](https://aistudio.google.com/apikey), open the chat panel (`Ctrl+L`), and paste it into settings. A `GEMINI_API_KEY` environment variable works too and takes precedence.

Other scripts:

```bash
npm run build       # production bundle into out/
npm run dist        # package a real installer into release/ (NSIS on Windows)
npm run rebuild     # re-run the node-pty native rebuild manually
```

`npm run dist` produces an installable app — on Windows an NSIS installer in `release/`. Native modules (node-pty) and the Tree-sitter WASM grammars are kept outside the asar archive (`build.asarUnpack` in package.json), which is the classic packaging trap for both.

### node-pty on Windows (read this first)

The terminal uses **node-pty**, a native module that must be compiled against Electron's Node version. `npm install` handles this automatically via `electron-rebuild`, but the compiler toolchain has to exist:

- **Windows:** install *Visual Studio Build Tools* (with the "Desktop development with C++" workload) and Python 3. Then `npm install` again.
- **macOS:** `xcode-select --install` if you've never built a native module.
- **Linux:** `sudo apt install build-essential python3` (or your distro's equivalent).

If install fails on the rebuild step, fix the toolchain and run `npm run rebuild`.

## Architecture

Two processes, one narrow bridge:

```
┌──────────────────────────────┐      ┌─────────────────────────────────┐
│  Renderer (React + Vite)     │      │  Main (Node.js)                 │
│                              │ IPC  │                                 │
│  Monaco editor    file tree  │◄────►│  filesystem     node-pty shells │
│  xterm.js         git panel  │      │  simple-git     chokidar watch  │
│  chat panel       markdown   │      │  Gemini client  RAG index       │
│  (no Node access at all)     │      │  (everything that touches OS,   │
│                              │      │   the network, or secrets)      │
└──────────────────────────────┘      └─────────────────────────────────┘
                 ▲
                 │  preload/index.js exposes window.lumen —
                 │  the API documented once in src/shared/ipc-contract.js
```

Security posture:

- `contextIsolation: true`, `nodeIntegration: false` — the UI never sees Node.
- The preload exposes only the functions documented in `src/shared/ipc-contract.js`; the renderer never gets `ipcRenderer` itself.
- Every file path from the renderer is validated in main against the open workspace root before touching disk.
- A strict Content-Security-Policy on the renderer (`script-src 'self'`), and Monaco is fully bundled — the app makes no network requests.
- The Gemini API key lives only in the main process, encrypted at rest with Electron's `safeStorage` (DPAPI / Keychain / libsecret). All network calls happen in main; the renderer only ever sees streamed text.

### Source layout

```
src/
  shared/ipc-contract.js   The IPC contract, documented in one place
  main/
    index.js               Window creation, secure defaults
    workspace.js           Open-folder state + chokidar watcher
    secrets.js             Encrypted API-key storage (safeStorage)
    gemini.js              Gemini REST client: SSE chat streaming + embeddings
    rag/indexer.js         The codebase index: walk, chunk, embed, retrieve
    ipc/fs.js              Open folder, read dir/file, write file
    ipc/terminal.js        node-pty sessions streamed over IPC
    ipc/git.js             Status, stage/unstage, commit, branches, diffs
    ipc/ai.js              Chat streaming, inline edits, completions, index control
    ipc/refactor.js        Rename analysis endpoint
    refactor/treesitter.js Tree-sitter init + WASM grammar loading (dev & packaged)
    refactor/rename.js     Scope analysis: binding scopes, shadowing, reference collection
  preload/index.js         The bridge: window.lumen
  renderer/src/
    store.js               App state (zustand)
    lib/monaco.js          Bundled workers, theme, model registry, dirty tracking
    lib/ghostText.js       Debounced inline-completion provider
    components/            ActivityBar, FileTree, GitPanel, TabBar, EditorPane,
                           DiffPane, TerminalPanel, StatusBar, ChatPanel, Markdown,
                           InlineEdit, RenameDialog, CommandPalette
```

### Design decisions worth knowing

- **One Monaco editor, many models.** Switching tabs swaps the text model instead of remounting the editor; cursor and scroll position are saved per file. Dirty state is *derived* from Monaco's version counter — undoing back to the saved state marks the tab clean again, for free.
- **The watcher drives everything.** chokidar (scoped to skip `node_modules`, `.git`, build output) feeds the file tree, reloads clean editors on external changes, and debounces a git-status refresh — so running `git add` in the terminal updates the panel without a manual refresh.
- **Diffs come from git itself.** The working-tree diff compares the index (`git show :path`) against the file on disk; the staged diff compares `HEAD:path` against the index. New and deleted files fall out naturally as empty sides.
- **Chat streams over a tiny event protocol.** `ai:chat` returns a request id immediately; the answer arrives as `ai:context` / `ai:chunk` / `ai:done` / `ai:error` events, so the UI renders tokens as they're generated and can cancel mid-answer.
- **The model's markdown never touches innerHTML.** The renderer tokenizes markdown with `marked` and builds React elements from the tokens; code blocks are colorized by Monaco's own tokenizer, which escapes its input.
- **Rename is a syntax-tree walk, not a text search.** The engine finds the identifier's *binding scope* (the innermost scope that declares it), then collects references while skipping any nested scope that shadows the name. Look-alikes that aren't the variable — member accesses, object keys, Python kwargs, import paths — are excluded by their grammar role. Honest limits, by design: rename is single-file, `var` hoisting is approximated by block scope. The preview dialog is the safety net either way.
- **Inline edits are surgical.** Ctrl+K sends only the selection plus your instruction; the model is prompted to return code-only (fences stripped defensively), the diff shows exactly the affected region, and Accept applies one `pushEditOperations` call — so a single Ctrl+Z undoes the whole AI edit.
- **The index stays cheap.** Chunks are overlapping line windows tagged with file and line range; every file stores a content hash, so rebuilding and background refreshes only re-embed what actually changed. Retrieval is cosine similarity over an in-memory table, persisted per-workspace in the app's data folder — no native database to compile.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/Cmd + O` | Open folder |
| `Ctrl/Cmd + S` | Save file |
| ``Ctrl/Cmd + ` `` | Toggle terminal |
| `Ctrl/Cmd + L` | Toggle assistant |
| `Ctrl/Cmd + K` | Inline AI edit on selection |
| `F2` | Rename symbol (scope-aware) |
| `Ctrl/Cmd + Shift + P` | Command palette |
| `Tab` | Accept ghost-text completion |
| `Ctrl/Cmd + Enter` | Commit (in the commit message box) |
| Middle-click a tab | Close it |
