// Keep native popovers inside the Webview even in a narrow secondary sidebar.
export function above(triggerId: string) {
  return (panel: HTMLElement) => {
    const trigger = document.getElementById(triggerId)!
    function position() {
      if (!panel.matches(':popover-open')) return
      const rect = trigger.getBoundingClientRect()
      const left =
        triggerId === 'picker' ? rect.right - panel.offsetWidth : rect.left
      panel.style.left =
        Math.max(5, Math.min(innerWidth - panel.offsetWidth - 5, left)) + 'px'
      panel.style.bottom =
        Math.max(
          4,
          Math.min(
            innerHeight - panel.offsetHeight - 5,
            innerHeight - rect.top + 7,
          ),
        ) + 'px'
    }
    const observer = new ResizeObserver(position)
    observer.observe(panel)
    observer.observe(trigger)
    panel.addEventListener('toggle', position)
    window.addEventListener('resize', position)
    return () => {
      observer.disconnect()
      panel.removeEventListener('toggle', position)
      window.removeEventListener('resize', position)
    }
  }
}
