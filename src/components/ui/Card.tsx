import type { HTMLAttributes, ReactNode } from 'react'
import { forwardRef } from 'react'
import { classNames } from '../../utils/classNames'

type CardProps = HTMLAttributes<HTMLDivElement> & { children: ReactNode; variant?: 'default' | 'ornate' | 'flat'; padding?: 'none' | 'sm' | 'md' | 'lg' }
const variants = { default: 'border-[rgba(201,211,223,.18)] bg-[rgba(7,17,31,.76)]', ornate: 'border-[rgba(215,168,74,.42)] bg-[var(--gfr-gradient-panel)] shadow-[var(--gfr-shadow-panel)]', flat: 'border-[rgba(201,211,223,.14)] bg-[rgba(244,247,251,.05)]' }
const padding = { none: '', sm: 'p-4', md: 'p-5', lg: 'p-6' }
const Card = forwardRef<HTMLDivElement, CardProps>(({ children, className, padding: pad = 'md', variant = 'default', ...props }, ref) => <div className={classNames('rounded-lg border backdrop-blur-xl', variants[variant], padding[pad], className)} ref={ref} {...props}>{children}</div>)
Card.displayName = 'Card'
export default Card
