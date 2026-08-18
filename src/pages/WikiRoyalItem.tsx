import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Header from '../components/layout/Header'
import { ContextBackLink } from '../components/navigation'
import CodexItemIcon from '../features/codex/components/CodexItemIcon'
import { getCodexItem } from '../features/codex/services/codexApi'
import {
  getItemTypeLabel,
  getRarity,
  getRarityColor,
  getSourceTypeLabel,
  stripFlavorPrefix,
} from '../features/codex/metadata/codexCategories'
import type { CodexItemDetails } from '../features/codex/types/codexTypes'
import { useTranslation } from '../i18n'
import styles from './WikiRoyalItem.module.css'

type StatRow = {
  label: string
  value: number | null
}

function InfoRow({ label, value }: { label: string; value: string | number | null | undefined }) {
  const display = value === null || value === undefined || value === '' ? '—' : value
  return (
    <div className={styles.infoRow}>
      <span className={styles.infoLabel}>{label}</span>
      <span className={styles.infoValue}>{display}</span>
    </div>
  )
}

export default function WikiRoyalItem() {
  const { t } = useTranslation()
  const params = useParams<{ id: string }>()
  const id = Number.parseInt(params.id ?? '', 10)

  const [item, setItem] = useState<CodexItemDetails>()
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string>()

  useEffect(() => {
    let isMounted = true

    if (!Number.isInteger(id) || id <= 0) {
      setIsLoading(false)
      setErrorMessage('Item inválido.')
      return
    }

    async function load() {
      setIsLoading(true)
      setErrorMessage(undefined)

      try {
        const result = await getCodexItem(id)
        if (!isMounted) return
        setItem(result)
      } catch {
        if (!isMounted) return
        setItem(undefined)
        setErrorMessage('Não foi possível carregar este item.')
      } finally {
        if (isMounted) setIsLoading(false)
      }
    }

    load()

    return () => {
      isMounted = false
    }
  }, [id])

  if (isLoading) {
    return (
      <main className={styles.page}>
        <section className={styles.header}>
          <div className={styles.backRow}>
            <ContextBackLink className={styles.backLink} />
            <Link className={styles.wikiLink} to="/wiki">
              {`← ${t.wikiRoyal.backToWiki}`}
            </Link>
          </div>
          <div className={styles.state}>Carregando item...</div>
        </section>
      </main>
    )
  }

  if (errorMessage || !item) {
    return (
      <main className={styles.page}>
        <section className={styles.header}>
          <div className={styles.backRow}>
            <ContextBackLink className={styles.backLink} />
            <Link className={styles.wikiLink} to="/wiki">
              {`← ${t.wikiRoyal.backToWiki}`}
            </Link>
          </div>
          <div className={styles.state}>{errorMessage ?? 'Item não encontrado.'}</div>
        </section>
      </main>
    )
  }

  const rarity = getRarity(item.itemQuality)
  const nameColor = getRarityColor(item.itemQuality)
  const typeLabel = item.itemTypeLabel ?? getItemTypeLabel(item.itemType)
  const enchants = [item.enchant, item.expertEnchant].filter(
    (enchant): enchant is NonNullable<typeof enchant> => enchant !== null,
  )

  const attributeRows: StatRow[] = [
    { label: 'FOR', value: item.stats.str },
    { label: 'VIT', value: item.stats.con },
    { label: 'INT', value: item.stats.int },
    { label: 'VON', value: item.stats.vol },
    { label: 'AGI', value: item.stats.dex },
    { label: 'HP Máx.', value: item.stats.maxHp },
    { label: 'MP Máx.', value: item.stats.maxMp },
    { label: 'ATK', value: item.stats.attack },
    { label: 'ATQ Mágico', value: item.stats.magicDamage },
    { label: 'DEF', value: item.stats.physicoDefence },
    { label: 'DEF Mágica', value: item.stats.magicDefence },
    { label: 'Precisão', value: item.stats.hitRate },
    { label: 'Esquiva', value: item.stats.dodgeRate },
    { label: 'Alcance de Ataque', value: item.attackRange },
    { label: 'Velocidade de Ataque', value: item.attackSpeed },
  ].filter((row) => row.value !== null)

  return (
    <>
      <Header />
      <main className={styles.page}>
      <section className={styles.header}>
        <div className={styles.backRow}>
          <ContextBackLink className={styles.backLink} />
          <Link className={styles.wikiLink} to="/wiki">
            {`← ${t.wikiRoyal.backToWiki}`}
          </Link>
        </div>
        <p>Wiki Royal</p>
        <h1 style={{ color: nameColor }}>{item.name}</h1>
        <span>
          {rarity && <em style={{ color: rarity.color }}>{rarity.label}</em>}
          {typeLabel && <em>{typeLabel}</em>}
          <em>#{item.id}</em>
          {item.source === 'itemmall' && <em>Itemmall</em>}
        </span>
      </section>

      <div className={styles.columns}>
        {/* Coluna esquerda — Informações Básicas */}
        <section className={styles.card} aria-labelledby="basic-title">
          <h2 id="basic-title" className={styles.cardTitle}>
            Informações Básicas
          </h2>
          <div className={styles.iconWrap}>
            <CodexItemIcon
              className={styles.itemIcon}
              fallbackClassName={styles.iconFallback}
              iconName={item.iconName}
              id={item.id}
              name={item.name}
            />
          </div>
          <div className={styles.infoList}>
            <InfoRow label="ID" value={item.id} />
            <InfoRow label="Ícone" value={item.iconName} />
            <InfoRow label="Modelo" value={item.modelName} />
            <InfoRow label="Tipo" value={typeLabel} />
            <InfoRow label="Nível" value={item.restrictLevel} />
            <InfoRow label="Preço" value={item.sysPrice} />
            <InfoRow label="Durabilidade Máxima" value={item.maxDurability} />
            <InfoRow label="Pilha Máxima" value={item.maxStack} />
            {item.soldByNpc && (
              <InfoRow
                label="Vendido por NPC"
                value={item.npcStoreCount > 1 ? `Sim (${item.npcStoreCount} lojas)` : 'Sim'}
              />
            )}
          </div>
        </section>

        {/* Coluna central — Detalhes do Item */}
        <section className={styles.card} aria-labelledby="details-title">
          <h2 id="details-title" className={styles.cardTitle}>
            Detalhes do Item
          </h2>
          <strong className={styles.detailName} style={{ color: nameColor }}>
            {item.name}
          </strong>

          {attributeRows.length > 0 ? (
            <div className={styles.statList}>
              {attributeRows.map((row) => (
                <div className={styles.statRow} key={row.label}>
                  <span className={styles.statLabel}>{row.label}</span>
                  <span className={styles.statValue}>{row.value}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className={styles.muted}>Este item não possui atributos.</p>
          )}

          {item.restrictClasses.length > 0 && (
            <div className={styles.classesBlock}>
              <span className={styles.classesLabel}>Classes</span>
              <span className={styles.classesValue}>{item.restrictClasses.join(', ')}</span>
            </div>
          )}

          {enchants.length > 0 && (
            <div className={styles.enchantBlock}>
              <span className={styles.classesLabel}>Encantamentos</span>
              {enchants.map((enchant) => (
                <div className={styles.enchant} key={enchant.id}>
                  <strong className={styles.enchantName}>{enchant.name}</strong>
                  {enchant.effects.length > 0 && (
                    <ul className={styles.enchantEffects}>
                      {enchant.effects.map((effect, index) => (
                        <li key={`${enchant.id}-${index}`}>{effect}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}

          {item.equipSets.map((set) => (
            <div className={styles.enchantBlock} key={set.id}>
              <span className={styles.classesLabel}>Conjunto</span>
              <strong className={styles.enchantName}>{set.name}</strong>
              <ul className={styles.setItemList}>
                {set.items.map((member) => {
                  const label = member.name ?? `Item #${member.itemId}`
                  const color = getRarityColor(member.itemQuality)
                  if (member.isCurrent) {
                    return (
                      <li className={styles.setItemCurrent} key={member.itemId}>
                        <span style={{ color }}>{label}</span>
                        <span className={styles.setItemHere}>este item</span>
                      </li>
                    )
                  }
                  return (
                    <li className={styles.setItem} key={member.itemId}>
                      {member.exists ? (
                        <Link className={styles.ingredientLink} style={{ color }} to={`/wiki/${member.itemId}`}>
                          {label}
                        </Link>
                      ) : (
                        <span className={styles.ingredientMissing}>{label}</span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}

          {item.sources.length > 0 && (
            <div className={styles.enchantBlock}>
              <span className={styles.classesLabel}>Onde Obter</span>
              <ul className={styles.sourceList}>
                {item.sources.map((source, index) => (
                  <li className={styles.sourceItem} key={`${source.sourceType}-${source.sourceName ?? ''}-${index}`}>
                    <span className={styles.sourceType}>{getSourceTypeLabel(source.sourceType)}</span>
                    {source.sourceName && <span className={styles.sourceName}>{source.sourceName}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {stripFlavorPrefix(item.description) && (
            <p className={styles.flavor}>{stripFlavorPrefix(item.description)}</p>
          )}
        </section>

        {/* Coluna lateral direita — Talento Inclusivo + Receita */}
        <div className={styles.sideColumn}>
        <section className={styles.card} aria-labelledby="side-title">
          <h2 id="side-title" className={styles.cardTitle}>
            Talento Inclusivo
          </h2>
          {item.elfSkillId !== null ? (
            <div className={styles.infoList}>
              {item.elfSkillName ? (
                <p className={styles.talentName}>{item.elfSkillName}</p>
              ) : null}
              <InfoRow label="ID do Talento" value={item.elfSkillId} />
            </div>
          ) : (
            <p className={styles.muted}>Nenhum talento associado.</p>
          )}

          {/*
            TODO (Fase 4): decodificar restrictClassRaw (bitmask hex -> classes).
            Falta o mapa hex->classe confirmado; por ora o valor bruto fica em
            item.restrictClassRaw e no raw_fields do banco, sem exibir na UI.
          */}
        </section>

        {/* Coluna direita (continuação) — Receita via Companheiro Elfo */}
        {item.craftRecipes.length > 0 && (
          <section className={styles.card} aria-labelledby="craft-title">
            <h2 id="craft-title" className={styles.cardTitle}>
              Fabricado pelo Sprite
            </h2>
            {item.craftRecipes.map((recipe) => (
              <div className={styles.recipe} key={recipe.id}>
                {recipe.goldCost !== null && (
                  <div className={styles.infoRow}>
                    <span className={styles.infoLabel}>Custo em Ouro</span>
                    <span className={styles.infoValue}>{recipe.goldCost.toLocaleString('pt-BR')}</span>
                  </div>
                )}
                <p className={styles.recipeHeading}>Ingredientes</p>
                <ul className={styles.ingredientList}>
                  {recipe.ingredients.map((ingredient, index) => {
                    const label = ingredient.name ?? `Item #${ingredient.itemId}`
                    const qty = ingredient.quantity !== null ? ` ×${ingredient.quantity}` : ''
                    const icon = (
                      <CodexItemIcon
                        className={styles.ingredientIconImage}
                        fallbackClassName={styles.ingredientIconFallback}
                        iconName={ingredient.iconName ?? ''}
                        id={ingredient.itemId}
                        name={label}
                      />
                    )
                    return (
                      <li className={styles.ingredient} key={`${ingredient.itemId}-${index}`}>
                        {ingredient.exists ? (
                          <Link className={styles.ingredientLink} to={`/wiki/${ingredient.itemId}`}>
                            <span className={styles.ingredientIcon}>{icon}</span>
                            <span
                              className={styles.ingredientName}
                              style={{ color: getRarityColor(ingredient.itemQuality) }}
                            >
                              {label}
                            </span>
                          </Link>
                        ) : (
                          <span className={styles.ingredientMissing}>
                            <span className={styles.ingredientIcon}>{icon}</span>
                            <span className={styles.ingredientName}>{label}</span>
                          </span>
                        )}
                        <span className={styles.ingredientQty}>{qty}</span>
                      </li>
                    )
                  })}
                  {recipe.ingredients.length === 0 && (
                    <li className={styles.muted}>Sem ingredientes registrados.</li>
                  )}
                </ul>
              </div>
            ))}
          </section>
        )}
        </div>
      </div>
      </main>
    </>
  )
}
