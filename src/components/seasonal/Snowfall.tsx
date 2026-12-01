import { useEffect, useRef } from 'react'

type Flake = { x: number; y: number; r: number; speed: number; drift: number; phase: number; alpha: number }

const MAX_DPR = 1.5
const SPRITE_SIZE = 32

// Floco desfocado pre-renderizado uma vez; cada quadro so faz drawImage.
function createFlakeSprite() {
  const sprite = document.createElement('canvas')
  sprite.width = SPRITE_SIZE
  sprite.height = SPRITE_SIZE
  const context = sprite.getContext('2d')
  if (!context) return null
  const half = SPRITE_SIZE / 2
  const gradient = context.createRadialGradient(half, half, 0, half, half, half)
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)')
  gradient.addColorStop(0.35, 'rgba(255, 255, 255, 0.9)')
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE)
  return sprite
}

// Neve leve em canvas: fica atras de cliques (pointer-events: none), pausa com a
// aba oculta e nao roda para quem pediu movimento reduzido.
export default function Snowfall({ density = 1 }: { density?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const sprite = createFlakeSprite()
    if (!sprite) return

    let width = 0
    let height = 0
    let flakes: Flake[] = []
    let frame = 0
    let last = performance.now()

    const makeFlake = (anywhere: boolean): Flake => {
      // ~12% sao flocos grandes e mais transparentes, como neve fora de foco.
      const bokeh = Math.random() < 0.12
      const r = bokeh ? 4 + Math.random() * 3 : 1 + Math.random() * 2.6
      return {
        x: Math.random() * width,
        y: anywhere ? Math.random() * height : -6,
        r,
        speed: 16 + Math.min(r, 3.6) * 12 + Math.random() * 12,
        drift: 6 + Math.random() * 14,
        phase: Math.random() * Math.PI * 2,
        alpha: bokeh ? 0.18 + Math.random() * 0.17 : 0.55 + Math.random() * 0.4,
      }
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      const target = Math.round(Math.min(140, (width * height) / 14000) * density)
      // Mantem os flocos atuais (a barra de endereco do celular redimensiona toda hora).
      flakes = flakes.slice(0, target)
      while (flakes.length < target) flakes.push(makeFlake(true))
    }

    const draw = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      context.clearRect(0, 0, width, height)
      for (const flake of flakes) {
        flake.y += flake.speed * dt
        flake.phase += dt
        const x = flake.x + Math.sin(flake.phase) * flake.drift
        if (flake.y > height + 6) Object.assign(flake, makeFlake(false))
        context.globalAlpha = flake.alpha
        const size = flake.r * 3
        context.drawImage(sprite, x - size / 2, flake.y - size / 2, size, size)
      }

      // Keep flakes around the auth form, including its focus outlines.
      const exclusion = document.querySelector('[data-snowfall-exclusion]')
      if (exclusion) {
        const { left, top, width, height } = exclusion.getBoundingClientRect()
        const padding = 8
        context.clearRect(left - padding, top - padding, width + 2 * padding, height + 2 * padding)
      }

      frame = requestAnimationFrame(draw)
    }

    const onVisibility = () => {
      cancelAnimationFrame(frame)
      if (!document.hidden) {
        last = performance.now()
        frame = requestAnimationFrame(draw)
      }
    }

    resize()
    frame = requestAnimationFrame(draw)
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [density])

  return <canvas aria-hidden="true" className="gfr-snowfall" ref={canvasRef} />
}
