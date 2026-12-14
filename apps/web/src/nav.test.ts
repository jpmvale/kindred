import { describe, expect, it } from 'vitest';
import { initials } from './nav';

describe('initials', () => {
  it('usa a primeira letra do primeiro e do último nome', () => {
    expect(initials('Ana Maria Souza')).toBe('AS');
  });

  it('com um nome só, fica uma letra', () => {
    expect(initials('ana')).toBe('A');
  });

  it('ignora espaços sobrando e devolve "?" sem nome', () => {
    expect(initials('  José   Lima ')).toBe('JL');
    expect(initials('   ')).toBe('?');
  });
});
