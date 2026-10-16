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

export type NewsCategoryFilter = DiscordNews['category'] | null

export function getNews(language: Language, page: number, signal?: AbortSignal, category: NewsCategoryFilter = null) {
  const categoryQuery = category ? `&categoria=${encodeURIComponent(category)}` : ''
  return apiRequest<Paginated<DiscordNews>>(`/noticias?idioma=${encodeURIComponent(language)}&page=${page}&limit=5${categoryQuery}`, { signal })
}

export function getVideos(page: number, signal?: AbortSignal) {
  return apiRequest<Paginated<DiscordVideo>>(`/videos?page=${page}&limit=50`, { signal })
}
