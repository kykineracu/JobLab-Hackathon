const buttonSelector = 'a, button'
const glassSelector = '[data-variant="default"], [data-variant="outline"], [data-variant="secondary"], .case-action, .catalog-filter'
const motionDisabled = window.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)')

export function animateButtonClick(event: MouseEvent) {
  const button = event.target instanceof Element ? event.target.closest(buttonSelector) : null
  if (motionDisabled.matches || !button?.matches(glassSelector) || button.matches(':disabled, [aria-disabled="true"]')) return

  if (button.hasAttribute('data-glass-sweep')) {
    button.removeAttribute('data-glass-sweep')
    // Re-read the computed animation so a fast second click restarts the sweep.
    void getComputedStyle(button, '::after').animationName
  }
  button.setAttribute('data-glass-sweep', '')
}
