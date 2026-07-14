import type { InputHTMLAttributes } from 'react'
import { forwardRef } from 'react'
import { classNames } from '../../utils/classNames'
export const Checkbox = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => <input className={classNames('gfr-focus-ring h-4 w-4 rounded border-[rgba(201,211,223,.32)] accent-[var(--gfr-color-gold-500)]', className)} ref={ref} type="checkbox" {...props} />)
Checkbox.displayName = 'Checkbox'
export const Radio = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => <input className={classNames('gfr-focus-ring h-4 w-4 border-[rgba(201,211,223,.32)] accent-[var(--gfr-color-gold-500)]', className)} ref={ref} type="radio" {...props} />)
Radio.displayName = 'Radio'
export const Switch = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => <input className={classNames('gfr-focus-ring h-5 w-10 cursor-pointer appearance-none rounded-full bg-[rgba(201,211,223,.25)] transition checked:bg-[var(--gfr-color-gold-500)] before:block before:h-5 before:w-5 before:rounded-full before:bg-white before:transition checked:before:translate-x-5', className)} ref={ref} type="checkbox" {...props} />)
Switch.displayName = 'Switch'
