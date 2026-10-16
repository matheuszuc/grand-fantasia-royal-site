import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../../../contexts/AuthContext'
import { getApiErrorMessage } from '../../../services/api'
import { PROFILE_AVATARS, setProfileAvatar, type ProfileAvatarKey } from '../profileApi'
import PlayerAvatar from './PlayerAvatar'
import styles from './Profile.module.css'

type AvatarPickerProps = {
  open: boolean
  onClose: () => void
}

export default function AvatarPicker({ onClose, open }: AvatarPickerProps) {
  const { setUser, user } = useAuth()
  const [selected, setSelected] = useState<ProfileAvatarKey | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!open) return
    setSelected((user?.avatarKey as ProfileAvatarKey | null | undefined) ?? null)
    setError(undefined)
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, open, user?.avatarKey])

  if (!open) return null

  async function save() {
    setIsSaving(true)
    setError(undefined)
    try {
      const result = await setProfileAvatar(selected)
      setUser((current) => (current ? { ...current, avatarKey: result.avatarKey } : current))
      onClose()
    } catch (saveError) {
      setError(getApiErrorMessage(saveError))
    } finally {
      setIsSaving(false)
    }
  }

  return createPortal(
    <div
      className={styles.backdrop}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      role="presentation"
    >
      <section aria-labelledby="avatar-picker-title" aria-modal="true" className={styles.dialog} role="dialog">
        <p className={styles.kicker}><span className={styles.gem} />Personalização</p>
        <h2 id="avatar-picker-title">Escolha seu avatar</h2>
        <p className={styles.muted}>Ele aparece no seu painel e ao lado dos seus personagens no Hall da Fama.</p>

        <div className={styles.avatarGrid} role="radiogroup" aria-label="Avatares">
          {PROFILE_AVATARS.map((avatar) => (
            <button
              aria-checked={selected === avatar.key}
              className={`${styles.avatarOption} ${selected === avatar.key ? styles.avatarOptionSelected : ''}`}
              key={avatar.key}
              onClick={() => setSelected(avatar.key)}
              role="radio"
              type="button"
            >
              <PlayerAvatar avatarKey={avatar.key} name={avatar.label} size="lg" />
              <small>{avatar.label}</small>
            </button>
          ))}
        </div>

        {error && <p className={styles.error} role="alert">{error}</p>}

        <div className={styles.dialogActions}>
          {selected && <button className={styles.linkButton} onClick={() => setSelected(null)} type="button">Remover avatar</button>}
          <button className={styles.ghostButton} onClick={onClose} type="button">Cancelar</button>
          <button className={styles.goldButton} disabled={isSaving} onClick={() => void save()} type="button">
            {isSaving ? 'Salvando...' : 'Salvar avatar'}
          </button>
        </div>
      </section>
    </div>,
    document.body,
  )
}
