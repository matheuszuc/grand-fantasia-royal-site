import { forwardRef, useState } from 'react'
import type { InputHTMLAttributes, ReactNode } from 'react'
import FormError from './FormError'

type AuthPasswordFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'type'> & {
  label: string
  error?: string
  hint?: ReactNode
}

/**
 * Password variant of AuthField with an inline show/hide toggle. Same dark
 * `.gfr-input` shell; forwards ref for react-hook-form.
 */
const AuthPasswordField = forwardRef<HTMLInputElement, AuthPasswordFieldProps>(
  ({ label, error, hint, id, className, ...props }, ref) => {
    const [visible, setVisible] = useState(false)

    return (
      <div className="field-group">
        <label htmlFor={id}>{label}</label>
        <div style={{ position: 'relative' }}>
          <input
            id={id}
            ref={ref}
            type={visible ? 'text' : 'password'}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={error && id ? `${id}-error` : undefined}
            className={className ? `gfr-input ${className}` : 'gfr-input'}
            style={{ paddingRight: 44 }}
            {...props}
          />
          <button
            type="button"
            aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
            onClick={() => setVisible((current) => !current)}
            style={{
              position: 'absolute',
              right: 10,
              top: '50%',
              transform: 'translateY(-50%)',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--parchment-dim)',
              display: 'grid',
              placeItems: 'center',
              padding: 4,
            }}
          >
            <i className={visible ? 'bx bx-hide text-xl' : 'bx bx-show text-xl'} />
          </button>
        </div>
        {hint}
        <FormError id={id ? `${id}-error` : undefined} message={error} />
      </div>
    )
  },
)
AuthPasswordField.displayName = 'AuthPasswordField'
export default AuthPasswordField
