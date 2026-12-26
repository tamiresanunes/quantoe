// Municípios da API de Localidades do IBGE, a mesma lista usada pelo app
// (frontend/src/features/stores/municipalities.json).
import municipalities from '../data/municipalities.json' with { type: 'json' };

const citiesByState = municipalities as Record<string, string[]>;

export const BRAZIL_STATES = Object.keys(citiesByState).sort();

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const lookup = new Map(
  Object.entries(citiesByState).map(([state, cities]) => [
    state,
    new Map(cities.map((city) => [normalize(city), city])),
  ]),
);

export function isBrazilState(value: string): boolean {
  return lookup.has(value);
}

/**
 * Devolve o nome oficial do município (com acentos e maiúsculas do IBGE)
 * ou `null` se a cidade não pertence ao estado.
 */
export function findCity(state: string, city: string): string | null {
  return lookup.get(state)?.get(normalize(city)) ?? null;
}
