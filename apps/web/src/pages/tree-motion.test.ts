import { describe, expect, it } from 'vitest';
import type { Node } from 'reactflow';
import { easeOutCubic, frameAt, isStill, startBoxes } from './tree-motion';

const pessoa = (id: string, x: number, y: number): Node => ({ id, type: 'person', position: { x, y }, data: {} });
const caixa = (id: string, x: number, y: number, width: number, height: number): Node => ({
  id,
  type: 'familyGroup',
  position: { x, y },
  style: { width, height },
  data: {},
});

describe('movimento da árvore', () => {
  it('quem já estava parte de onde estava; quem é novo parte do card que foi expandido', () => {
    const antes = new Map([
      ['eu', { x: 100, y: 100 }],
      ['irmã', { x: 300, y: 100 }],
    ]);
    const destino = [pessoa('eu', 0, 100), pessoa('irmã', 232, 100), pessoa('pai', 116, -48)];
    const começo = startBoxes(destino, antes, 'eu');
    expect(começo.get('irmã')).toEqual({ x: 300, y: 100 });
    expect(começo.get('pai')).toEqual({ x: 100, y: 100 });
  });

  it('sem card de origem, o novo nasce no lugar', () => {
    const começo = startBoxes([pessoa('pai', 116, -48)], new Map(), null);
    expect(começo.get('pai')).toMatchObject({ x: 116, y: -48 });
  });

  it('contorno de família novo nasce no lugar, mesmo com origem', () => {
    const antes = new Map([['eu', { x: 0, y: 0 }]]);
    const começo = startBoxes([caixa('g', 50, 50, 400, 100)], antes, 'eu');
    expect(começo.get('g')).toEqual({ x: 50, y: 50, width: 400, height: 100 });
  });

  it('o quadro do meio fica no meio — posição e tamanho', () => {
    const destino = [pessoa('a', 100, 0), caixa('g', 0, 0, 200, 100)];
    const começo = new Map([
      ['a', { x: 0, y: 0 }],
      ['g', { x: 0, y: 0, width: 100, height: 100 }],
    ]);
    const [a, g] = frameAt(destino, começo, 0.5);
    expect(a.position).toEqual({ x: 50, y: 0 });
    expect(g.style).toMatchObject({ width: 150, height: 100 });
  });

  it('nada mudou de lugar: não anima', () => {
    const destino = [pessoa('a', 10, 10)];
    expect(isStill(destino, new Map([['a', { x: 10, y: 10 }]]))).toBe(true);
    expect(isStill(destino, new Map([['a', { x: 0, y: 10 }]]))).toBe(false);
  });

  it('a curva começa em 0, termina em 1 e não passa do ponto', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(2)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
  });
});
