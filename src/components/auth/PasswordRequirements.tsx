import styles from './AuthForm.module.css'

type PasswordRule = {
  label: string
  met: boolean
}

export default function PasswordRequirements({
  ariaLabel,
  rules,
}: {
  ariaLabel?: string
  rules: PasswordRule[]
}) {
  return (
    <ul className={styles.passwordRules} aria-label={ariaLabel ?? 'Requisitos da senha'}>
      {rules.map((rule) => (
        <li className={rule.met ? styles.ruleMet : styles.rulePending} key={rule.label}>
          <span aria-hidden="true">{rule.met ? 'OK' : '-'}</span>
          {rule.label}
        </li>
      ))}
    </ul>
  )
}
