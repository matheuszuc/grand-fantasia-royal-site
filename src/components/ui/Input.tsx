import type { InputHTMLAttributes } from 'react'
import { forwardRef } from 'react'
import { classNames } from '../../utils/classNames'
import type { ComponentSize } from '../../types/ui'

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & { error?: string; size?: ComponentSize; fullWidth?: boolean }
const sizes: Record<ComponentSize, string> = { sm: 'min-h-9 px-3 text-sm', md: 'min-h-11 px-4 text-sm', lg: 'min-h-12 px-5 text-base' }
const Input = forwardRef<HTMLInputElement, InputProps>(({ className, error, fullWidth = true, id, size = 'md', ...props }, ref) => <input aria-describedby={error && id ? `${id}-error` : undefined} aria-invalid={error ? 'true' : 'false'} className={classNames('gfr-focus-ring rounded-md border bg-[rgba(244,247,251,.08)] text-[var(--gfr-color-white-soft)] outline-none placeholder:text-[var(--gfr-color-text-muted)] transition focus:border-[var(--gfr-color-crystal-500)]', sizes[size], fullWidth && 'w-full', error ? 'border-[var(--gfr-color-danger-500)]' : 'border-[rgba(201,211,223,.28)]', className)} id={id} ref={ref} {...props} />)
Input.displayName = 'Input'
export default Input
