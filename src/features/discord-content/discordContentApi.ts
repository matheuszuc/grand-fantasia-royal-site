import { apiRequest } from '../../services/api'
import type { Language } from '../../i18n'

export type DiscordNews = {
  id: string
  category: 'anuncio' | 'evento'
  language: Language
  title: string
  description: string
  imageUrl: string | null
  discordMessageUrl: string
  publishedAt: string
}

export type DiscordVideo = {
  id: string
  youtubeUrl: string
  description: string | null
  discordMessageUrl: string
  publishedAt: string
}

export type Paginated<T> = {
  items: T[]
  pagination: { page: number; limit: number; total: number; totalPages: number }
}

export function getNews(language: Language, page: number, signal?: AbortSignal) {
  return apiRequest<Paginated<DiscordNews>>(`/noticias?idioma=${encodeURIComponent(language)}&page=${page}&limit=6`, { signal })
}

export function getVideos(page: number, signal?: AbortSignal) {
  return apiRequest<Paginated<DiscordVideo>>(`/videos?page=${page}&limit=50`, { signal })
}
