import { describe, expect, it } from 'vitest';

import { civilDateToDate } from '../src/lib/civil-date.js';
import {
  daysInStock,
  idlePieces,
  lowCategories,
  minimumForCategory,
  pieceStockAlerts,
} from '../src/modules/alerts/alert-rules.js';
import type { PieceRecord } from '../src/modules/pieces/pieces.repository.js';

let sequence = 0;

function piece(overrides: Partial<PieceRecord> = {}): PieceRecord {
  sequence += 1;
  return {
    id: `piece-${sequence}`,
    storeId: 'store',
    categoryId: 'vestidos',
    brandId: 'brand',
    code: `QE-${String(sequence).padStart(4, '0')}`,
    name: `Peça ${sequence}`,
    size: null,
    photoUrl: null,
    condition: 'good',
    style: 'casual',
    acquisitionPriceCents: 1000,
    acquisitionPlace: null,
    acquisitionDate: civilDateToDate('2026-12-01'),
    collection: null,
    notes: null,
    quantity: 1,
    status: 'available',
    suggestedPriceCents: 1400,
    finalPriceCents: 1400,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

const acquired = (date: string) => civilDateToDate(date);

const settings = {
  idleDays: 60,
  idlePieceAlerts: true,
  lowStockAlerts: true,
  defaultMinimum: 2,
};

const categories = [
  { id: 'vestidos', name: 'Vestidos' },
  { id: 'calcas', name: 'Calças' },
  { id: 'casacos', name: 'Casacos' },
  { id: 'bolsas', name: 'Bolsas' },
];

describe('daysInStock', () => {
  it.each([
    ['2026-12-19', '2026-12-19', 0],
    ['2026-12-18', '2026-12-19', 1],
    ['2026-10-20', '2026-12-19', 60],
    ['2026-10-19', '2026-12-19', 61],
    ['2025-12-19', '2026-12-19', 365],
    ['2026-02-28', '2026-03-01', 1],
    // 2028 é bissexto: passa pelo dia 29 de fevereiro.
    ['2028-02-28', '2028-03-01', 2],
    ['2027-12-31', '2028-01-01', 1],
  ])('de %s até %s: %i dias', (from, today, days) => {
    expect(daysInStock(acquired(from), today)).toBe(days);
  });

  it('não conta aquisição no futuro nem hoje inválido', () => {
    expect(daysInStock(acquired('2026-12-20'), '2026-12-19')).toBeNull();
    expect(daysInStock(acquired('2026-12-01'), '2026-02-30')).toBeNull();
  });
});

describe('idlePieces (RF08)', () => {
  const today = '2026-12-19';

  it('alerta só depois de passar do limite', () => {
    const atLimit = piece({ acquisitionDate: acquired('2026-10-20') });
    const over = piece({ acquisitionDate: acquired('2026-10-19') });

    const alerts = idlePieces([atLimit, over], settings, today);

    expect(alerts).toEqual([
      {
        piece: over,
        daysInStock: 61,
        limit: 60,
        suggestClearance: true,
      },
    ]);
  });

  it('usa o limite configurado', () => {
    const recent = piece({ acquisitionDate: acquired('2026-12-10') });

    expect(
      idlePieces([recent], { ...settings, idleDays: 8 }, today),
    ).toHaveLength(1);
    expect(
      idlePieces([recent], { ...settings, idleDays: 9 }, today),
    ).toHaveLength(0);
  });

  it('ignora peças vendidas e sem saldo', () => {
    const old = acquired('2025-01-01');

    const alerts = idlePieces(
      [
        piece({ acquisitionDate: old, status: 'sold' }),
        piece({ acquisitionDate: old, quantity: 0 }),
      ],
      settings,
      today,
    );

    expect(alerts).toEqual([]);
  });

  it('não sugere liquidação para peça que já está em liquidação', () => {
    const old = acquired('2025-01-01');
    const [reserved, clearance] = [
      piece({ acquisitionDate: old, status: 'reserved' }),
      piece({ acquisitionDate: old, status: 'clearance' }),
    ];

    const alerts = idlePieces([reserved, clearance], settings, today);

    expect(
      alerts.map((alert) => [alert.piece.status, alert.suggestClearance]),
    ).toEqual([
      ['reserved', true],
      ['clearance', false],
    ]);
  });

  it('ordena das mais antigas para as mais novas', () => {
    const middle = piece({ acquisitionDate: acquired('2026-06-01') });
    const oldest = piece({ acquisitionDate: acquired('2025-06-01') });
    const newest = piece({ acquisitionDate: acquired('2026-09-01') });

    const alerts = idlePieces([middle, oldest, newest], settings, today);

    expect(alerts.map((alert) => alert.piece.id)).toEqual([
      oldest.id,
      middle.id,
      newest.id,
    ]);
  });

  it('não alerta com o aviso desligado', () => {
    const old = piece({ acquisitionDate: acquired('2025-01-01') });

    expect(
      idlePieces([old], { ...settings, idlePieceAlerts: false }, today),
    ).toEqual([]);
  });
});

describe('minimumForCategory', () => {
  it('usa o mínimo da loja, depois o inicial do app, depois o padrão', () => {
    const overrides = new Map([['calcas', 7]]);

    expect(minimumForCategory(categories[1]!, overrides, settings)).toEqual({
      minimum: 7,
      source: 'store',
    });
    expect(minimumForCategory(categories[2]!, overrides, settings)).toEqual({
      minimum: 1,
      source: 'initial',
    });
    expect(
      minimumForCategory(categories[3]!, overrides, {
        defaultMinimum: 4,
      }),
    ).toEqual({ minimum: 4, source: 'default' });
  });

  it('reconhece a categoria inicial sem depender de acentos', () => {
    expect(
      minimumForCategory({ id: 'x', name: ' calcas ' }, new Map(), settings),
    ).toEqual({ minimum: 3, source: 'initial' });
  });
});

describe('lowCategories (RF09)', () => {
  it('soma as unidades não vendidas de cada categoria', () => {
    const alerts = lowCategories(
      [
        piece({ categoryId: 'calcas', quantity: 1 }),
        piece({ categoryId: 'calcas', quantity: 1, status: 'reserved' }),
        piece({ categoryId: 'calcas', quantity: 5, status: 'sold' }),
        piece({ categoryId: 'vestidos', quantity: 2 }),
        piece({ categoryId: 'casacos', quantity: 1, status: 'clearance' }),
        piece({ categoryId: 'bolsas', quantity: 3 }),
      ],
      categories,
      new Map(),
      settings,
    );

    // Calças: 2 de 3. Vestidos (2 de 2), Casacos (1 de 1) e Bolsas (3 de 2) estão ok.
    expect(alerts).toEqual([
      {
        categoryId: 'calcas',
        name: 'Calças',
        quantity: 2,
        minimum: 3,
        missing: 1,
      },
    ]);
  });

  it('categoria sem peças fica abaixo do mínimo, mais distantes primeiro', () => {
    const alerts = lowCategories([], categories, new Map(), settings);

    expect(alerts.map((alert) => [alert.name, alert.missing])).toEqual([
      ['Calças', 3],
      ['Bolsas', 2],
      ['Vestidos', 2],
      ['Casacos', 1],
    ]);
  });

  it('mínimo zero nunca alerta', () => {
    const alerts = lowCategories(
      [],
      categories,
      new Map(categories.map((category) => [category.id, 0])),
      settings,
    );

    expect(alerts).toEqual([]);
  });

  it('não alerta com o aviso desligado', () => {
    expect(
      lowCategories([], categories, new Map(), {
        ...settings,
        lowStockAlerts: false,
      }),
    ).toEqual([]);
  });
});

describe('pieceStockAlerts', () => {
  it('marca esgotadas e com estoque baixo, como os filtros do app', () => {
    const exhausted = piece({ categoryId: 'calcas', quantity: 0 });
    const low = piece({ categoryId: 'calcas', quantity: 3 });
    const ok = piece({ categoryId: 'calcas', quantity: 4 });
    const sold = piece({ categoryId: 'calcas', quantity: 0, status: 'sold' });
    const orphan = piece({ categoryId: 'apagada', quantity: 2 });

    const alerts = pieceStockAlerts(
      [exhausted, low, ok, sold, orphan],
      categories,
      new Map(),
      settings,
    );

    expect(
      alerts.map((alert) => [alert.piece.id, alert.alert, alert.minimum]),
    ).toEqual([
      [exhausted.id, 'exhausted', 3],
      [low.id, 'low', 3],
      [orphan.id, 'low', 2],
    ]);
  });
});
