// Payload 3.94.2 serializa o atributo booleano como HttpOnly=true.
export function hasHttpOnlyAttribute(cookie: unknown): boolean {
  if (typeof cookie !== 'string') return false;
  return cookie
    .split(';')
    .slice(1)
    .some((attribute) => /^httponly(?:=true)?$/i.test(attribute.trim()));
}
