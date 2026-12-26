/**
 * Datas civis (YYYY-MM-DD), sem horário nem fuso. São gravadas no Postgres como
 * DATE; o Prisma as representa como meia-noite UTC daquele dia.
 */

const CIVIL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Fuso usado para saber "que dia é hoje" para o usuário. */
export const APP_TIME_ZONE = 'America/Sao_Paulo';

export function isValidCivilDate(value: string): boolean {
  const match = CIVIL_DATE.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number) as [
    number,
    number,
    number,
    number,
  ];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function civilDateToDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function dateToCivilDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Data de hoje no fuso do app, como YYYY-MM-DD. */
export function todayCivilDate(now: Date = new Date()): string {
  // en-CA formata como YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
