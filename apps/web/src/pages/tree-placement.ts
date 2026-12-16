import type { Person } from '@kindred/types';

/*
 * Onde cada pessoa fica na árvore (ADR-032).
 *
 * Substitui o dagre e os passes de correção que vinham depois dele (ADRs 020–022).
 * Aqueles passes partiam de uma ordem que o dagre escolhia sem saber o que é
 * família, e iam consertando: na base real, "Abrir tudo" dava 38 mil px de
 * largura, com 17 mil px vazios no meio, o pai à esquerda da mãe e os irmãos da
 * avó espalhados dos dois lados do avô.
 *
 * Aqui a ordem sai da própria genealogia, e a posição de um empacotamento por
 * contorno — a ideia do Reingold–Tilford, a mesma das árvores de diretório:
 *
 * - **o núcleo** é a família da pessoa central: os pais, **mãe à esquerda e pai
 *   à direita**, e embaixo os filhos deles (a pessoa central e os irmãos);
 * - **a família da mãe cresce para a esquerda, a do pai para a direita**: os
 *   irmãos de cada um (com toda a descendência) encostam do lado de fora, e os
 *   pais de cada um sobem por cima da própria fileira de irmãos. Para cima a
 *   regra se repete — tudo do lado materno fica à esquerda da linha do centro,
 *   tudo do lado paterno à direita;
 * - **para baixo**, cada pessoa desce com o cônjuge ao lado e os filhos
 *   centralizados embaixo do casal;
 * - cada pedaço é um **bloco rígido** com o seu contorno (até onde vai para cada
 *   lado, em cada geração), e um bloco novo encosta no que já está desenhado o
 *   mais perto que o contorno deixa. Por isso não sobra vão: a família só ocupa a
 *   largura que a descendência dela pede, geração por geração.
 *
 * Num casal de ancestrais, os irmãos dos dois precisam ir para o lado de fora —
 * os de dentro bateriam na família do outro lado. Quem tem mais família para
 * mostrar fica na ponta de fora, encostado nos irmãos; o outro vai para dentro,
 * e os irmãos dele vão depois dos do cônjuge.
 *
 * Módulo puro: recebe quem aparece e devolve o centro de cada um.
 */

export interface PlacementInput {
  /** Quem entra no layout (sem quem viaja na pilha de irmãos). */
  people: Person[];
  /** Casais: uniões registradas e pais do mesmo filho (ADR-022). Vigentes antes das desfeitas. */
  couples: { aId: string; bId: string; ended: boolean }[];
  /** Pilhas de irmãos (ADR-031): `heads` estão em `people`, `riders` não. */
  stacks: { heads: string[]; riders: string[] }[];
  centralId: string | null;
  /** Distância mínima entre dois vizinhos da mesma família / de famílias diferentes. */
  gapBetween: (a: string, b: string) => number;
  minGap: number;
  /** Distância vertical entre duas gerações e entre fileiras de uma pilha. */
  rowStep: number;
  stackRowStep: number;
}

export interface Placement {
  positions: Map<string, { x: number; y: number }>;
  /** Fileira da pilha de quem desceu (1, 2…). */
  stackRowOf: Map<string, number>;
}

/** Até onde um bloco vai, numa geração, e quem está em cada ponta. */
interface Extent {
  min: number;
  minId: string;
  max: number;
  maxId: string;
}

class Block {
  readonly x = new Map<string, number>();
  readonly band = new Map<string, number>();
  readonly contour = new Map<number, Extent>();

  put(id: string, x: number, band: number, contourBand = band) {
    this.x.set(id, x);
    this.band.set(id, band);
    this.extend(contourBand, id, x);
  }

  private extend(band: number, id: string, x: number) {
    const e = this.contour.get(band);
    if (!e) {
      this.contour.set(band, { min: x, minId: id, max: x, maxId: id });
      return;
    }
    if (x < e.min) {
      e.min = x;
      e.minId = id;
    }
    if (x > e.max) {
      e.max = x;
      e.maxId = id;
    }
  }

  /** Traz outro bloco para dentro deste, deslocado de `dx`. */
  absorb(other: Block, dx: number) {
    for (const [id, x] of other.x) {
      this.x.set(id, x + dx);
      this.band.set(id, other.band.get(id)!);
    }
    for (const [band, e] of other.contour) {
      this.extend(band, e.minId, e.min + dx);
      this.extend(band, e.maxId, e.max + dx);
    }
  }

  get empty() {
    return this.x.size === 0;
  }
}

export function placePeople(input: PlacementInput): Placement {
  const { people, couples, stacks, centralId, gapBetween, minGap, rowStep, stackRowStep } = input;
  const byId = new Map(people.map((p) => [p.id, p]));
  const inLayout = (id: string | null | undefined): id is string => Boolean(id && byId.has(id));

  const childrenOf = new Map<string, string[]>();
  for (const p of people) {
    for (const parentId of [p.fatherId, p.motherId]) {
      if (!inLayout(parentId)) continue;
      if (!childrenOf.has(parentId)) childrenOf.set(parentId, []);
      childrenOf.get(parentId)!.push(p.id);
    }
  }
  const birth = (id: string) => byId.get(id)?.birthDate ?? '9999';
  const byBirth = (a: string, b: string) => birth(a).localeCompare(birth(b)) || a.localeCompare(b);

  const partnersOf = new Map<string, { id: string; ended: boolean }[]>();
  for (const c of couples) {
    if (!inLayout(c.aId) || !inLayout(c.bId)) continue;
    for (const [from, to] of [
      [c.aId, c.bId],
      [c.bId, c.aId],
    ]) {
      if (!partnersOf.has(from)) partnersOf.set(from, []);
      const list = partnersOf.get(from)!;
      if (!list.some((q) => q.id === to)) list.push({ id: to, ended: c.ended });
    }
  }
  for (const list of partnersOf.values()) list.sort((a, b) => Number(a.ended) - Number(b.ended));

  const stackByHead = new Map<string, { heads: string[]; riders: string[] }>();
  for (const s of stacks) for (const h of s.heads) stackByHead.set(h, s);

  const placed = new Set<string>();
  const stackRowOf = new Map<string, number>();

  // ─── Encostar um bloco no outro ────────────────────────────────────────────

  /** O menor deslocamento de `right` que o deixa todo à direita de `left`. */
  function separation(left: Block, right: Block): number | null {
    let need: number | null = null;
    for (const [band, r] of right.contour) {
      const l = left.contour.get(band);
      if (!l) continue;
      const d = l.max + gapBetween(l.maxId, r.minId) - r.min;
      need = need === null ? d : Math.max(need, d);
    }
    return need;
  }

  /**
   * Encosta `piece` em `block` pelo lado de fora (`dir`), o mais perto que o
   * contorno deixa. Sem geração em comum, a ponta dele vai para `anchorX`.
   */
  function attachOutward(block: Block, piece: Block, dir: 1 | -1, anchorX: number) {
    if (piece.empty) return;
    const xs = [...piece.x.values()];
    if (dir === 1) {
      const need = separation(block, piece);
      block.absorb(piece, need ?? anchorX - Math.min(...xs));
    } else {
      const need = separation(piece, block);
      block.absorb(piece, need === null ? anchorX - Math.max(...xs) : -need);
    }
  }

  // ─── Para baixo: a pessoa, o cônjuge e os filhos ───────────────────────────

  /**
   * A fileira de uma pessoa com os cônjuges: a mulher à esquerda do homem. Uma
   * segunda união vai para o outro lado, com a pessoa no meio — empilhar as duas
   * do mesmo lado faria a linha da ex atravessar o card da atual.
   */
  function rowOf(personId: string): string[] {
    const partners = (partnersOf.get(personId) ?? []).map((q) => q.id).filter((id) => !placed.has(id));
    const row = [personId];
    // O primeiro cônjuge vai para o lado que a regra pede; os seguintes alternam.
    const sex = byId.get(personId)?.sex;
    let toRight = sex === 'FEMALE' || (sex !== 'MALE' && byId.get(partners[0] ?? '')?.sex === 'MALE');
    for (const partnerId of partners) {
      if (toRight) row.push(partnerId);
      else row.unshift(partnerId);
      toRight = !toRight;
    }
    return row;
  }

  /** A pessoa com cônjuges e toda a descendência visível, num bloco só. */
  function descend(personId: string, band: number): Block {
    const block = new Block();
    if (placed.has(personId)) return block;
    const row = rowOf(personId);
    for (const id of row) placed.add(id);

    // Uma família por pai/mãe-do-filho: os filhos do casal ficam juntos, e os de
    // uma união anterior ficam embaixo de quem os teve.
    const families: { anchor: number; kids: string[] }[] = [];
    const seenKids = new Set<string>();
    row.forEach((memberId, i) => {
      for (const kidId of [...(childrenOf.get(memberId) ?? [])].sort(byBirth)) {
        if (seenKids.has(kidId) || placed.has(kidId)) continue;
        const kid = byId.get(kidId)!;
        const otherParent = kid.fatherId === memberId ? kid.motherId : kid.fatherId;
        const j = otherParent ? row.indexOf(otherParent) : -1;
        const anchor = j >= 0 ? (i + j) / 2 : i;
        let family = families.find((f) => f.anchor === anchor);
        if (!family) {
          family = { anchor, kids: [] };
          families.push(family);
        }
        family.kids.push(kidId);
        seenKids.add(kidId);
      }
    });
    families.sort((a, b) => a.anchor - b.anchor);

    const kidsBlock = new Block();
    let first: number | null = null;
    let last: number | null = null;
    for (const family of families) {
      for (const unit of kidUnits(family.kids, band + 1)) {
        if (unit.block.empty) continue;
        const dx = kidsBlock.empty ? 0 : (separation(kidsBlock, unit.block) ?? 0);
        kidsBlock.absorb(unit.block, dx);
        for (const id of unit.topIds) {
          const x = kidsBlock.x.get(id)!;
          first = first === null ? x : Math.min(first, x);
          last = last === null ? x : Math.max(last, x);
        }
      }
    }

    // O casal centralizado sobre os filhos (ADR-021).
    const center = first === null || last === null ? 0 : (first + last) / 2;
    const start = center - ((row.length - 1) * minGap) / 2;
    row.forEach((id, i) => block.put(id, start + i * minGap, band));
    block.absorb(kidsBlock, 0);

    // A família de um cônjuge que foi aberta (sogro, cunhado) sobe do lado dele.
    const selfIndex = row.indexOf(personId);
    row.forEach((id, i) => {
      if (id === personId) return;
      ascend(block, id, i < selfIndex ? -1 : 1);
    });
    return block;
  }

  /**
   * Os filhos de uma família viram unidades a encostar em fila: cada filho com a
   * própria descendência, e os irmãos "folha" de uma pilha num bloco só, com
   * quem desceu pendurado na coluna de quem ficou em cima.
   */
  function kidUnits(kids: string[], band: number): { block: Block; topIds: string[] }[] {
    const units: { block: Block; topIds: string[] }[] = [];
    const done = new Set<string>();
    for (const kidId of kids) {
      if (done.has(kidId)) continue;
      const stack = stackByHead.get(kidId);
      if (!stack) {
        units.push({ block: descend(kidId, band), topIds: [kidId] });
        done.add(kidId);
        continue;
      }
      const heads = stack.heads.filter((h) => !placed.has(h));
      const block = new Block();
      heads.forEach((h, i) => {
        block.put(h, i * minGap, band);
        placed.add(h);
        done.add(h);
      });
      stack.riders.forEach((riderId, i) => {
        const col = i % heads.length;
        const row = 1 + Math.floor(i / heads.length);
        // Quem desce ocupa o vão até a geração de baixo: é lá que ele conta no contorno.
        block.put(riderId, col * minGap, band, band + 1);
        stackRowOf.set(riderId, row);
        placed.add(riderId);
      });
      units.push({ block, topIds: heads });
    }
    return units;
  }

  // ─── Para cima: os pais e a família deles, sempre para fora ────────────────

  /** Quanta família há para mostrar acima de alguém — decide quem fica na ponta de fora. */
  function familySize(personId: string, seen = new Set<string>()): number {
    const p = byId.get(personId);
    if (!p) return 0;
    let n = 0;
    for (const parentId of [p.fatherId, p.motherId]) {
      if (!inLayout(parentId) || placed.has(parentId) || seen.has(parentId)) continue;
      seen.add(parentId);
      n += 1 + familySize(parentId, seen);
      for (const sib of childrenOf.get(parentId) ?? []) {
        if (sib === personId || placed.has(sib) || seen.has(sib)) continue;
        seen.add(sib);
        n += 1 + descendantCount(sib, seen);
      }
    }
    return n;
  }

  function descendantCount(id: string, seen: Set<string>): number {
    let n = 0;
    for (const kid of childrenOf.get(id) ?? []) {
      if (placed.has(kid) || seen.has(kid)) continue;
      seen.add(kid);
      n += 1 + descendantCount(kid, seen);
    }
    return n;
  }

  /**
   * Onde um grupo de cards (`ids`, lado a lado) cabe numa geração: no ponto pedido
   * se ali está livre; senão, o mais perto dele indo para fora (`dir`). A geração
   * de cima pode já ter a família do outro lado — o grupo não pula por cima dela
   * à toa, só se de fato bateria em alguém.
   */
  function freeSpot(block: Block, band: number, ids: string[], start: number, dir: 1 | -1): number {
    const others = [...block.x].filter(([id]) => block.band.get(id) === band && !stackRowOf.has(id));
    const width = (ids.length - 1) * minGap;
    let s = start;
    for (let guard = 0; guard <= others.length; guard++) {
      const hit = others.find(([id, x]) => {
        const gapL = gapBetween(id, ids[0]);
        const gapR = gapBetween(ids[ids.length - 1], id);
        return x > s - gapL && x < s + width + gapR;
      });
      if (!hit) return s;
      const [id, x] = hit;
      s = dir === 1 ? x + gapBetween(id, ids[0]) : x - gapBetween(ids[ids.length - 1], id) - width;
    }
    return s;
  }

  /**
   * Põe acima de `personId` (já desenhado) os irmãos e os pais dele, e repete
   * para cima. Tudo cresce para o lado `dir` (-1 esquerda, 1 direita): os
   * irmãos encostam por fora, e os pais ficam sobre a fileira de irmãos — ou,
   * se o lugar já estiver tomado, um pouco mais para fora.
   */
  function ascend(block: Block, personId: string, dir: 1 | -1) {
    const person = byId.get(personId);
    if (!person) return;
    const band = block.band.get(personId)!;
    const parents = [person.motherId, person.fatherId].filter(
      (id): id is string => inLayout(id) && !placed.has(id),
    );
    // Os irmãos (inteiros ou por um lado só) mesmo quando os pais não estão desenhados ainda.
    const siblings = new Set<string>();
    for (const parentId of [person.fatherId, person.motherId]) {
      if (!inLayout(parentId)) continue;
      for (const sib of childrenOf.get(parentId) ?? []) if (sib !== personId && !placed.has(sib)) siblings.add(sib);
    }
    if (parents.length === 0 && siblings.size === 0) return;

    // Lidos da esquerda para a direita, por ordem de nascimento, com a pessoa na ponta de dentro.
    const ordered = [...siblings].sort(byBirth);
    const outward = dir === 1 ? ordered : ordered.reverse();
    const own = block.x.get(personId)!;
    let lo = own;
    let hi = own;
    for (const sibId of outward) {
      if (placed.has(sibId)) continue;
      const units = kidUnits([sibId], band);
      for (const unit of units) {
        attachOutward(block, unit.block, dir, own + dir * minGap);
        for (const id of unit.topIds) {
          const x = block.x.get(id)!;
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
      }
    }
    if (parents.length === 0) return;

    // O casal de pais: quem tem mais família acima fica na ponta de fora.
    let couple = parents;
    if (parents.length === 2) {
      const [mother, father] = parents;
      const sm = familySize(mother);
      const sf = familySize(father);
      const outer = sm === sf ? (dir === -1 ? mother : father) : sm > sf ? mother : father;
      const inner = outer === mother ? father : mother;
      couple = dir === -1 ? [outer, inner] : [inner, outer];
    }
    const center = (lo + hi) / 2;
    const above = band - 1;
    const start = freeSpot(block, above, couple, center - ((couple.length - 1) * minGap) / 2, dir);
    couple.forEach((id, i) => {
      block.put(id, start + i * minGap, above);
      placed.add(id);
    });

    // De fora para dentro: os irmãos de quem está na ponta de fora encostam nele.
    const order = dir === -1 ? couple : [...couple].reverse();
    for (const id of order) ascend(block, id, dir);
  }

  // ─── Montagem ──────────────────────────────────────────────────────────────

  const main = new Block();
  const central = centralId ? byId.get(centralId) : undefined;
  if (central) {
    const mother = inLayout(central.motherId) ? central.motherId : null;
    const father = inLayout(central.fatherId) ? central.fatherId : null;
    const root = mother ?? father;
    if (root) {
      main.absorb(descend(root, -1), 0);
      if (mother && !main.x.has(father ?? '') && father) {
        // Pai e mãe sem filho em comum desenhado: o pai entra encostado à direita.
        attachOutward(main, descend(father, -1), 1, 0);
      }
      if (mother) ascend(main, mother, -1);
      if (father && main.x.has(father)) ascend(main, father, 1);
      if (!main.x.has(central.id)) attachOutward(main, descend(central.id, 0), 1, 0);
    } else {
      main.absorb(descend(central.id, 0), 0);
    }
    // Irmãos por parte só de um lado cujo pai/mãe não está desenhado.
    ascend(main, central.id, 1);
  }

  // Quem sobrou (sem pessoa central, ou ligado por um caminho que a montagem
  // acima não percorre) entra como árvores soltas, à direita.
  for (const p of people) {
    if (placed.has(p.id)) continue;
    let top = p.id;
    const climbed = new Set<string>([top]);
    for (;;) {
      const cur = byId.get(top)!;
      const up = [cur.fatherId, cur.motherId].find((id) => inLayout(id) && !placed.has(id) && !climbed.has(id));
      if (!up) break;
      climbed.add(up);
      top = up;
    }
    // A geração vem de quem já está desenhado e é parente direto; sem ninguém, a da pessoa central.
    const t = byId.get(top)!;
    const partnerBand = (partnersOf.get(top) ?? []).map((q) => main.band.get(q.id)).find((b) => b !== undefined);
    const childBand = (childrenOf.get(top) ?? []).map((c) => main.band.get(c)).find((b) => b !== undefined);
    const parentBand = [t.fatherId, t.motherId].map((id) => (id ? main.band.get(id) : undefined)).find((b) => b !== undefined);
    const band = partnerBand ?? (childBand !== undefined ? childBand - 1 : parentBand !== undefined ? parentBand + 1 : 0);
    const piece = descend(top, band);
    ascend(piece, top, 1);
    if (main.empty) main.absorb(piece, 0);
    else attachOutward(main, piece, 1, Math.max(...main.x.values()) + minGap * 2);
  }

  const positions = new Map<string, { x: number; y: number }>();
  for (const [id, x] of main.x) {
    const band = main.band.get(id)!;
    positions.set(id, { x, y: band * rowStep + (stackRowOf.get(id) ?? 0) * stackRowStep });
  }
  return { positions, stackRowOf };
}
