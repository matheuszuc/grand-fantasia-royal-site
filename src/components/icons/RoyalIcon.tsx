import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { forwardRef } from 'react'
import { classNames } from '../../utils/classNames'
import type { ComponentSize } from '../../types/ui'

export type RoyalIconName = 'arrowLeft' | 'arrowRight' | 'chevronDown' | 'close' | 'dashboard' | 'discord' | 'download' | 'gift' | 'globe' | 'history' | 'home' | 'info' | 'loading' | 'lock' | 'mail' | 'menu' | 'news' | 'package' | 'receipt' | 'shield' | 'sparkle' | 'store' | 'success' | 'trophy' | 'user' | 'users' | 'warning'
const iconClass: Record<RoyalIconName, string> = {
  arrowLeft: 'bx-left-arrow-alt', arrowRight: 'bx-right-arrow-alt', chevronDown: 'bx-chevron-down', close: 'bx-x', dashboard: 'bx-grid-alt', discord: 'bxl-discord-alt', download: 'bx-download', gift: 'bx-gift', globe: 'bx-globe', history: 'bx-history', home: 'bx-home-alt-2', info: 'bx-info-circle', loading: 'bx-loader-alt', lock: 'bx-lock-alt', mail: 'bx-envelope', menu: 'bx-menu', news: 'bx-news', package: 'bx-package', receipt: 'bx-receipt', shield: 'bx-shield-quarter', sparkle: 'bx-sparkles', store: 'bx-store', success: 'bx-check-circle', trophy: 'bx-trophy', user: 'bx-user', users: 'bx-group', warning: 'bx-error-circle',
}
const sizes: Record<ComponentSize, string> = { sm: 'text-base', md: 'text-xl', lg: 'text-2xl' }
function isRoyalIconName(value: string): value is RoyalIconName { return value in iconClass }
export function RoyalIcon({ name, size = 'md', className, title }: { name: RoyalIconName; size?: ComponentSize; className?: string; title?: string }) {
  return <i aria-hidden={title ? undefined : 'true'} aria-label={title} className={classNames('bx', iconClass[name], sizes[size], name === 'loading' && 'gfr-loading-spin', className)} title={title} />
}
export type IconSlot = RoyalIconName | ReactNode
export function renderIcon(icon?: IconSlot, className?: string) {
  if (!icon) return null
  if (typeof icon === 'string' && isRoyalIconName(icon)) return <RoyalIcon className={className} name={icon} />
  return icon
}
export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconSlot; label: string }
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(({ icon, label, className, type = 'button', ...props }, ref) => (
  <button aria-label={label} className={classNames('gfr-focus-ring inline-grid h-10 w-10 place-items-center rounded-md border border-[rgba(201,211,223,.22)] bg-[rgba(244,247,251,.06)] text-[var(--gfr-color-white-soft)] transition hover:border-[var(--gfr-color-gold-500)] hover:text-[var(--gfr-color-gold-400)]', className)} ref={ref} title={label} type={type} {...props}>{renderIcon(icon)}</button>
))
IconButton.displayName = 'IconButton'
