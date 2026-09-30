import { apiRequest } from '../../services/api'
import type { AlchemyItem } from './alchemyGrid'

export async function searchAlchemyItems(query: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ q: query })
  const response = await apiRequest<{ items: AlchemyItem[] }>(`/api/alchemy/items/search?${params}`, { method: 'GET', signal })
  return response.items
}

type SaveFilePicker = (options: {
  suggestedName: string
  types: Array<{ description: string; accept: Record<string, string[]> }>
}) => Promise<{ createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }> }>

// Chrome/Edge desktop: o jogador escolhe a pasta. Demais navegadores: download via Blob.
// Retorna false quando o jogador cancela o seletor.
export async function saveTextFile(fileName: string, content: string): Promise<boolean> {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const picker = (window as unknown as { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker
  if (typeof picker === 'function') {
    try {
      const handle = await picker({ suggestedName: fileName, types: [{ description: 'Texto', accept: { 'text/plain': ['.txt'] } }] })
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
      return true
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return false
      // Picker indisponivel (iframe, permissao): cai no download normal.
    }
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  return true
}
