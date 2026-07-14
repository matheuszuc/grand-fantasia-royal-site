import { classNames } from '../../utils/classNames'
import { RoyalIcon } from '../icons'
export function Loading({ label = 'Carregando', className }: { label?: string; className?: string }) { return <div className={classNames('inline-flex items-center gap-2 text-sm font-bold text-[var(--gfr-color-crystal-300)]', className)} role="status"><RoyalIcon name="loading" /><span>{label}</span></div> }
export function Skeleton({ className }: { className?: string }) { return <div className={classNames('animate-pulse rounded-md bg-[linear-gradient(90deg,rgba(244,247,251,.06),rgba(53,185,255,.12),rgba(244,247,251,.06))]', className ?? 'h-4 w-full')} /> }
