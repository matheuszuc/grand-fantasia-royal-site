import type { CSSProperties } from 'react'

type SealProps = {
  /** Symbol rendered in the center (glyph or a single initial). */
  symbol?: string
  /** Diameter in pixels. Defaults to 46 (the prototype's base size). */
  size?: number
  /** Font size of the inner mark. Defaults to size * 0.33. */
  markSize?: number
  className?: string
  title?: string
}

/**
 * Wax-seal marker: a double gold ring (1.5px outer + 1px inner) around a
 * centered glyph. Used as category icon, section marker and user avatar.
 * Visual is defined by the `.seal` / `.seal-mark` classes in royal.css.
 */
export default function Seal({ symbol = '✦', size = 46, markSize, className, title }: SealProps) {
  const style = { '--seal-size': `${size}px` } as CSSProperties

  return (
    <span className={className ? `seal ${className}` : 'seal'} style={style} title={title} aria-hidden={title ? undefined : true}>
      <span className="seal-mark" style={markSize ? { fontSize: `${markSize}px` } : undefined}>
        {symbol}
      </span>
    </span>
  )
}
