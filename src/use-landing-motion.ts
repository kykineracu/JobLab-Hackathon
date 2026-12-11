import { useEffect, type RefObject } from 'react'

export function useLandingMotion(root: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const container = root.current
    if (!container) return

    let active = true
    let revert: (() => void) | undefined

    void import('gsap').then(({ gsap }) => {
      if (!active) return
      const motion = gsap.matchMedia()

      motion.add('(prefers-reduced-motion: no-preference)', (context) => {
        const header = container.querySelector('.lp-header-inner')
        const heroText = container.querySelector('.lp-hero-copy')
        const heroDemo = container.querySelector('.lp-demo')
        const intro = gsap.timeline({ defaults: { ease: 'power2.out', clearProps: 'opacity,transform' } })
        if (header) {
          intro.fromTo(header, { y: -8, opacity: 0.8 }, { y: 0, opacity: 1, duration: 0.38 })
        }
        if (heroText && heroDemo) {
          intro
            .fromTo(heroText, { y: 10, opacity: 0.88 }, { y: 0, opacity: 1, duration: 0.44 }, 0.08)
            .fromTo(heroDemo, { y: 14, opacity: 0.88 }, { y: 0, opacity: 1, duration: 0.48 }, '<0.08')
        }

        if (typeof IntersectionObserver === 'undefined') return
        const stage = container.querySelector('.lp-device-preview')
        const cards = container.querySelector('.lp-case-grid')
        const observer = new IntersectionObserver((entries) => {
          for (const { isIntersecting, target } of entries) {
            if (!isIntersecting) continue
            observer.unobserve(target)

            context.add(() => {
              if (target === stage) {
                const phone = target.querySelector('.lp-device-layer')
                const objects = target.querySelectorAll('.lp-device-accent')
                if (!phone || !objects.length) return
                gsap.timeline({ defaults: { ease: 'power2.out', clearProps: 'opacity,transform' } })
                  .fromTo(phone, { y: 24, opacity: 0.85, rotationY: -7 }, { y: 0, opacity: 1, rotationY: 0, duration: 0.63 })
                  .fromTo(objects, { y: 26, opacity: 0.45, scale: 0.88 }, {
                    y: 0, opacity: 1, scale: 1, duration: 0.56, stagger: 0.08,
                  }, '<0.14')
              } else {
                const timeline = gsap.timeline({ defaults: { ease: 'power2.out', clearProps: 'opacity,transform' } })
                  .fromTo(target.children, { y: 12, opacity: 0.82 }, {
                    y: 0, opacity: 1, duration: 0.38, stagger: 0.065,
                  })
                const object = target.querySelector('.lp-case-object')
                if (object) timeline.fromTo(object, { y: 12, rotation: 10, scale: 0.86, opacity: 0.5 }, {
                  y: 0, rotation: 0, scale: 1, opacity: 1, duration: 0.42,
                }, '<0.14')
              }
            })
          }
        }, { threshold: 0.16 })

        if (stage) observer.observe(stage)
        if (cards) observer.observe(cards)
        return () => observer.disconnect()
      }, container)

      revert = () => motion.revert()
    }).catch(() => { /* Content is visible before the optional motion engine loads. */ })

    return () => {
      active = false
      revert?.()
    }
  }, [root])
}
