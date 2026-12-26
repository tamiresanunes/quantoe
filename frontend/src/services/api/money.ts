/** O app trabalha em reais; a API, em centavos inteiros. */
export function toCents(reais: number): number {
  return Math.round(reais * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}
