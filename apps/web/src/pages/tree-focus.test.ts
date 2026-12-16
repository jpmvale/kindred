import { describe, expect, it } from 'vitest';
import type { Person } from '@kindred/types';
import { immediateFamily, lineageOf, revealPlan } from './tree-focus';

const pessoa = (id: string, extras: Partial<Person> = {}): Person =>
  ({ id, name: id, deceased: false, relationshipType: 'FAMILY', isCentralUser: false, ...extras }) as Person;

const avô = pessoa('avô');
const pai = pessoa('pai', { fatherId: 'avô' });
const tio = pessoa('tio', { fatherId: 'avô' });
const esposa = pessoa('esposa');
const eu = pessoa('eu', {
  fatherId: 'pai',
  unions: [{ id: 'u', partnerId: 'esposa', status: 'CURRENT', partner: esposa }],
});
const filho = pessoa('filho', { fatherId: 'eu', motherId: 'esposa' });
const neto = pessoa('neto', { fatherId: 'filho' });
const irmã = pessoa('irmã', { fatherId: 'pai' });
const todos = [avô, pai, tio, esposa, eu, filho, neto, irmã];

describe('linhagem', () => {
  it('acende ascendentes, descendentes e cônjuge — e só', () => {
    expect([...lineageOf('eu', todos)].sort()).toEqual(['avô', 'esposa', 'eu', 'filho', 'neto', 'pai']);
  });

  it('a família imediata tem o papel de cada um', () => {
    const família = immediateFamily('eu', todos);
    expect(família.get('pai')).toBe('parent');
    expect(família.get('filho')).toBe('child');
    expect(família.get('esposa')).toBe('partner');
    expect(família.has('irmã')).toBe(false);
  });

  it('ninguém escolhido, ninguém aceso', () => {
    expect(immediateFamily(null, todos).size).toBe(0);
  });
});

describe('revealPlan — o mínimo a abrir para mostrar alguém', () => {
  const p = (id: string, extras: Partial<Person> = {}): Person => ({
    id,
    name: id,
    deceased: false,
    relationshipType: 'FAMILY',
    isCentralUser: false,
    createdAt: '',
    updatedAt: '',
    ...extras,
  });
  const avo = p('avo');
  const mae = p('mae', { motherId: 'avo' });
  const tia = p('tia', { motherId: 'avo' });
  const prima = p('prima', { motherId: 'tia' });
  const eu = p('eu', { isCentralUser: true, motherId: 'mae' });
  const irma = p('irma', { motherId: 'mae' });
  const estranho = p('estranho');
  const todos = [avo, mae, tia, prima, eu, irma, estranho];

  it('para uma prima, abre os pais até a avó e o lado da mãe', () => {
    expect(revealPlan('prima', todos)).toEqual({ parents: ['eu', 'mae'], sideDown: ['mae'] });
  });

  it('para uma irmã, abre os meus pais e o meu lado', () => {
    expect(revealPlan('irma', todos)).toEqual({ parents: ['eu'], sideDown: ['eu'] });
  });

  it('para a avó, só os pais no caminho', () => {
    expect(revealPlan('avo', todos)).toEqual({ parents: ['eu', 'mae'], sideDown: [] });
  });

  it('sem parentesco de sangue, devolve null', () => {
    expect(revealPlan('estranho', todos)).toBeNull();
  });
});
