import type { HTMLAttributes, ReactNode } from 'react'
import { classNames } from '../../utils/classNames'
import type { ComponentTone } from '../../types/ui'
const toneMap: Record<ComponentTone, string> = {
  neutral: 'border-[rgba(201,211,223,.24)] bg-[rgba(244,247,251,.08)] text-[var(--gfr-color-silver-300)]', info: 'border-[rgba(74,168,232,.42)] bg-[rgba(74,168,232,.12)] text-[var(--gfr-color-crystal-300)]', success: 'border-[rgba(55,182,121,.42)] bg-[rgba(55,182,121,.12)] text-[#B8F5D2]', warning: 'border-[rgba(227,169,59,.42)] bg-[rgba(227,169,59,.12)] text-[#F7D992]', danger: 'border-[rgba(217,74,74,.42)] bg-[rgba(217,74,74,.12)] text-[#F0B3B3]', gold: 'border-[rgba(215,168,74,.52)] bg-[rgba(215,168,74,.13)] text-[var(--gfr-color-gold-400)]', crystal: 'border-[rgba(53,185,255,.52)] bg-[rgba(53,185,255,.13)] text-[var(--gfr-color-crystal-300)]',
}
export function Badge({ children, className, size = 'md', tone = 'neutral', ...props }: HTMLAttributes<HTMLSpanElement> & { children: ReactNode; tone?: ComponentTone; size?: 'sm' | 'md' }) { return <span className={classNames('inline-flex items-center rounded-full border font-bold uppercase tracking-wide', size === 'sm' ? 'min-h-6 px-2 text-[.65rem]' : 'min-h-7 px-3 text-xs', toneMap[tone], className)} {...props}>{children}</span> }
