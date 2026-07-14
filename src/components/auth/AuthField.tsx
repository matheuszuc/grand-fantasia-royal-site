import { forwardRef } from 'react'
import type { InputHTMLAttributes, ReactNode } from 'react'
import FormError from './FormError'

type AuthFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & {
  label: string
  error?: string
  hint?: ReactNode
}

/**
 * Royal auth field: uppercase crystal label + dark `.gfr-input`, matching the
 * prototype. Forwards its ref so it drops straight into react-hook-form's
 * `register()`. Presentation only — all validation stays in the page.
 */
const AuthField = forwardRef<HTMLInputElement, AuthFieldProps>(
  ({ label, error, hint, id, className, ...props }, ref) => (
    <div className="field-group">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        ref={ref}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error && id ? `${id}-error` : undefined}
        className={className ? `gfr-input ${className}` : 'gfr-input'}
        {...props}
      />
      {hint}
      <FormError id={id ? `${id}-error` : undefined} message={error} />
    </div>
  ),
)
AuthField.displayName = 'AuthField'
export default AuthField
