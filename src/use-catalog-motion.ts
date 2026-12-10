import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { gsap } from 'gsap'

export function useCatalogMotion(results: RefObject<HTMLDivElement | null>, layoutKey: string, ready: boolean) {
  const lastLayout = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!ready) return
    const previous = lastLayout.current
    lastLayout.current = layoutKey
    if (previous === null || previous === layoutKey || !results.current) return

    const cards = Array.from(results.current.querySelectorAll('.case-card')).slice(0, 8)
    if (!cards.length) return
    const motion = gsap.matchMedia()
    motion.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.fromTo(cards, { opacity: 0.5, y: 12 }, {
        opacity: 1, y: 0, duration: 0.34, stagger: { amount: 0.13 },
        ease: 'power2.out', clearProps: 'opacity,transform',
      })
    })
    return () => motion.revert()
  }, [ready, layoutKey, results])
}
