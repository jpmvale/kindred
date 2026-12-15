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
