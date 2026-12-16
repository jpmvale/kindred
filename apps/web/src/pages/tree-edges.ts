import type { Edge, Node } from 'reactflow';
import type { Person } from '@kindred/types';
import { NODE_W, isUnionEdge } from './tree-layout';

/*
 * As linhas que a árvore desenha (ADR-031).
 *
 * O layout continua devolvendo uma aresta por pai e outra por mãe (`ef-`/`em-`):
 * é o que os testes dele conferem, e é a informação crua de filiação. O que vai
 * para a tela é outra coisa — **uma linha por filho**, que nasce entre o casal,
 * desce até um barramento comum aos irmãos e só então vira para cada um. Com
 * duas linhas por filho, uma família de oito irmãos eram dezesseis curvas se
 * cruzando; com o barramento, é um pente.
 *
 * Módulo puro, sem React: recebe os nós já posicionados e devolve as arestas.
 */

/** Dois pais a até esta distância (centro a centro) são desenhados como casal. */
const COUPLE_MAX_DX = NODE_W * 1.6;

export interface LineageEdgeData {
  /** Quem a linha liga ao filho: um ou os dois pais. É por eles que o destaque acha a linha. */
  parentIds: string[];
  /**
   * Quanto o ponto de saída fica deslocado do centro do nó de origem: metade da
   * distância até o outro pai, para a linha nascer entre os dois cards. Guardado
   * como deslocamento — e não como coordenada — porque o nó anda na animação e a
   * linha tem que andar junto.
   */
  originOffsetX: number;
  couple: boolean;
  /**
   * A linha nasce na altura da linha de união (meio do card) quando o casal tem
   * união desenhada — fica um "T" com ela. Pais sem união registrada (ADR-022)
   * não têm linha entre eles, e a descida sai da base dos cards.
   */
  fromMiddle: boolean;
  /** Fileira da pilha de irmãos (0 = a da geração). Acima de 0, a linha desce pelo vão ao lado. */
  stackRow: number;
  /**
   * Quanto o barramento desce abaixo da base dos pais. Cada família da mesma
   * geração cujo barramento cruzaria o de outra ganha uma altura própria
   * (`assignBusTracks`): dois casais vizinhos nunca dividem a mesma linha.
   */
  busDrop: number;
}

export interface UnionEdgeData {
  ended: boolean;
  /**
   * Pai e mãe do mesmo filho sem união cadastrada (ADR-022). A linha só diz que
   * são o casal de onde o filho desce — sem o nó, que é o sinal de união.
   */
  implicit?: boolean;
}

/** Alturas possíveis do barramento, abaixo da base dos pais (o vão entre gerações é 72). */
export const BUS_TRACKS = [26, 14, 38, 50];

type Center = { x: number; y: number };

function centers(nodes: Node[]): Map<string, Center> {
  const map = new Map<string, Center>();
  for (const node of nodes) {
    if (node.type !== 'person') continue;
    map.set(node.id, { x: node.position.x + NODE_W / 2, y: node.position.y });
  }
  return map;
}

function stackRowOf(nodes: Node[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const node of nodes) {
    const row = (node.data as { stackRow?: number } | undefined)?.stackRow;
    if (row) map.set(node.id, row);
  }
  return map;
}

export function buildDisplayEdges(nodes: Node[], people: Person[], layoutEdges: Edge[]): Edge[] {
  const pos = centers(nodes);
  const rows = stackRowOf(nodes);
  const edges: Edge[] = [];
  const unionPairs = new Set(
    layoutEdges.filter((e) => isUnionEdge(e.id)).map((e) => [e.source, e.target].sort().join('|')),
  );

  for (const child of people) {
    if (!pos.has(child.id)) continue;
    const parents = [child.motherId, child.fatherId].filter(
      (id): id is string => Boolean(id && pos.has(id)),
    );
    if (parents.length === 0) continue;

    if (parents.length === 2) {
      const [a, b] = parents.map((id) => pos.get(id)!);
      const sameRow = Math.abs(a.y - b.y) < 1;
      const stackRow = rows.get(child.id) ?? 0;
      if (sameRow && Math.abs(a.x - b.x) <= COUPLE_MAX_DX) {
        // A origem é quem está à esquerda; a linha nasce no meio do casal.
        const [leftId, rightId] = a.x <= b.x ? parents : [parents[1], parents[0]];
        const left = pos.get(leftId)!;
        const right = pos.get(rightId)!;
        edges.push({
          id: `el-${child.id}`,
          source: leftId,
          target: child.id,
          sourceHandle: 'down',
          targetHandle: 'up',
          type: 'lineage',
          data: {
            parentIds: [leftId, rightId],
            originOffsetX: (right.x - left.x) / 2,
            couple: true,
            // Com ou sem união, o casal ganha a linha entre os dois, e a descida nasce dela.
            fromMiddle: true,
            stackRow,
            busDrop: BUS_TRACKS[0],
          } satisfies LineageEdgeData,
        });
        continue;
      }
    }

    // Um pai só visível, ou pai e mãe longe um do outro: uma linha de cada um.
    for (const parentId of parents) {
      edges.push({
        id: `el-${child.id}-${parentId}`,
        source: parentId,
        target: child.id,
        sourceHandle: 'down',
        targetHandle: 'up',
        type: 'lineage',
        data: {
          parentIds: [parentId],
          originOffsetX: 0,
          couple: false,
          fromMiddle: false,
          stackRow: rows.get(child.id) ?? 0,
          busDrop: BUS_TRACKS[0],
        } satisfies LineageEdgeData,
      });
    }
  }

  // Casal sem união cadastrada: uma linha simples entre os dois (sem o nó).
  const implicitPairs = new Set<string>();
  for (const edge of edges) {
    const data = edge.data as LineageEdgeData;
    if (!data.couple) continue;
    const key = [...data.parentIds].sort().join('|');
    if (unionPairs.has(key) || implicitPairs.has(key)) continue;
    implicitPairs.add(key);
    const [leftId, rightId] = data.parentIds;
    edges.push({
      id: `ec-${leftId}-${rightId}`,
      source: leftId,
      target: rightId,
      sourceHandle: 'spouse-right',
      targetHandle: 'spouse-left',
      type: 'union',
      data: { ended: false, implicit: true } satisfies UnionEdgeData,
    });
  }

  assignBusTracks(edges, pos);

  for (const edge of layoutEdges) {
    if (!isUnionEdge(edge.id)) continue;
    edges.push({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle,
      targetHandle: edge.targetHandle,
      type: 'union',
      data: { ended: Boolean(edge.style?.strokeDasharray) } satisfies UnionEdgeData,
    });
  }

  return edges;
}

/**
 * Cada família (os mesmos pais, na mesma geração) ganha uma altura de
 * barramento. Duas famílias cujos barramentos se sobrepõem na horizontal ficam
 * em alturas diferentes — senão as linhas se fundem e a árvore passa a dizer que
 * os filhos de um casal são do outro (o caso de dois casais de bisavós
 * pendurados na mesma linha, ou de uma meia-irmã que parecia filha do padrasto).
 */
function assignBusTracks(edges: Edge[], pos: Map<string, Center>) {
  const families = new Map<string, { y: number; min: number; max: number; edges: Edge[] }>();
  for (const edge of edges) {
    if (edge.type !== 'lineage') continue;
    const data = edge.data as LineageEdgeData;
    const source = pos.get(edge.source);
    const target = pos.get(edge.target);
    if (!source || !target) continue;
    const key = `${[...data.parentIds].sort().join('|')}@${Math.round(source.y)}`;
    const sx = source.x + data.originOffsetX;
    const lane = data.stackRow > 0 ? target.x - NODE_W / 2 - 11 : target.x;
    const family = families.get(key) ?? { y: Math.round(source.y), min: sx, max: sx, edges: [] };
    family.min = Math.min(family.min, sx, lane, target.x);
    family.max = Math.max(family.max, sx, lane, target.x);
    family.edges.push(edge);
    families.set(key, family);
  }
  const byRow = new Map<number, (typeof families extends Map<string, infer V> ? V : never)[]>();
  for (const family of families.values()) {
    if (!byRow.has(family.y)) byRow.set(family.y, []);
    byRow.get(family.y)!.push(family);
  }
  for (const row of byRow.values()) {
    row.sort((a, b) => a.min - b.min || a.max - b.max);
    const trackEnd: number[] = [];
    for (const family of row) {
      let track = trackEnd.findIndex((end) => end + 24 < family.min);
      if (track === -1) {
        track = trackEnd.length;
        trackEnd.push(family.max);
      } else trackEnd[track] = family.max;
      const busDrop = BUS_TRACKS[track % BUS_TRACKS.length];
      for (const edge of family.edges) (edge.data as LineageEdgeData).busDrop = busDrop;
    }
  }
}

/** Uma linha ortogonal pelos pontos dados, com os cantos arredondados. */
export function roundedPolyline(points: { x: number; y: number }[], radius = 10): string {
  const distinct = points.filter(
    (p, i) => i === 0 || Math.abs(p.x - points[i - 1].x) > 0.5 || Math.abs(p.y - points[i - 1].y) > 0.5,
  );
  // Ponto no meio de um trecho reto não é canto: arredondá-lo faria um calombo.
  const pts = distinct.filter((cur, i) => {
    if (i === 0 || i === distinct.length - 1) return true;
    const prev = distinct[i - 1];
    const next = distinct[i + 1];
    const vertical = Math.abs(prev.x - cur.x) < 0.5 && Math.abs(cur.x - next.x) < 0.5;
    const horizontal = Math.abs(prev.y - cur.y) < 0.5 && Math.abs(cur.y - next.y) < 0.5;
    return !vertical && !horizontal;
  });
  if (pts.length < 2) return '';
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const next = pts[i + 1];
    const inLen = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const outLen = Math.hypot(next.x - cur.x, next.y - cur.y);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    const ax = cur.x - ((cur.x - prev.x) / inLen) * r;
    const ay = cur.y - ((cur.y - prev.y) / inLen) * r;
    const bx = cur.x + ((next.x - cur.x) / outLen) * r;
    const by = cur.y + ((next.y - cur.y) / outLen) * r;
    d += ` L ${ax} ${ay} Q ${cur.x} ${cur.y} ${bx} ${by}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L ${last.x} ${last.y}`;
}

/**
 * O caminho de uma linha de filiação: desce do ponto de saída até o barramento,
 * corre na horizontal até a coluna do filho e desce até ele. O barramento
 * (`bus`) fica a uma distância fixa da **base dos pais** — não do meio do
 * caminho —, e é isso que faz os irmãos dividirem a mesma linha.
 *
 * Quem está numa fileira de baixo da pilha (`lane`) não pode descer reto: o
 * irmão de cima está no caminho. A linha desce pelo vão ao lado da coluna e
 * entra no card por cima, no respiro entre as fileiras.
 */
export function lineagePath(
  sx: number,
  sy: number,
  bus: number,
  tx: number,
  ty: number,
  lane?: { x: number; jogY: number },
): string {
  const busY = Math.max(sy, Math.min(bus, ty));
  if (lane) {
    return roundedPolyline([
      { x: sx, y: sy },
      { x: sx, y: busY },
      { x: lane.x, y: busY },
      { x: lane.x, y: lane.jogY },
      { x: tx, y: lane.jogY },
      { x: tx, y: ty },
    ]);
  }
  return roundedPolyline([
    { x: sx, y: sy },
    { x: sx, y: busY },
    { x: tx, y: busY },
    { x: tx, y: ty },
  ]);
}
