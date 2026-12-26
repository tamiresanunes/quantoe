/** Remove espaços extras nas pontas e entre palavras. */
export function collapseSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Chave de comparação de nomes: sem acentos, sem espaços extras e em minúsculas.
 * "  Acessórios " e "acessorios" geram a mesma chave.
 */
export function normalizeName(value: string): string {
  return collapseSpaces(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR');
}

/** Código de erro de violação de unicidade do Prisma. */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'P2002'
  );
}

/** Código de erro do Prisma quando uma chave estrangeira impede a operação. */
export function isForeignKeyViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    ['P2003', 'P2014'].includes(String((error as { code: unknown }).code))
  );
}

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
