import { describe, expect, it } from 'vitest';
import type { Node, Edge } from 'reactflow';
import type { Person, PersonUnion, UnionStatus } from '@kindred/types';
import {
  bloodRelatives,
  computeLayout,
  FAMILY_GAP,
  NODE_H,
  NODE_W,
  STACK_ROW_H,
  planStacks,
  sideDownReach,
  viewportTarget,
  type NodeData,
} from './tree-layout';

// ─── Cenário ──────────────────────────────────────────────────────────────────

/** O passo horizontal do layout: é a distância esperada entre um par e o outro. */
const PASSO = NODE_W + 36;

/** A distância entre duas gerações (altura do card + o `ranksep` do dagre). */
const LINHA = NODE_H + 72;

function pessoa(id: string, extras: Partial<Person> = {}): Person {
  return {
    id,
    name: id,
    deceased: false,
    relationshipType: 'FAMILY',
    isCentralUser: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...extras,
  };
}

/**
 * Cria a união dos dois lados, como a API faz: cada pessoa recebe uma cópia com
 * o par já resolvido. O `partner` não é usado pelo layout, mas o tipo pede.
 */
function casar(a: Person, b: Person, id: string, status: UnionStatus = 'CURRENT') {
  const lado = (partner: Person): PersonUnion => ({
    id,
    status,
    partnerId: partner.id,
    partner,
  });
  a.unions = [...(a.unions ?? []), lado(b)];
  b.unions = [...(b.unions ?? []), lado(a)];
}

function layout(
  people: Person[],
  opcoes: { soSangue?: boolean; paisAbertos?: string[]; ladosAbertos?: string[] } = {},
) {
  return computeLayout({
    people,
    expandedParents: new Set(opcoes.paisAbertos ?? []),
    expandedSideDown: new Set(opcoes.ladosAbertos ?? []),
    includeSiblings: true,
    bloodOnly: opcoes.soSangue ?? false,
    onToggleParents: () => {},
    onToggleSideDown: () => {},
  });
}

function nó(nodes: Node[], id: string) {
  const encontrado = nodes.find((n) => n.id === id);
  if (!encontrado) throw new Error(`nó "${id}" não está na árvore`);
  return encontrado;
}

function dados(node: Node) {
  return node.data as NodeData;
}

function uniões(edges: Edge[]) {
  return edges.filter((e) => e.id.startsWith('eu-'));
}

/** Eu, minha esposa e a filha dos dois — o mínimo para haver um casal. */
function família() {
  const eu = pessoa('eu', { isCentralUser: true, sex: 'MALE' });
  const fernanda = pessoa('fernanda', { sex: 'FEMALE' });
  const filha = pessoa('filha', { sex: 'FEMALE', fatherId: 'eu', motherId: 'fernanda' });
  casar(eu, fernanda, 'u1');
  return { eu, fernanda, filha, todos: [eu, fernanda, filha] };
}

// ─── Testes ───────────────────────────────────────────────────────────────────

describe('computeLayout — casais', () => {
  it('traz o cônjuge para a árvore mesmo sem laço de sangue', () => {
    const { todos } = família();
    const { nodes } = layout(todos);

    expect(nodes.map((n) => n.id).sort()).toEqual(['eu', 'fernanda', 'filha']);
  });

  it('encosta o cônjuge no par: mesma altura, um passo de distância', () => {
    const { todos } = família();
    const { nodes } = layout(todos);

    const eu = nó(nodes, 'eu');
    const fernanda = nó(nodes, 'fernanda');

    expect(fernanda.position.y).toBe(eu.position.y);
    expect(Math.abs(fernanda.position.x - eu.position.x)).toBe(PASSO);
  });

  it('liga o casal por uma aresta que sai de quem está à esquerda', () => {
    const { todos } = família();
    const { nodes, edges } = layout(todos);

    const uniãoEdges = uniões(edges);
    expect(uniãoEdges).toHaveLength(1);

    const [aresta] = uniãoEdges;
    const esquerda = nó(nodes, aresta.source).position.x;
    const direita = nó(nodes, aresta.target).position.x;

    expect(esquerda).toBeLessThan(direita);
    expect(aresta.sourceHandle).toBe('spouse-right');
    expect(aresta.targetHandle).toBe('spouse-left');
    expect(aresta.style?.strokeDasharray).toBeUndefined();
  });

  it('desenha a união desfeita tracejada', () => {
    const eu = pessoa('eu', { isCentralUser: true });
    const ana = pessoa('ana');
    casar(eu, ana, 'u1', 'ENDED');

    const { edges } = layout([eu, ana]);
    const [aresta] = uniões(edges);

    expect(aresta.style?.strokeDasharray).toBeTruthy();
  });

  it('some com cônjuges e uniões com "Só parentes de sangue" ligado', () => {
    const { todos } = família();
    const { nodes, edges } = layout(todos, { soSangue: true });

    expect(nodes.map((n) => n.id).sort()).toEqual(['eu', 'filha']);
    expect(uniões(edges)).toHaveLength(0);
  });

  it('desce a linha do cônjuge até o filho do casal', () => {
    const { todos } = família();
    const { edges } = layout(todos);

    expect(edges.some((e) => e.id === 'em-fernanda-filha')).toBe(true);
    expect(edges.some((e) => e.id === 'ef-eu-filha')).toBe(true);
  });

  it('não traz a família do cônjuge sem pedir, mas oferece o botão', () => {
    const { eu, fernanda, filha } = família();
    const sogro = pessoa('sogro');
    fernanda.fatherId = 'sogro';

    const { nodes } = layout([eu, fernanda, filha, sogro]);

    expect(nodes.some((n) => n.id === 'sogro')).toBe(false);
    expect(dados(nó(nodes, 'fernanda')).hasParents).toBe(true);
  });

  it('põe a ex do outro lado, com o par no meio, em vez de empilhar', () => {
    const { eu, fernanda, filha } = família();
    const ana = pessoa('ana');
    casar(eu, ana, 'u2', 'ENDED');

    const { nodes, edges } = layout([eu, fernanda, filha, ana]);

    const x = (id: string) => nó(nodes, id).position.x;
    // Empilhadas do mesmo lado, a linha da ex atravessaria o card da atual.
    expect(Math.abs(x('fernanda') - x('eu'))).toBe(PASSO);
    expect(Math.abs(x('ana') - x('eu'))).toBe(PASSO);
    expect(Math.sign(x('fernanda') - x('eu'))).toBe(-Math.sign(x('ana') - x('eu')));
    expect(uniões(edges)).toHaveLength(2);
  });

  it('não duplica nó quando os dois cônjuges já são da família', () => {
    const avô = pessoa('avô');
    const pai = pessoa('pai', { fatherId: 'avô' });
    const tio = pessoa('tio', { fatherId: 'avô' });
    const eu = pessoa('eu', { isCentralUser: true, fatherId: 'pai' });
    const prima = pessoa('prima', { fatherId: 'tio' });
    casar(eu, prima, 'u1');

    const { nodes, edges } = layout([avô, pai, tio, eu, prima], { paisAbertos: ['eu', 'pai'] });

    expect(nodes.filter((n) => n.id === 'prima')).toHaveLength(1);
    expect(uniões(edges)).toHaveLength(1);
  });

  it('mantém o casal encostado mesmo com a família do cônjuge aberta', () => {
    const { eu, fernanda, filha } = família();
    const sogro = pessoa('sogro');
    fernanda.fatherId = 'sogro';

    const { nodes } = layout([eu, fernanda, filha, sogro], { paisAbertos: ['fernanda'] });

    const x = (id: string) => nó(nodes, id).position.x;
    expect(Math.abs(x('fernanda') - x('eu'))).toBe(PASSO);
  });

  it('não afasta ninguém quando não há união nenhuma', () => {
    const pai = pessoa('pai');
    const eu = pessoa('eu', { isCentralUser: true, fatherId: 'pai' });
    const irmã = pessoa('irmã', { fatherId: 'pai' });

    const semUniões = layout([pai, eu, irmã], { paisAbertos: ['eu'] });
    const comFiltroDesligado = layout([pai, eu, irmã], { paisAbertos: ['eu'], soSangue: true });

    expect(semUniões.nodes.map((n) => n.position)).toEqual(
      comFiltroDesligado.nodes.map((n) => n.position),
    );
  });
});

describe('computeLayout — a família do cônjuge (BL-13)', () => {
  /** Eu e a Fernanda; o pai e o irmão dela estão cadastrados mas fora da árvore. */
  function comSogro() {
    const { eu, fernanda, filha } = família();
    const sogro = pessoa('sogro', { sex: 'MALE' });
    const sogra = pessoa('sogra', { sex: 'FEMALE' });
    const cunhado = pessoa('cunhado', { fatherId: 'sogro', motherId: 'sogra' });
    fernanda.fatherId = 'sogro';
    fernanda.motherId = 'sogra';
    casar(sogro, sogra, 'u-sogros');
    return { eu, fernanda, filha, sogro, sogra, cunhado };
  }

  it('põe o sogro uma geração acima do cônjuge, e não no topo da árvore', () => {
    const { eu, fernanda, filha, sogro, sogra, cunhado } = comSogro();
    const { nodes } = layout([eu, fernanda, filha, sogro, sogra, cunhado], {
      paisAbertos: ['fernanda'],
    });

    const y = (id: string) => nó(nodes, id).position.y;
    // Sem o grupo andar junto, o sogro ficaria pendurado no rank 0 do dagre —
    // uma geração acima de todo mundo, inclusive dos avós do lado de sangue.
    expect(y('fernanda') - y('sogro')).toBe(LINHA);
    expect(y('fernanda')).toBe(y('eu'));
    expect(y('filha') - y('fernanda')).toBe(LINHA);
  });

  it('mantém o sogro em cima do cônjuge, não em cima do par de sangue', () => {
    const { eu, fernanda, filha, sogro, sogra, cunhado } = comSogro();
    const { nodes } = layout([eu, fernanda, filha, sogro, sogra, cunhado], {
      paisAbertos: ['fernanda'],
    });

    const x = (id: string) => nó(nodes, id).position.x;
    // O grupo de afinidade se desloca inteiro com o cônjuge: os sogros ficam
    // sobre ela, do lado dela, e não sobre o Miguel.
    const centroDosSogros = (x('sogro') + x('sogra')) / 2;
    expect(Math.abs(centroDosSogros - x('fernanda'))).toBeLessThan(PASSO);
    expect(Math.abs(centroDosSogros - x('eu'))).toBeGreaterThan(
      Math.abs(centroDosSogros - x('fernanda')),
    );
  });

  it('traz o cunhado quando o lado do cônjuge é aberto', () => {
    const { eu, fernanda, filha, sogro, sogra, cunhado } = comSogro();
    const pessoas = [eu, fernanda, filha, sogro, sogra, cunhado];

    const fechado = layout(pessoas, { paisAbertos: ['fernanda'] });
    expect(fechado.nodes.some((n) => n.id === 'cunhado')).toBe(false);

    const { nodes } = layout(pessoas, {
      paisAbertos: ['fernanda'],
      ladosAbertos: ['fernanda'],
    });
    expect(nodes.some((n) => n.id === 'cunhado')).toBe(true);
    expect(nó(nodes, 'cunhado').position.y).toBe(nó(nodes, 'fernanda').position.y);
  });

  it('desenha a união dos sogros sem desmanchar o grupo', () => {
    const { eu, fernanda, filha, sogro, sogra, cunhado } = comSogro();
    const { nodes, edges } = layout([eu, fernanda, filha, sogro, sogra, cunhado], {
      paisAbertos: ['fernanda'],
    });

    expect(uniões(edges)).toHaveLength(2);
    expect(nó(nodes, 'sogro').position.y).toBe(nó(nodes, 'sogra').position.y);
  });

  it('não deixa dois nós se sobreporem em nenhuma geração', () => {
    const { eu, fernanda, filha, sogro, sogra, cunhado } = comSogro();
    const ana = pessoa('ana');
    casar(eu, ana, 'u-ex', 'ENDED');

    const { nodes } = layout([eu, fernanda, filha, sogro, sogra, cunhado, ana], {
      paisAbertos: ['fernanda'],
      ladosAbertos: ['fernanda'],
    });

    const porLinha = new Map<number, number[]>();
    for (const n of nodes) {
      if (!porLinha.has(n.position.y)) porLinha.set(n.position.y, []);
      porLinha.get(n.position.y)!.push(n.position.x);
    }
    for (const xs of porLinha.values()) {
      const ordenados = [...xs].sort((a, b) => a - b);
      for (let i = 1; i < ordenados.length; i++) {
        expect(ordenados[i] - ordenados[i - 1]).toBeGreaterThanOrEqual(PASSO);
      }
    }
  });
});

describe('"Só parentes de sangue"', () => {
  /**
   * Avós maternos com duas filhas: a mãe e a tia. A tia casou com o Rui, e o
   * primo é filho dos dois; o primo casou com a Bia. O pai teve a meia-irmã com
   * a Carla. Eu sou casado com a Fernanda e temos uma filha.
   */
  function família() {
    const avô = pessoa('avô', { sex: 'MALE' });
    const avó = pessoa('avó', { sex: 'FEMALE' });
    const pai = pessoa('pai', { sex: 'MALE' });
    const mãe = pessoa('mãe', { sex: 'FEMALE', fatherId: 'avô', motherId: 'avó' });
    const tia = pessoa('tia', { sex: 'FEMALE', fatherId: 'avô', motherId: 'avó' });
    const rui = pessoa('rui', { sex: 'MALE' });
    const paiDoRui = pessoa('paiDoRui', { sex: 'MALE' });
    rui.fatherId = 'paiDoRui';
    const primo = pessoa('primo', { sex: 'MALE', fatherId: 'rui', motherId: 'tia' });
    const bia = pessoa('bia', { sex: 'FEMALE' });
    const carla = pessoa('carla', { sex: 'FEMALE' });
    const meiaIrmã = pessoa('meiaIrmã', { sex: 'FEMALE', fatherId: 'pai', motherId: 'carla' });
    const eu = pessoa('eu', { isCentralUser: true, sex: 'MALE', fatherId: 'pai', motherId: 'mãe' });
    const fernanda = pessoa('fernanda', { sex: 'FEMALE' });
    const filha = pessoa('filha', { fatherId: 'eu', motherId: 'fernanda' });
    casar(tia, rui, 'u-tia');
    casar(primo, bia, 'u-primo');
    casar(eu, fernanda, 'u-eu');
    casar(pai, mãe, 'u-pais');
    casar(pai, carla, 'u-carla', 'ENDED');
    return [avô, avó, pai, mãe, tia, rui, paiDoRui, primo, bia, carla, meiaIrmã, eu, fernanda, filha];
  }

  const tudoAberto = { paisAbertos: ['eu', 'mãe', 'primo', 'meiaIrmã', 'rui'], ladosAbertos: ['mãe'] };

  it('separa quem é de sangue de quem entrou por casamento', () => {
    const sangue = bloodRelatives(família())!;

    expect([...sangue].sort()).toEqual(['avó', 'avô', 'eu', 'filha', 'meiaIrmã', 'mãe', 'pai', 'primo', 'tia'].sort());
  });

  it('sem pessoa central não filtra ninguém', () => {
    expect(bloodRelatives([pessoa('a'), pessoa('b')])).toBeNull();
  });

  it('desligado, a árvore mostra os agregados', () => {
    const ids = layout(família(), tudoAberto).nodes.map((n) => n.id);

    expect(ids).toEqual(expect.arrayContaining(['rui', 'bia', 'carla', 'fernanda', 'paiDoRui']));
  });

  it('ligado, tira marido de tia, esposa de primo, a mãe da meia-irmã e o cônjuge', () => {
    const { nodes, edges } = layout(família(), { ...tudoAberto, soSangue: true });
    const ids = nodes.map((n) => n.id).sort();

    expect(ids).toEqual(['avó', 'avô', 'eu', 'filha', 'meiaIrmã', 'mãe', 'pai', 'primo', 'tia'].sort());
    // A união dos meus pais é entre dois de sangue (os dois são meus ascendentes): fica.
    expect(uniões(edges).map((e) => e.id)).toEqual(['eu-u-pais']);
  });

  it('ligado, o botão de pais não conta o pai que não é de sangue', () => {
    const { nodes } = layout(família(), { paisAbertos: ['eu', 'mãe'], ladosAbertos: ['mãe'], soSangue: true });

    // O primo tem pai (Rui) e mãe (a tia) cadastrados; a tia já está desenhada e o Rui não conta.
    expect(dados(nó(nodes, 'primo')).hiddenParentsCount).toBe(0);
  });
});

describe('computeLayout — agrupamento de famílias', () => {
  /** Avô com dois filhos (tio1, tio2), cada um com dois filhos — dois grupos de primos. */
  function tios() {
    const avô = pessoa('avô');
    const pai = pessoa('pai', { fatherId: 'avô' });
    const tio1 = pessoa('tio1', { fatherId: 'avô' });
    const tio2 = pessoa('tio2', { fatherId: 'avô' });
    const eu = pessoa('eu', { isCentralUser: true, fatherId: 'pai' });
    const primo1a = pessoa('primo1a', { fatherId: 'tio1' });
    const primo1b = pessoa('primo1b', { fatherId: 'tio1' });
    const primo2a = pessoa('primo2a', { fatherId: 'tio2' });
    const primo2b = pessoa('primo2b', { fatherId: 'tio2' });
    return { todos: [avô, pai, tio1, tio2, eu, primo1a, primo1b, primo2a, primo2b] };
  }

  it('afasta famílias diferentes por FAMILY_GAP, mantendo PASSO dentro da mesma família', () => {
    const { todos } = tios();
    const { nodes } = layout(todos, { paisAbertos: ['eu', 'pai'], ladosAbertos: ['eu'] });

    const x = (id: string) => nó(nodes, id).position.x;

    // Primos filhos do mesmo tio: mesma família, PASSO entre si.
    expect(Math.abs(x('primo1b') - x('primo1a'))).toBe(PASSO);
    expect(Math.abs(x('primo2b') - x('primo2a'))).toBe(PASSO);

    // Fronteira entre a família do tio1 e a do tio2: FAMILY_GAP, maior que PASSO.
    const fronteira = Math.min(
      Math.abs(x('primo2a') - x('primo1a')),
      Math.abs(x('primo2a') - x('primo1b')),
      Math.abs(x('primo2b') - x('primo1a')),
      Math.abs(x('primo2b') - x('primo1b')),
    );
    expect(fronteira).toBe(FAMILY_GAP);
    expect(FAMILY_GAP).toBeGreaterThan(PASSO);
  });

  it('a cascata desloca a família inteira sem distorcer a forma interna do ramo', () => {
    const avô = pessoa('avô');
    const pai = pessoa('pai', { fatherId: 'avô' });
    const tio1 = pessoa('tio1', { fatherId: 'avô' });
    const eu = pessoa('eu', { isCentralUser: true, fatherId: 'pai' });
    const primo1 = pessoa('primo1', { fatherId: 'tio1' });
    const primo1filho = pessoa('primo1filho', { fatherId: 'primo1' });
    const sozinho = [avô, pai, tio1, eu, primo1, primo1filho];

    const tio2 = pessoa('tio2', { fatherId: 'avô' });
    const primo2 = pessoa('primo2', { fatherId: 'tio2' });
    const comVizinho = [avô, pai, tio1, tio2, eu, primo1, primo1filho, primo2];

    const opcoes = { paisAbertos: ['eu', 'pai'], ladosAbertos: ['eu', 'primo1'] };
    const semVizinho = layout(sozinho, opcoes);
    const comVizinhoLayout = layout(comVizinho, opcoes);

    const offset = (nodes: Node[]) => nó(nodes, 'primo1filho').position.x - nó(nodes, 'primo1').position.x;

    // A família do tio2 ao lado empurra o ramo do tio1 inteiro, mas o filho de
    // primo1 continua na mesma posição relativa a ele — a família se move em
    // bloco, não se estica.
    expect(offset(comVizinhoLayout.nodes)).toBe(offset(semVizinho.nodes));
  });

  it('ordena por distância estrutural: primo de primeiro grau mais perto que de segundo grau', () => {
    const bisavô = pessoa('bisavô');
    const avô = pessoa('avô', { fatherId: 'bisavô' });
    const tioAvô = pessoa('tioAvô', { fatherId: 'bisavô' });
    const pai = pessoa('pai', { fatherId: 'avô' });
    const tio1 = pessoa('tio1', { fatherId: 'avô' });
    const eu = pessoa('eu', { isCentralUser: true, fatherId: 'pai' });
    const primo1 = pessoa('primo1', { fatherId: 'tio1' });
    const tioAvôFilho = pessoa('tioAvôFilho', { fatherId: 'tioAvô' });
    const primoSegundoGrau = pessoa('primoSegundoGrau', { fatherId: 'tioAvôFilho' });

    const { nodes } = layout(
      [bisavô, avô, tioAvô, pai, tio1, eu, primo1, tioAvôFilho, primoSegundoGrau],
      { paisAbertos: ['eu', 'pai', 'avô'], ladosAbertos: ['eu', 'avô'] },
    );

    const x = (id: string) => nó(nodes, id).position.x;
    const distânciaAoCentro = (id: string) => Math.abs(x(id) - x('eu'));

    expect(distânciaAoCentro('primo1')).toBeLessThan(distânciaAoCentro('primoSegundoGrau'));
  });

  it('familyGroups: a caixa é a fileira de irmãos, e a chave desce do meio do casal', () => {
    const pai = pessoa('pai', { sex: 'MALE' });
    const mãe = pessoa('mãe', { sex: 'FEMALE' });
    const eu = pessoa('eu', { isCentralUser: true, fatherId: 'pai', motherId: 'mãe' });
    const irmã = pessoa('irmã', { fatherId: 'pai', motherId: 'mãe' });
    casar(pai, mãe, 'u1');

    const { nodes, familyGroups } = layout([pai, mãe, eu, irmã], {
      paisAbertos: ['eu'],
      ladosAbertos: ['eu'],
    });
    const grupo = familyGroups.find((g) => g.id === 'pai|mãe');
    expect(grupo).toBeDefined();

    // Só os irmãos entram na caixa: o casal fica fora dela, ligado pela chave
    // (ADR-023) — é isso que faz as caixas particionarem a árvore.
    const irmãos = ['eu', 'irmã'].map((id) => nó(nodes, id));
    const casal = ['pai', 'mãe'].map((id) => nó(nodes, id));
    expect(grupo).toEqual({
      id: 'pai|mãe',
      minX: Math.min(...irmãos.map((n) => n.position.x)),
      maxX: Math.max(...irmãos.map((n) => n.position.x)) + NODE_W,
      minY: Math.min(...irmãos.map((n) => n.position.y)),
      maxY: Math.max(...irmãos.map((n) => n.position.y)) + NODE_H,
      stem: {
        x:
          (Math.min(...casal.map((n) => n.position.x)) + Math.max(...casal.map((n) => n.position.x))) /
            2 +
          NODE_W / 2,
        y: Math.max(...casal.map((n) => n.position.y)) + NODE_H,
      },
    });
  });

  it('familyGroups: nenhuma caixa se sobrepõe a outra, nem em base grande', () => {
    const avô = pessoa('avô');
    const avó = pessoa('avó');
    casar(avô, avó, 'u-avós');
    const pessoas: Person[] = [avô, avó];
    for (const filho of ['pai', 'tio1', 'tio2']) {
      const p = pessoa(filho, { fatherId: 'avô', motherId: 'avó' });
      const cônjuge = pessoa(`${filho}-cônjuge`);
      casar(p, cônjuge, `u-${filho}`);
      pessoas.push(p, cônjuge);
      for (const n of [1, 2, 3]) {
        pessoas.push(
          pessoa(`${filho}-neto${n}`, {
            fatherId: filho,
            motherId: `${filho}-cônjuge`,
            isCentralUser: filho === 'pai' && n === 1,
          }),
        );
      }
    }

    const { familyGroups } = layout(pessoas, {
      paisAbertos: ['pai-neto1', 'pai'],
      ladosAbertos: ['pai-neto1', 'pai'],
    });
    expect(familyGroups.length).toBeGreaterThan(1);

    for (let i = 0; i < familyGroups.length; i++) {
      for (let j = i + 1; j < familyGroups.length; j++) {
        const a = familyGroups[i];
        const b = familyGroups[j];
        const dx = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
        const dy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
        expect(dx > 0 && dy > 0).toBe(false);
      }
    }
  });

  it('casal sem pais conhecidos continua a PASSO um do outro (a mesma família), não FAMILY_GAP', () => {
    const { eu, fernanda, filha } = família();
    const sogro = pessoa('sogro', { sex: 'MALE' });
    const sogra = pessoa('sogra', { sex: 'FEMALE' });
    fernanda.fatherId = 'sogro';
    fernanda.motherId = 'sogra';
    casar(sogro, sogra, 'u-sogros');

    const { nodes } = layout([eu, fernanda, filha, sogro, sogra], { paisAbertos: ['fernanda'] });
    const x = (id: string) => nó(nodes, id).position.x;

    expect(Math.abs(x('sogro') - x('sogra'))).toBe(PASSO);
  });
});

describe('computeLayout — alinhamento das gerações (ADR-021)', () => {
  /** O meio do espaço que um conjunto de pessoas ocupa. */
  function centro(nodes: Node[], ids: string[]) {
    const xs = ids.map((id) => nó(nodes, id).position.x);
    return (Math.min(...xs) + Math.max(...xs)) / 2;
  }

  it('centra o casal sobre os filhos, em vez de jogar os pais para o lado', () => {
    const pai = pessoa('pai', { sex: 'MALE' });
    const mãe = pessoa('mãe', { sex: 'FEMALE' });
    const eu = pessoa('eu', { isCentralUser: true, fatherId: 'pai', motherId: 'mãe' });
    const irmã = pessoa('irmã', { fatherId: 'pai', motherId: 'mãe' });
    const irmão = pessoa('irmão', { fatherId: 'pai', motherId: 'mãe' });
    casar(pai, mãe, 'u1');

    const { nodes } = layout([pai, mãe, eu, irmã, irmão], {
      paisAbertos: ['eu'],
      ladosAbertos: ['eu'],
    });

    expect(centro(nodes, ['pai', 'mãe'])).toBeCloseTo(centro(nodes, ['eu', 'irmã', 'irmão']));
  });

  it('põe cada tio sobre os próprios filhos, e não sobre os primos do outro ramo', () => {
    const avô = pessoa('avô', { sex: 'MALE' });
    const pai = pessoa('pai', { fatherId: 'avô' });
    const tio1 = pessoa('tio1', { fatherId: 'avô' });
    const tio2 = pessoa('tio2', { fatherId: 'avô' });
    const eu = pessoa('eu', { isCentralUser: true, fatherId: 'pai' });
    const primo1a = pessoa('primo1a', { fatherId: 'tio1' });
    const primo1b = pessoa('primo1b', { fatherId: 'tio1' });
    const primo2a = pessoa('primo2a', { fatherId: 'tio2' });

    const { nodes } = layout([avô, pai, tio1, tio2, eu, primo1a, primo1b, primo2a], {
      paisAbertos: ['eu', 'pai'],
      ladosAbertos: ['eu'],
    });

    expect(centro(nodes, ['tio1'])).toBeCloseTo(centro(nodes, ['primo1a', 'primo1b']));
    expect(centro(nodes, ['tio2'])).toBeCloseTo(centro(nodes, ['primo2a']));
    // O avô, uma geração acima, fica sobre os três filhos dele.
    expect(centro(nodes, ['avô'])).toBeCloseTo(centro(nodes, ['pai', 'tio1', 'tio2']));
  });

  it('alinha três gerações em coluna quando cada uma tem um filho só', () => {
    const avô = pessoa('avô');
    const pai = pessoa('pai', { fatherId: 'avô' });
    const eu = pessoa('eu', { isCentralUser: true, fatherId: 'pai' });
    const filho = pessoa('filho', { fatherId: 'eu' });

    const { nodes } = layout([avô, pai, eu, filho], { paisAbertos: ['eu', 'pai'] });
    const x = (id: string) => nó(nodes, id).position.x;

    expect(x('pai')).toBeCloseTo(x('avô'));
    expect(x('eu')).toBeCloseTo(x('pai'));
    expect(x('filho')).toBeCloseTo(x('eu'));
  });

  it('não sobrepõe ninguém depois de alinhar, mesmo com muitos primos', () => {
    const avô = pessoa('avô');
    const avó = pessoa('avó');
    casar(avô, avó, 'u-avós');
    const pessoas: Person[] = [avô, avó];

    // Três filhos do casal de avós, cada um casado e com três filhos.
    for (const filho of ['pai', 'tio1', 'tio2']) {
      const p = pessoa(filho, { fatherId: 'avô', motherId: 'avó' });
      const cônjuge = pessoa(`${filho}-cônjuge`);
      casar(p, cônjuge, `u-${filho}`);
      pessoas.push(p, cônjuge);
      for (const n of [1, 2, 3]) {
        pessoas.push(
          pessoa(`${filho}-neto${n}`, {
            fatherId: filho,
            motherId: `${filho}-cônjuge`,
            isCentralUser: filho === 'pai' && n === 1,
          }),
        );
      }
    }

    const { nodes } = layout(pessoas, {
      paisAbertos: ['pai-neto1', 'pai'],
      ladosAbertos: ['pai-neto1', 'pai'],
    });

    const porLinha = new Map<number, number[]>();
    for (const n of nodes) {
      if (!porLinha.has(n.position.y)) porLinha.set(n.position.y, []);
      porLinha.get(n.position.y)!.push(n.position.x);
    }
    for (const xs of porLinha.values()) {
      const ordenados = [...xs].sort((a, b) => a - b);
      for (let i = 1; i < ordenados.length; i++) {
        expect(ordenados[i] - ordenados[i - 1]).toBeGreaterThanOrEqual(PASSO - 0.001);
      }
    }

    // E cada família continua com o casal em cima dos próprios filhos.
    for (const filho of ['pai', 'tio1', 'tio2']) {
      expect(centro(nodes, [filho, `${filho}-cônjuge`])).toBeCloseTo(
        centro(nodes, [1, 2, 3].map((n) => `${filho}-neto${n}`)),
      );
    }
  });
});

describe('viewportTarget — para onde a tela olha (ADR-025)', () => {
  it('aponta para o meio do card da pessoa central, não para o canto do desenho', () => {
    const { todos } = família();
    const { nodes } = layout(todos);

    const eu = nó(nodes, 'eu');
    expect(viewportTarget(nodes)).toEqual({
      x: eu.position.x + NODE_W / 2,
      y: eu.position.y + NODE_H / 2,
    });
  });

  it('sem pessoa central, cai no primeiro nó em vez de devolver nada', () => {
    const pai = pessoa('pai');
    const filha = pessoa('filha', { fatherId: 'pai' });
    const { nodes } = layout([pai, filha]);

    expect(viewportTarget(nodes)).toEqual({
      x: nodes[0].position.x + NODE_W / 2,
      y: nodes[0].position.y + NODE_H / 2,
    });
  });

  it('sem nó nenhum, não inventa ponto', () => {
    expect(viewportTarget([])).toBeNull();
  });
});

// ─── Família grande: pilhas de irmãos e contagem do botão lateral (ADR-031) ──

/**
 * Avós com nove filhos; cada filho casado, com seis filhos solteiros — gente o
 * bastante para a árvore empilhar os primos.
 */
function famíliaGrande() {
  const avô = pessoa('avô', { sex: 'MALE' });
  const avó = pessoa('avó', { sex: 'FEMALE' });
  casar(avô, avó, 'u-avós');
  const todos: Person[] = [avô, avó];
  for (let t = 0; t < 9; t++) {
    const tio = pessoa(`tio${t}`, { sex: 'MALE', fatherId: 'avô', motherId: 'avó', birthDate: `19${60 + t}-01-01` });
    const tia = pessoa(`tia${t}`, { sex: 'FEMALE' });
    casar(tio, tia, `u-${t}`);
    todos.push(tio, tia);
    for (let p = 0; p < 6; p++) {
      todos.push(
        pessoa(`primo${t}-${p}`, {
          fatherId: tio.id,
          motherId: tia.id,
          birthDate: `19${90 + p}-01-01`,
          isCentralUser: t === 0 && p === 5,
        }),
      );
    }
  }
  return todos;
}

function semSobreposição(nodes: Node[]) {
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i].position;
      const b = nodes[j].position;
      const encosta = Math.abs(a.x - b.x) < NODE_W && Math.abs(a.y - b.y) < NODE_H;
      expect(encosta, `${nodes[i].id} × ${nodes[j].id}`).toBe(false);
    }
  }
}

describe('pilhas de irmãos', () => {
  const tudo = (todos: Person[]) =>
    layout(todos, {
      paisAbertos: todos.filter((p) => p.fatherId).map((p) => p.id),
      ladosAbertos: todos.filter((p) => p.fatherId).map((p) => p.id),
    });

  it('em família pequena ninguém empilha', () => {
    const { nodes } = layout(família().todos);
    expect(nodes.every((n) => dados(n).stackRow === 0)).toBe(true);
  });

  it('em família grande, seis primos viram duas colunas de três, sem sobrepor ninguém', () => {
    const { nodes } = tudo(famíliaGrande());
    const primos = nodes.filter((n) => n.id.startsWith('primo1-'));
    expect(primos.map((n) => dados(n).stackRow).sort()).toEqual([0, 0, 1, 1, 2, 2]);
    expect(new Set(primos.map((n) => n.position.x)).size).toBe(2);
    semSobreposição(nodes);
  });

  it('quem desce fica na coluna de um irmão de cima, uma fileira abaixo da outra', () => {
    const { nodes } = tudo(famíliaGrande());
    const primos = nodes.filter((n) => n.id.startsWith('primo2-'));
    const topo = primos.find((n) => dados(n).stackRow === 0)!;
    const embaixo = primos.filter((n) => n.position.x === topo.position.x);
    expect(embaixo.map((n) => n.position.y - topo.position.y).sort((a, b) => a - b)).toEqual([
      0,
      STACK_ROW_H,
      STACK_ROW_H * 2,
    ]);
  });

  it('a pessoa central nunca desce na pilha', () => {
    const { nodes } = tudo(famíliaGrande());
    expect(dados(nó(nodes, 'primo0-5')).stackRow).toBe(0);
  });

  it('o casal continua em cima da fileira de cima dos filhos', () => {
    const { nodes } = tudo(famíliaGrande());
    const casal = (nó(nodes, 'tio3').position.x + nó(nodes, 'tia3').position.x) / 2;
    const cima = nodes.filter((n) => n.id.startsWith('primo3-') && dados(n).stackRow === 0);
    const meio = cima.reduce((acc, n) => acc + n.position.x, 0) / cima.length;
    expect(Math.abs(casal - meio)).toBeLessThan(PASSO / 2 + 1);
  });

  it('planStacks só empilha folhas: quem tem cônjuge fica na fileira', () => {
    const todos = famíliaGrande();
    const visíveis = new Set(todos.map((p) => p.id));
    const filhos = new Map<string, Set<string>>();
    for (const p of todos) {
      for (const pai of [p.fatherId, p.motherId]) {
        if (!pai) continue;
        if (!filhos.has(pai)) filhos.set(pai, new Set());
        filhos.get(pai)!.add(p.id);
      }
    }
    const pilhas = planStacks(todos, visíveis, filhos, [{ aId: 'primo4-0', bId: 'tia0' }]);
    const descem = new Set(pilhas.flatMap((p) => p.riders));
    expect(descem.has('primo4-0')).toBe(false);
    // Os tios são casados e têm filhos: nenhum deles empilha.
    expect([...descem].some((id) => id.startsWith('tio'))).toBe(false);
  });
});

describe('contagem do botão lateral', () => {
  it('diz quantos irmãos, tios e primos a expansão traria', () => {
    const avô = pessoa('avô');
    const pai = pessoa('pai', { fatherId: 'avô' });
    const tio = pessoa('tio', { fatherId: 'avô' });
    const primo = pessoa('primo', { fatherId: 'tio' });
    const eu = pessoa('eu', { isCentralUser: true, fatherId: 'pai' });
    const irmã = pessoa('irmã', { fatherId: 'pai' });
    const sobrinho = pessoa('sobrinho', { fatherId: 'irmã' });
    const { nodes } = layout([avô, pai, tio, primo, eu, irmã, sobrinho]);
    // Escondidos para o lado de "eu": pai, avô, tio, primo, irmã e sobrinho.
    expect(dados(nó(nodes, 'eu')).hiddenSideDownCount).toBe(6);
    expect(dados(nó(nodes, 'eu')).hiddenParentsCount).toBe(1);
  });

  it('sideDownReach não conta a própria pessoa', () => {
    const pai = pessoa('pai');
    const eu = pessoa('eu', { fatherId: 'pai' });
    const porId = new Map([pai, eu].map((p) => [p.id, p]));
    const filhos = new Map([['pai', new Set(['eu'])]]);
    expect([...sideDownReach('eu', porId, filhos)]).toEqual(['pai']);
  });
});

describe('botão lateral depois de aberto', () => {
  it('continua no card, para recolher só esse lado, mesmo sem mais ninguém escondido', () => {
    const avó = pessoa('avó', { sex: 'FEMALE' });
    const mãe = pessoa('mãe', { sex: 'FEMALE', motherId: 'avó' });
    const tia = pessoa('tia', { sex: 'FEMALE', motherId: 'avó' });
    const eu = pessoa('eu', { isCentralUser: true, motherId: 'mãe' });
    const fechado = layout([avó, mãe, tia, eu], { paisAbertos: ['eu', 'mãe'] });
    expect(dados(nó(fechado.nodes, 'mãe')).hasSideDown).toBe(true);

    const aberto = layout([avó, mãe, tia, eu], { paisAbertos: ['eu', 'mãe'], ladosAbertos: ['mãe'] });
    const d = dados(nó(aberto.nodes, 'mãe'));
    expect(d.hiddenSideDownCount).toBe(0);
    expect(d.hasSideDown).toBe(true);
    expect(d.sideDownExpanded).toBe(true);
  });
});
