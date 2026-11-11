import type { SelectHTMLAttributes } from 'react'
import { forwardRef } from 'react'
import { classNames } from '../../utils/classNames'
const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { fullWidth?: boolean }>(({ className, fullWidth = true, ...props }, ref) => <select className={classNames('gfr-focus-ring min-h-11 rounded-md border border-[rgba(201,211,223,.28)] bg-[rgb(var(--tone-shell-alt)/.96)] px-4 text-sm text-(--gfr-color-white-soft)', fullWidth && 'w-full', className)} ref={ref} {...props} />)
Select.displayName = 'Select'
export default Select
