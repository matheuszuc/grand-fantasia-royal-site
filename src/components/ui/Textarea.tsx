import type { TextareaHTMLAttributes } from 'react'
import { forwardRef } from 'react'
import { classNames } from '../../utils/classNames'
const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { error?: string; fullWidth?: boolean }>(({ className, error, fullWidth = true, id, ...props }, ref) => <textarea aria-describedby={error && id ? `${id}-error` : undefined} aria-invalid={error ? 'true' : 'false'} className={classNames('gfr-focus-ring min-h-28 rounded-md border bg-[rgba(244,247,251,.08)] px-4 py-3 text-sm text-(--gfr-color-white-soft) outline-2 outline-offset-2 outline-transparent placeholder:text-(--gfr-color-text-muted) transition focus:border-(--gfr-color-crystal-500)', fullWidth && 'w-full', error ? 'border-(--gfr-color-danger-500)' : 'border-[rgba(201,211,223,.28)]', className)} id={id} ref={ref} {...props} />)
Textarea.displayName = 'Textarea'
export default Textarea
