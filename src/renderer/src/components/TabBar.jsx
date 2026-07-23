import { useStore } from '@/store'
import { Icon } from './Icon'

export function TabBar() {
  const tabs = useStore((state) => state.tabs)
  const activePath = useStore((state) => state.activePath)
  const dirty = useStore((state) => state.dirty)
  const diffTarget = useStore((state) => state.diffTarget)
  const setActive = useStore((state) => state.setActive)
  const closeTab = useStore((state) => state.closeTab)

  if (tabs.length === 0) return null

  return (
    <div className="tab-bar" role="tablist">
      {tabs.map((tab) => {
        const isActive = tab.path === activePath && !diffTarget
        const isDirty = dirty[tab.path]

        return (
          <div
            key={tab.path}
            role="tab"
            aria-selected={isActive}
            tabIndex={0}
            className={`tab ${isActive ? 'active' : ''}`}
            title={tab.path}
            onClick={() => setActive(tab.path)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') setActive(tab.path)
            }}
            onAuxClick={(event) => {
              if (event.button === 1) closeTab(tab.path)
            }}
          >
            <span className="label">{tab.name}</span>
            {isDirty ? (
              <span className="dot" title="Unsaved changes" />
            ) : (
              <button
                className="close"
                aria-label={`Close ${tab.name}`}
                onClick={(event) => {
                  event.stopPropagation()
                  closeTab(tab.path)
                }}
              >
                <Icon name="close" size={12} />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
