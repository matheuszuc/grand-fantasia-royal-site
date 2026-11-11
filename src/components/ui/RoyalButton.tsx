import type { ButtonHTMLAttributes, ReactNode } from 'react'

type RoyalButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode
  variant?: 'primary' | 'ghost'
  block?: boolean
  isLoading?: boolean
  loadingText?: string
}

/**
 * Button matching the prototype's `.btn-primary` / `.btn-ghost` (Cinzel,
 * uppercase, gold gradient or hairline ghost). Handles a loading spinner and
 * auto-disables while loading. Kept separate from the legacy `Button` so its
 * markup stays 1:1 with the approved design.
 */
export default function RoyalButton({
  children,
  className,
  variant = 'primary',
  block = false,
  isLoading = false,
  loadingText,
  disabled,
  type = 'button',
  ...props
}: RoyalButtonProps) {
  const base = variant === 'primary' ? 'btn-primary' : 'btn-ghost'
  const classes = [base, block && 'btn-block', className].filter(Boolean).join(' ')

  return (
    <button className={classes} disabled={disabled || isLoading} type={type} {...props}>
      {isLoading && (
        <span
          aria-hidden="true"
          style={{
            width: 14,
            height: 14,
            borderRadius: '50%',
            border: '2px solid rgb(var(--tone-abyss)/0.3)',
            borderTopColor: 'var(--ink)',
            display: 'inline-block',
            animation: 'gfr-spin 0.7s linear infinite',
          }}
        />
      )}
      {isLoading && loadingText ? loadingText : children}
    </button>
  )
}
