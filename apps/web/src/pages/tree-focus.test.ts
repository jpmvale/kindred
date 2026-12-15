import { describe, expect, it } from 'vitest';
import type { Person } from '@kindred/types';
import { immediateFamily, lineageOf } from './tree-focus';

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
