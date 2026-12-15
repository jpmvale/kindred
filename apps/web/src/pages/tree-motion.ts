import type { Node } from 'reactflow';

/*
 * O movimento da árvore (ADR-031): quando o desenho muda — expandir, recolher,
 * ligar um filtro —, cada card desliza da posição antiga para a nova em vez de
 * saltar. Quem entra nasce de onde veio o gesto (o card que foi expandido) e
 * abre em leque a partir dele.
 *
 * Aqui ficam só as contas, sem React e sem relógio: a página chama
 * `frameAt(t)` a cada quadro com `t` de 0 a 1.
 */

export const MOTION_MS = 460;

export interface Box {
  x: number;
  y: number;
  width?: number;
  height?: number;
}

/** Saída suave, sem passar do ponto: rápido no começo, assentando no fim. */
export function easeOutCubic(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - (1 - c) ** 3;
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

/** A caixa que o nó ocupa hoje — posição e, para os contornos de família, tamanho. */
export function boxOf(node: Node): Box {
  const width = typeof node.style?.width === 'number' ? node.style.width : undefined;
  const height = typeof node.style?.height === 'number' ? node.style.height : undefined;
  return { x: node.position.x, y: node.position.y, width, height };
}

/**
 * De onde cada nó parte. Quem já estava, parte de onde estava; quem é novo parte
 * da posição antiga da `origem` (o card que foi expandido), para a família
 * "sair" dele. Sem origem, o novo nasce já no lugar — só o CSS o faz aparecer.
 * Contornos de família novos nascem no lugar: uma caixa vazia voando pela tela
 * chama mais atenção que as pessoas dentro dela.
 */
export function startBoxes(
  target: Node[],
  previous: Map<string, Box>,
  originId: string | null,
): Map<string, Box> {
  const origin = originId ? previous.get(originId) : undefined;
  const start = new Map<string, Box>();
  for (const node of target) {
    const before = previous.get(node.id);
    if (before) {
      start.set(node.id, before);
    } else if (origin && node.type === 'person') {
      start.set(node.id, { x: origin.x, y: origin.y });
    } else {
      start.set(node.id, boxOf(node));
    }
  }
  return start;
}

/** O quadro `t` (0 a 1, já suavizado) entre o começo e o destino de cada nó. */
export function frameAt(target: Node[], start: Map<string, Box>, t: number): Node[] {
  return target.map((node) => {
    const from = start.get(node.id);
    if (!from) return node;
    const to = boxOf(node);
    const position = { x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t) };
    if (to.width === undefined || to.height === undefined) return { ...node, position };
    return {
      ...node,
      position,
      style: {
        ...node.style,
        width: lerp(from.width ?? to.width, to.width, t),
        height: lerp(from.height ?? to.height, to.height, t),
      },
    };
  });
}

/** Ninguém mudou de lugar: não há o que animar. */
export function isStill(target: Node[], start: Map<string, Box>): boolean {
  return target.every((node) => {
    const from = start.get(node.id);
    const to = boxOf(node);
    return (
      from !== undefined &&
      Math.abs(from.x - to.x) < 0.5 &&
      Math.abs(from.y - to.y) < 0.5 &&
      Math.abs((from.width ?? 0) - (to.width ?? 0)) < 0.5 &&
      Math.abs((from.height ?? 0) - (to.height ?? 0)) < 0.5
    );
  });
}
