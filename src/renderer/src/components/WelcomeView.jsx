import { useStore } from '@/store'

export function WelcomeView() {
  const openFolder = useStore((state) => state.openFolder)

  return (
    <div className="welcome">
      <div className="welcome-inner">
        <div className="wordmark">
          <span className="lu">LU</span>MEN
        </div>
        <p className="welcome-tagline">A local editor. Your code never leaves this machine.</p>

        <button className="btn primary" onClick={() => void openFolder()}>
          Open a folder
        </button>

        <div className="welcome-hints">
          <span>
            <kbd>Ctrl</kbd> + <kbd>O</kbd> open folder
          </span>
          <span>
            <kbd>Ctrl</kbd> + <kbd>S</kbd> save file
          </span>
          <span>
            <kbd>Ctrl</kbd> + <kbd>`</kbd> toggle terminal
          </span>
        </div>
      </div>
    </div>
  )
}
