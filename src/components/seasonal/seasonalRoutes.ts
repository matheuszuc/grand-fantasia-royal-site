// Onde os efeitos de temporada (neve, festao) aparecem.
const ADMIN_PREFIXES = ['/admin', '/gestao']
const WORKSPACE_PREFIXES = ['/painel', '/dashboard']

function startsWithAny(pathname: string, prefixes: string[]) {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

// A gestao fica so com as cores do tema: sem neve e sem festao.
export function isAdminPath(pathname: string) {
  return startsWithAny(pathname, ADMIN_PREFIXES)
}

// No painel do jogador a neve fica mais leve para nao atrapalhar a leitura.
export function snowDensityFor(pathname: string) {
  if (isAdminPath(pathname)) return 0
  return startsWithAny(pathname, WORKSPACE_PREFIXES) ? 0.35 : 1
}
