// Curingas do LIKE/ILIKE digitados pelo usuario sao tratados como texto literal.
// A barra invertida (escape padrao do PostgreSQL) tambem e escapada, senao "\%"
// digitado voltaria a funcionar como curinga.
export function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (char) => "\\" + char);
}
