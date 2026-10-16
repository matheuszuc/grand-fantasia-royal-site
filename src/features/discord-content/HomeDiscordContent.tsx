import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from '../../i18n'
import { getNews, getVideos, type DiscordNews, type DiscordVideo, type NewsCategoryFilter } from './discordContentApi'
import styles from '../../pages/LandingPage.module.css'
import { BRAND } from '../../config/brand'

function excerpt(value: string, max = 200) {
  return value.length <= max ? value : `${value.slice(0, max).trimEnd()}...`
}

function youtubeEmbedUrl(value: string) {
  try {
    const url = new URL(value)
    const id = url.hostname.includes('youtu.be')
      ? url.pathname.split('/').filter(Boolean)[0]
      : url.searchParams.get('v') ?? url.pathname.match(/\/(?:shorts|live|embed)\/([^/?]+)/)?.[1]
    return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : null
  } catch { return null }
}

type DiscordNewsCardProps = {
  item: DiscordNews
  formattedDate: string
  announcementLabel: string
  eventLabel: string
  readDiscordLabel: string
  joinDiscordLabel: string
  membershipNotice: string
  featured?: boolean
}

export function DiscordNewsCard({
  item,
  formattedDate,
  announcementLabel,
  eventLabel,
  readDiscordLabel,
  joinDiscordLabel,
  membershipNotice,
  featured = false,
}: DiscordNewsCardProps) {
  const isEvent = item.category === 'evento'
  return (
    <article className={`${styles.newsCard} ${featured ? styles.newsFeatured : styles.newsCompact}`}>
      {item.imageUrl && <img src={item.imageUrl} alt="" loading="lazy" />}
      <div className={styles.newsCardBody}>
        <div className={styles.newsMeta}><span className={`${styles.newsTag} ${isEvent ? styles.newsTagEvent : styles.newsTagAnnouncement}`}>{isEvent ? eventLabel : announcementLabel}</span><time dateTime={item.publishedAt}>{formattedDate}</time></div>
        <h3>{item.title}</h3><p>{excerpt(item.description)}</p>
        <div className={styles.newsDiscordLinks}>
          <div className={styles.newsDiscordActions}>
            <a href={item.discordMessageUrl} target="_blank" rel="noreferrer">{readDiscordLabel} <span aria-hidden="true">↗</span></a>
            <a className={styles.newsDiscordJoin} href={BRAND.discord} target="_blank" rel="noopener noreferrer">{joinDiscordLabel}</a>
          </div>
          <small className={styles.newsDiscordNotice}><span aria-hidden="true">ⓘ</span> {membershipNotice}</small>
        </div>
      </div>
    </article>
  )
}

export default function HomeDiscordContent() {
  const { lang, t } = useTranslation()
  const [news, setNews] = useState<DiscordNews[]>([])
  const [newsPage, setNewsPage] = useState(1)
  const [newsPages, setNewsPages] = useState(0)
  const [newsState, setNewsState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [newsCategory, setNewsCategory] = useState<NewsCategoryFilter>(null)
  const [videos, setVideos] = useState<DiscordVideo[]>([])
  const [videoIndex, setVideoIndex] = useState(0)
  const [videoState, setVideoState] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => { setNewsPage(1) }, [lang, newsCategory])

  useEffect(() => {
    const controller = new AbortController()
    setNewsState('loading')
    getNews(lang, newsPage, controller.signal, newsCategory)
      .then((result) => { setNews(result.items); setNewsPages(result.pagination.totalPages); setNewsState('ready') })
      .catch((error) => { if (error?.name !== 'AbortError') setNewsState('error') })
    return () => controller.abort()
  }, [lang, newsPage, newsCategory])

  useEffect(() => {
    const controller = new AbortController()
    getVideos(1, controller.signal)
      .then(async (firstPage) => {
        const remainingPages = firstPage.pagination.totalPages > 1
          ? await Promise.all(Array.from({ length: firstPage.pagination.totalPages - 1 }, (_, index) => getVideos(index + 2, controller.signal)))
          : []
        setVideos([firstPage, ...remainingPages].flatMap((page) => page.items))
        setVideoState('ready')
      })
      .catch((error) => { if (error?.name !== 'AbortError') setVideoState('error') })
    return () => controller.abort()
  }, [])

  const activeVideo = videos[videoIndex]
  const embedUrl = useMemo(() => activeVideo ? youtubeEmbedUrl(activeVideo.youtubeUrl) : null, [activeVideo])
  const locale = lang === 'es' ? 'es-ES' : lang === 'fr' ? 'fr-FR' : lang
  const formatDate = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(value))

  return (
    <div className={styles.contentSections}>
      <section className={styles.feedSection} id="noticias" aria-labelledby="news-title">
        <header className={styles.sectionHeader}>
          <div><p>{t.home.newsEyebrow}</p><h2 id="news-title">{t.home.newsTitle}</h2><span>{t.home.newsSubtitle}</span></div>
          <div className={styles.newsFilters} role="group" aria-label={t.home.newsEyebrow}>
            {([[null, t.home.newsFilterAll], ['anuncio', t.home.announcementLabel], ['evento', t.home.eventLabel]] as const).map(([category, label]) => (
              <button aria-pressed={newsCategory === category} key={label} onClick={() => setNewsCategory(category)} type="button">{label}</button>
            ))}
          </div>
        </header>

        {newsState === 'loading' && <p className={styles.stateMessage}>{t.home.newsLoading}</p>}
        {newsState === 'error' && <p className={styles.stateMessage}>{t.home.newsLoadError}</p>}
        {newsState === 'ready' && news.length === 0 && <p className={styles.stateMessage}>{t.home.newsEmpty}</p>}
        {news.length > 0 && <div className={styles.newsGrid}>
          {news.slice(0, 1).map((item) => (
            <DiscordNewsCard
              featured
              announcementLabel={t.home.announcementLabel}
              eventLabel={t.home.eventLabel}
              formattedDate={formatDate(item.publishedAt)}
              item={item}
              joinDiscordLabel={t.home.newsJoinDiscord}
              key={item.id}
              membershipNotice={t.home.newsDiscordMembershipNotice}
              readDiscordLabel={t.home.newsReadDiscord}
            />
          ))}
          <div className={styles.newsList}>
            {news.slice(1).map((item) => (
              <DiscordNewsCard
              announcementLabel={t.home.announcementLabel}
              eventLabel={t.home.eventLabel}
              formattedDate={formatDate(item.publishedAt)}
              item={item}
              joinDiscordLabel={t.home.newsJoinDiscord}
              key={item.id}
              membershipNotice={t.home.newsDiscordMembershipNotice}
              readDiscordLabel={t.home.newsReadDiscord}
            />
            ))}
          </div>
        </div>}
        {newsPages > 1 && <nav className={styles.pagination} aria-label={t.home.newsTitle}>
          <button type="button" disabled={newsPage <= 1 || newsState === 'loading'} onClick={() => setNewsPage((page) => page - 1)}>← {t.home.newsPrevious}</button>
          <span>{t.home.newsPage} {newsPage} / {newsPages}</span>
          <button type="button" disabled={newsPage >= newsPages || newsState === 'loading'} onClick={() => setNewsPage((page) => page + 1)}>{t.home.newsNext} →</button>
        </nav>}
      </section>

      <section className={styles.feedSection} id="videos" aria-labelledby="videos-title">
        <header className={styles.sectionHeader}>
          <div><p>{t.home.videosEyebrow}</p><h2 id="videos-title">{t.home.videosTitle}</h2></div>
          <span>{t.home.videosSubtitle}</span>
        </header>
        {videoState === 'loading' && <p className={styles.stateMessage}>{t.home.videosLoading}</p>}
        {videoState === 'error' && <p className={styles.stateMessage}>{t.home.videosLoadError}</p>}
        {videoState === 'ready' && !activeVideo && <p className={styles.stateMessage}>{t.home.videosEmpty}</p>}
        {activeVideo && <div className={styles.videoStage}>
          {embedUrl ? <iframe src={embedUrl} title={activeVideo.description || t.home.videosTitle} loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen /> : <a href={activeVideo.youtubeUrl} target="_blank" rel="noreferrer">{activeVideo.youtubeUrl}</a>}
          <div className={styles.videoDetails}><div><time dateTime={activeVideo.publishedAt}>{formatDate(activeVideo.publishedAt)}</time>{activeVideo.description && <p>{activeVideo.description}</p>}</div>
            <div className={styles.videoControls}><button type="button" aria-label={t.home.videoPrevious} disabled={videos.length < 2} onClick={() => setVideoIndex((index) => (index - 1 + videos.length) % videos.length)}>←</button><span>{videoIndex + 1} / {videos.length}</span><button type="button" aria-label={t.home.videoNext} disabled={videos.length < 2} onClick={() => setVideoIndex((index) => (index + 1) % videos.length)}>→</button></div>
          </div>
        </div>}
      </section>
    </div>
  )
}
