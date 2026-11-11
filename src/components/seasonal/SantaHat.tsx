// Gorro de Papai Noel em SVG, posicionado pelo CSS de quem usa (className).
export default function SantaHat({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} focusable="false" viewBox="0 0 120 100">
      <defs>
        <linearGradient id="gfr-hat-red" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#ff4a5e" />
          <stop offset=".55" stopColor="#c8102e" />
          <stop offset="1" stopColor="#7a0a1c" />
        </linearGradient>
      </defs>
      <path d="M18 74 C26 40 52 14 86 10 C100 9 108 18 104 30 C96 26 86 28 80 36 C76 48 82 62 92 72 Z" fill="url(#gfr-hat-red)" />
      <path d="M86 10 C100 9 108 18 104 30 C98 27 92 27 88 30 C92 22 92 15 86 10 Z" fill="#000" opacity=".18" />
      <rect fill="#f6fbff" height="22" rx="11" transform="rotate(-6 56 78)" width="92" x="10" y="66" />
      <rect fill="#cfe6f2" height="6" opacity=".7" rx="3" transform="rotate(-6 56 86)" width="84" x="14" y="82" />
      <circle cx="104" cy="34" fill="#f6fbff" r="12" />
      <circle cx="100" cy="30" fill="#fff" opacity=".9" r="4" />
    </svg>
  )
}
