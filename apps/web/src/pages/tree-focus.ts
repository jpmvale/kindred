import type { Person } from '@kindred/types';

/*
 * Quem acende quando alguém é escolhido na árvore (ADR-031).
 *
 * Passar o mouse mostra a família imediata — pais, filhos, cônjuges —, cada um
 * com a sua cor. Escolher (clicar, tocar) vai além: acende a **linhagem** da
 * pessoa — todos os ascendentes, todos os descendentes e os cônjuges dela — e
 * apaga o resto do desenho. Numa árvore com quarenta primos, é o que deixa ver
 * por onde a pessoa se liga ao centro sem seguir linha nenhuma com o dedo.
 */

export type Relation = 'parent' | 'child' | 'partner';

export function immediateFamily(personId: string | null, people: Person[]): Map<string, Relation> {
  const relation = new Map<string, Relation>();
  if (!personId) return relation;
  const person = people.find((p) => p.id === personId);
  if (!person) return relation;
  for (const union of person.unions ?? []) relation.set(union.partnerId, 'partner');
  for (const p of people) {
    if (p.fatherId === personId || p.motherId === personId) relation.set(p.id, 'child');
  }
  if (person.fatherId) relation.set(person.fatherId, 'parent');
  if (person.motherId) relation.set(person.motherId, 'parent');
  return relation;
}

export function lineageOf(personId: string, people: Person[]): Set<string> {
  const byId = new Map(people.map((p) => [p.id, p]));
  const childrenOf = new Map<string, string[]>();
  for (const p of people) {
    for (const parentId of [p.fatherId, p.motherId]) {
      if (!parentId) continue;
      if (!childrenOf.has(parentId)) childrenOf.set(parentId, []);
      childrenOf.get(parentId)!.push(p.id);
    }
  }

  const lineage = new Set<string>([personId]);
  const up = [personId];
  while (up.length) {
    const person = byId.get(up.pop()!);
    for (const parentId of [person?.fatherId, person?.motherId]) {
      if (!parentId || lineage.has(parentId)) continue;
      lineage.add(parentId);
      up.push(parentId);
    }
  }
  const down = [personId];
  const seen = new Set<string>();
  while (down.length) {
    const id = down.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    lineage.add(id);
    for (const childId of childrenOf.get(id) ?? []) down.push(childId);
  }
  for (const union of byId.get(personId)?.unions ?? []) lineage.add(union.partnerId);
  return lineage;
}

/**
 * O mínimo a abrir para alguém aparecer na árvore: sobe da pessoa central até o
 * ancestral que ela tem em comum com o alvo (abrindo os pais no caminho) e, se o
 * alvo descende de outro filho desse ancestral, abre o lado de quem está no
 * caminho — é isso que traz os irmãos dele e a descendência deles. Devolve
 * `null` quando não há parentesco de sangue por onde chegar (a família do
 * cônjuge, por exemplo): aí quem chama abre tudo.
 *
 * Antes a busca abria a árvore inteira para mostrar uma pessoa; numa família de
 * duzentas, era trocar o que se estava olhando por uma faixa ilegível.
 */
export function revealPlan(
  targetId: string,
  people: Person[],
): { parents: string[]; sideDown: string[] } | null {
  const byId = new Map(people.map((p) => [p.id, p]));
  const central = people.find((p) => p.isCentralUser);
  if (!central || !byId.has(targetId)) return null;

  // Da pessoa central para cima: cada ancestral com o caminho de quem desce até ele.
  const chainTo = new Map<string, string[]>([[central.id, []]]);
  const queue = [central.id];
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head];
    const person = byId.get(id);
    for (const parentId of [person?.motherId, person?.fatherId]) {
      if (!parentId || !byId.has(parentId) || chainTo.has(parentId)) continue;
      chainTo.set(parentId, [...chainTo.get(id)!, id]);
      queue.push(parentId);
    }
  }

  // Do alvo para cima, até bater num desses ancestrais (ou na pessoa central).
  const seen = new Set<string>([targetId]);
  const up = [{ id: targetId, below: null as string | null }];
  for (let head = 0; head < up.length; head++) {
    const { id, below } = up[head];
    const path = chainTo.get(id);
    if (path) {
      // O alvo é ascendente (ou é a própria pessoa central): basta abrir os pais no caminho.
      if (below === null) return { parents: path, sideDown: [] };
      // Descende de outro filho deste ancestral: abrir o lado de quem está no caminho.
      const onPath = path[path.length - 1];
      return { parents: path, sideDown: onPath ? [onPath] : [] };
    }
    const person = byId.get(id);
    for (const parentId of [person?.motherId, person?.fatherId]) {
      if (!parentId || !byId.has(parentId) || seen.has(parentId)) continue;
      seen.add(parentId);
      up.push({ id: parentId, below: id });
    }
  }
  return null;
}
