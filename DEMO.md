# Lumen — demo video script

Target: a tight 2–3 minute screen recording. Practice the run twice before
recording; cut dead time in the edit. Use a real repository you know (Lumen's
own source works well and makes the point that the editor built itself).

Recording tips: 1080p or higher, hide personal files, dark theme reads best on
video, bump the editor font a notch if recording at high resolution.

## Shot list

**1. Cold open — the editor (15s)**
Launch Lumen (the installed app, not `npm run dev` — it looks more real).
Open a folder. Expand the file tree, open two or three files, edit one, show
the dirty dot, Ctrl+S. One sentence of narration: "This is Lumen, a local
AI-powered code editor I built with Electron, Monaco, and Gemini."

**2. Terminal (15s)**
Ctrl+` → run something real: `git status`, `npm test`, or `python script.py`.
Point out it's a real shell in the workspace, not a fake console.

**3. Git (20s)**
Make a visible edit → open the source-control panel → the file appears →
click it to show the side-by-side diff → stage → commit. Mention the branch
switcher in the status bar.

**4. Codebase chat — the RAG moment (35s)**
Open the assistant (Ctrl+L). Show the "codebase ready" chip. Toggle
`codebase`, then ask a question that proves whole-repo understanding, e.g.
"Where are terminal sessions created and how does data get to the UI?"
Let the answer stream on camera; point at the amber file citations. This is
the money shot for the AI portion — give it room.

**5. Inline AI edit (30s)**
Select a small function → Ctrl+K → type "add error handling" → the diff
appears → hover it briefly → Ctrl+Enter to accept → then press Ctrl+Z once
to show the whole edit undoes cleanly (nice trust signal). Optionally show a
quick action (Add comments).

**6. Scope-aware rename (25s)**
Pick a file with a shadowed variable (or add one: an outer `x` and a function
parameter `x`). F2 on the outer one → the preview lists only the true
references → rename → show the parameter was untouched. Narration: "not
find-and-replace — it parses the syntax tree and respects scope."

**7. Close (10s)**
Ctrl+Shift+P → flick through the command palette → switch to the light theme
for one beat → back. End on the editor with the repo open. Final line:
"Local-first by design — an editor runs arbitrary code, so it never leaves
your machine. Code on GitHub."

## Things that go wrong on camera

- Rate limits: don't spam AI features while rehearsing right before recording.
- Index freshness: build the index *before* recording, not on camera.
- Ghost text: enable AI completions only if you want to demo them; they can
  fire mid-shot otherwise.
- Keep the window at a fixed size the whole video; resizing looks messy.
