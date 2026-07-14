import { useState } from 'react'
import type { InputHTMLAttributes } from 'react'
import Input from './Input'

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & {
  error?: string
}

export default function PasswordInput({ error, ...props }: PasswordInputProps) {
  const [visible, setVisible] = useState(false)

  return (
    <div className="relative">
      <Input
        error={error}
        type={visible ? 'text' : 'password'}
        className="pr-14"
        {...props}
      />
      <button
        aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
        className="gfr-focus-ring absolute right-3 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-md text-[var(--gfr-color-silver-300)] transition hover:bg-[rgba(244,247,251,.08)] hover:text-[var(--gfr-color-gold-400)]"
        onClick={() => setVisible((current) => !current)}
        type="button"
      >
        <i className={visible ? 'bx bx-hide text-xl' : 'bx bx-show text-xl'} />
      </button>
    </div>
  )
}

