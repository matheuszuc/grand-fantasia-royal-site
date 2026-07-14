import type { HTMLAttributes, ReactNode } from 'react'
import { classNames } from '../../utils/classNames'
import { renderIcon, type IconSlot } from '../icons'
import type { ComponentTone } from '../../types/ui'
const toneMap: Record<ComponentTone, string> = { neutral: 'border-[rgba(201,211,223,.22)] bg-[rgba(244,247,251,.06)]', info: 'border-[rgba(74,168,232,.42)] bg-[rgba(74,168,232,.1)]', success: 'border-[rgba(55,182,121,.42)] bg-[rgba(55,182,121,.1)]', warning: 'border-[rgba(227,169,59,.42)] bg-[rgba(227,169,59,.1)]', danger: 'border-[rgba(217,74,74,.42)] bg-[rgba(217,74,74,.1)]', gold: 'border-[rgba(215,168,74,.45)] bg-[rgba(215,168,74,.1)]', crystal: 'border-[rgba(53,185,255,.45)] bg-[rgba(53,185,255,.1)]' }
type StateProps = HTMLAttributes<HTMLDivElement> & { title?: string; children?: ReactNode; tone?: ComponentTone; icon?: IconSlot; action?: ReactNode }
export function StateMessage({ action, children, className, icon, title, tone = 'neutral', ...props }: StateProps) { return <div className={classNames('rounded-lg border p-5 text-[var(--gfr-color-white-soft)]', toneMap[tone], className)} {...props}><div className="flex items-start gap-3">{renderIcon(icon)}<div className="min-w-0 flex-1">{title && <strong className="block text-base">{title}</strong>}{children && <div className="mt-1 text-sm leading-6 text-[var(--gfr-color-text-muted)]">{children}</div>}{action && <div className="mt-4">{action}</div>}</div></div></div> }
export const EmptyState = (props: Omit<StateProps, 'tone'>) => <StateMessage tone="neutral" icon={props.icon ?? 'sparkle'} {...props} />
export const ErrorState = (props: Omit<StateProps, 'tone'>) => <StateMessage tone="danger" icon={props.icon ?? 'warning'} {...props} />
export const SuccessState = (props: Omit<StateProps, 'tone'>) => <StateMessage tone="success" icon={props.icon ?? 'success'} {...props} />
export const WarningState = (props: Omit<StateProps, 'tone'>) => <StateMessage tone="warning" icon={props.icon ?? 'warning'} {...props} />
export const InfoState = (props: Omit<StateProps, 'tone'>) => <StateMessage tone="info" icon={props.icon ?? 'info'} {...props} />
