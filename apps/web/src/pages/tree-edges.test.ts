import { describe, expect, it } from 'vitest';
import type { Edge, Node } from 'reactflow';
import type { Person } from '@kindred/types';
import { buildDisplayEdges, lineagePath, roundedPolyline, type LineageEdgeData } from './tree-edges';
import { NODE_W } from './tree-layout';

const pessoa = (id: string, extras: Partial<Person> = {}): Person =>
  ({ id, name: id, deceased: false, relationshipType: 'FAMILY', isCentralUser: false, ...extras }) as Person;

const nó = (id: string, x: number, y: number, stackRow = 0): Node => ({
  id,
  type: 'person',
  position: { x, y },
  data: { stackRow },
});

const união = (a: string, b: string): Edge => ({
  id: `eu-${a}${b}`,
  source: a,
  target: b,
  style: {},
});

describe('buildDisplayEdges', () => {
  const pai = pessoa('pai');
  const mãe = pessoa('mãe');
  const filhos = ['a', 'b', 'c'].map((id) => pessoa(id, { fatherId: 'pai', motherId: 'mãe' }));
  const nós = [nó('mãe', 0, 0), nó('pai', 232, 0), nó('a', -116, 148), nó('b', 116, 148), nó('c', 348, 148)];

  it('desenha uma linha por filho, saindo do meio do casal — e não uma por pai', () => {
    const linhas = buildDisplayEdges(nós, [pai, mãe, ...filhos], [união('mãe', 'pai')]).filter(
      (e) => e.type === 'lineage',
    );
    expect(linhas).toHaveLength(3);
    for (const linha of linhas) {
      const data = linha.data as LineageEdgeData;
      expect(linha.source).toBe('mãe');
      expect(data.parentIds).toEqual(['mãe', 'pai']);
      expect(data.originOffsetX).toBe(116);
      expect(data.fromMiddle).toBe(true);
    }
  });

  it('pais sem união cadastrada ganham uma linha simples entre os dois, e a descida nasce dela', () => {
    const linhas = buildDisplayEdges(nós, [pai, mãe, filhos[0]], []);
    const linha = linhas.find((e) => e.type === 'lineage')!;
    expect((linha.data as LineageEdgeData).fromMiddle).toBe(true);
    const casal = linhas.filter((e) => e.type === 'union');
    expect(casal).toHaveLength(1);
    expect(casal[0].data).toEqual({ ended: false, implicit: true });
  });

  it('dois casais vizinhos cujos barramentos se cruzam descem em alturas diferentes', () => {
    // Casal A em cima de x=0..232, com um filho longe à direita; casal B no meio, com filho embaixo.
    const pessoas = [
      { ...pai, id: 'pa' }, { ...mãe, id: 'ma' }, { ...pai, id: 'pb' }, { ...mãe, id: 'mb' },
      { ...filhos[0], id: 'fa', fatherId: 'pa', motherId: 'ma' },
      { ...filhos[0], id: 'fb', fatherId: 'pb', motherId: 'mb' },
    ];
    const posições = [
      nó('ma', 0, 0), nó('pa', NODE_W + 22, 0), nó('mb', (NODE_W + 22) * 2, 0), nó('pb', (NODE_W + 22) * 3, 0),
      nó('fa', (NODE_W + 22) * 4, 148), nó('fb', (NODE_W + 22) * 2.5, 148),
    ];
    const linhas = buildDisplayEdges(posições, pessoas, []).filter((e) => e.type === 'lineage');
    const altura = (id: string) => (linhas.find((e) => e.target === id)!.data as LineageEdgeData).busDrop;
    expect(altura('fa')).not.toBe(altura('fb'));
  });

  it('pai e mãe longe um do outro: uma linha de cada', () => {
    const longe = [nó('mãe', 0, 0), nó('pai', NODE_W * 4, 0), nó('a', 0, 148)];
    const linhas = buildDisplayEdges(longe, [pai, mãe, filhos[0]], []);
    expect(linhas.map((e) => e.source).sort()).toEqual(['mãe', 'pai']);
  });

  it('com um pai só visível, a linha sai dele', () => {
    const [linha] = buildDisplayEdges([nó('pai', 0, 0), nó('a', 0, 148)], [pai, filhos[0]], []);
    expect(linha.source).toBe('pai');
    expect((linha.data as LineageEdgeData).couple).toBe(false);
  });

  it('repassa a fileira da pilha para a linha saber desviar', () => {
    const empilhado = [...nós.slice(0, 2), nó('a', 0, 148 + 110, 1)];
    const [linha] = buildDisplayEdges(empilhado, [pai, mãe, filhos[0]], []);
    expect((linha.data as LineageEdgeData).stackRow).toBe(1);
  });

  it('as uniões passam adiante, marcando a desfeita', () => {
    const desfeita: Edge = { ...união('mãe', 'pai'), style: { strokeDasharray: '6 5' } };
    const [linha] = buildDisplayEdges(nós, [pai, mãe], [desfeita]);
    expect(linha.type).toBe('union');
    expect(linha.data).toEqual({ ended: true });
  });
});

describe('caminho da linha', () => {
  it('em linha reta quando o filho está embaixo do ponto de saída', () => {
    expect(lineagePath(10, 0, 30, 10, 80)).toBe('M 10 0 L 10 80');
  });

  it('desce, corre no barramento e desce de novo', () => {
    const d = lineagePath(0, 0, 30, 100, 80);
    expect(d.startsWith('M 0 0 L 0 20 Q 0 30 10 30')).toBe(true);
    expect(d.endsWith('L 100 80')).toBe(true);
  });

  it('quem está embaixo na pilha entra pelo vão ao lado da coluna', () => {
    const d = lineagePath(0, 0, 30, 200, 260, { x: 84, jogY: 243 });
    expect(d).toContain('Q 84 30');
    expect(d).toContain('Q 84 243');
    expect(d.endsWith('L 200 260')).toBe(true);
  });

  it('o canto nunca passa da metade do trecho', () => {
    expect(roundedPolyline([{ x: 0, y: 0 }, { x: 0, y: 4 }, { x: 50, y: 4 }], 10)).toBe(
      'M 0 0 L 0 2 Q 0 4 2 4 L 50 4',
    );
  });
});
