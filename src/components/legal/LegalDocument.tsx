import type { ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

type LegalDocumentProps = {
  content: string
  label: string
}

function textFromChildren(children: ReactNode) {
  return Array.isArray(children) ? children.join('') : String(children ?? '')
}

export default function LegalDocument({ content, label }: LegalDocumentProps) {
  return (
    <article className="legal-document" aria-label={label}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children, ...props }) => {
            const isExternal = href?.startsWith('http://') || href?.startsWith('https://')

            return (
              <a
                {...props}
                href={href}
                rel={isExternal ? 'noopener noreferrer' : undefined}
                target={isExternal ? '_blank' : undefined}
              >
                {children}
              </a>
            )
          },
          strong: ({ children, ...props }) => {
            const isPending = textFromChildren(children).includes('[PENDENTE')

            return (
              <strong {...props} className={isPending ? 'legal-pending' : undefined}>
                {children}
              </strong>
            )
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </article>
  )
}
