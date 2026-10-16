import { useEffect, useState } from 'react'
import { getProfileCharacters, type ProfileCharactersResponse } from '../profileApi'
import PlayerAvatar from './PlayerAvatar'
import styles from './Profile.module.css'

const LEVEL_CAP = 70

export default function CharactersSection({ avatarKey }: { avatarKey?: string | null }) {
  const [data, setData] = useState<ProfileCharactersResponse | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    const controller = new AbortController()
    getProfileCharacters(controller.signal)
      .then((result) => {
        setData(result)
        setState('ready')
      })
      .catch((error) => {
        if (error?.name !== 'AbortError') setState('error')
      })
    return () => controller.abort()
  }, [])

  return (
    <section className={styles.charactersSection} aria-labelledby="characters-title">
      <h2 className={styles.sectionTitle} id="characters-title"><span className={styles.gem} />Meus personagens</h2>

      {state === 'loading' && <p className={styles.muted}>Carregando personagens...</p>}
      {(state === 'error' || data?.available === false) && (
        <p className={styles.muted}>Não foi possível consultar seus personagens agora. Tente novamente em instantes.</p>
      )}
      {state === 'ready' && data && !data.linked && (
        <p className={styles.muted}>Nenhuma conta do jogo vinculada a este cadastro.</p>
      )}
      {state === 'ready' && data?.linked && data.available && data.characters.length === 0 && (
        <p className={styles.muted}>Sua conta ainda não tem personagens. Entre no jogo e crie o seu!</p>
      )}

      {data && data.characters.length > 0 && (
        <div className={styles.characterGrid}>
          {data.characters.map((character) => (
            <article className={styles.characterCard} key={character.id}>
              <PlayerAvatar avatarKey={avatarKey} name={character.name} size="md" />
              <div className={styles.characterInfo}>
                <div className={styles.characterHead}>
                  <strong>{character.name}</strong>
                  {character.level !== null && (
                    <span className={character.level >= LEVEL_CAP ? styles.levelMax : styles.level}>Nv {character.level}</span>
                  )}
                </div>
                <span className={styles.muted}>{character.className ?? 'Classe não informada'}</span>
                {character.level !== null && (
                  <div className={styles.levelBar} aria-label={`Nível ${character.level} de ${LEVEL_CAP}`}>
                    <i style={{ width: `${Math.min(100, (character.level / LEVEL_CAP) * 100)}%` }} />
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
