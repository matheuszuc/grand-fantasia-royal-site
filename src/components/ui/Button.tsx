import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { forwardRef } from 'react'
import { classNames } from '../../utils/classNames'
import type { ComponentSize, ComponentVariant } from '../../types/ui'
import { renderIcon, type IconSlot } from '../icons'

type ButtonVariant = ComponentVariant | 'primary' | 'secondary'
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { children?: ReactNode; variant?: ButtonVariant; size?: ComponentSize; loading?: boolean; icon?: IconSlot; iconPosition?: 'left' | 'right'; fullWidth?: boolean }
const variants: Record<ButtonVariant, string> = {
  primary: 'border-[rgba(232,197,110,.76)] bg-[image:var(--gfr-gradient-gold)] text-[var(--gfr-color-ink)] shadow-[var(--gfr-shadow-gold)] hover:brightness-110',
  secondary: 'border-[rgba(141,219,255,.42)] bg-[rgba(53,185,255,.12)] text-[var(--gfr-color-white-soft)] hover:border-[var(--gfr-color-crystal-500)] hover:bg-[rgba(53,185,255,.18)]',
  solid: 'border-[rgba(232,197,110,.76)] bg-[image:var(--gfr-gradient-gold)] text-[var(--gfr-color-ink)] shadow-[var(--gfr-shadow-gold)] hover:brightness-110',
  soft: 'border-[rgba(141,219,255,.34)] bg-[rgba(53,185,255,.12)] text-[var(--gfr-color-white-soft)] hover:bg-[rgba(53,185,255,.18)]',
  outline: 'border-[rgba(201,211,223,.38)] bg-transparent text-[var(--gfr-color-white-soft)] hover:border-[var(--gfr-color-gold-500)] hover:bg-[rgba(215,168,74,.1)]',
  ghost: 'border-transparent bg-transparent text-[var(--gfr-color-silver-300)] hover:bg-[rgba(244,247,251,.08)] hover:text-[var(--gfr-color-white-soft)]',
}
const sizes: Record<ComponentSize, string> = { sm: 'min-h-9 px-3 text-xs', md: 'min-h-11 px-5 text-sm', lg: 'min-h-12 px-6 text-base' }
const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ children, className, disabled, fullWidth, icon, iconPosition = 'left', loading, size = 'md', type = 'button', variant = 'primary', ...props }, ref) => {
  const isDisabled = disabled || loading
  return <button className={classNames('gfr-focus-ring inline-flex items-center justify-center gap-2 rounded-md border font-bold transition disabled:cursor-not-allowed disabled:opacity-55', sizes[size], variants[variant], fullWidth && 'w-full', className)} disabled={isDisabled} ref={ref} type={type} {...props}>{loading ? renderIcon('loading') : iconPosition === 'left' && renderIcon(icon)}{children}{!loading && iconPosition === 'right' && renderIcon(icon)}</button>
})
Button.displayName = 'Button'
export default Button
