import type { Edge, Node } from 'reactflow';
import type { Person, UnionStatus } from '@kindred/types';
import { photoUrl } from '../photo';
import { placePeople } from './tree-placement';

// ─── Constantes ───────────────────────────────────────────────────────────────

export const NODE_W = 210;
export const NODE_H = 76;
const RANK_SEP = 72;
// Largo o bastante para a linha do casal aparecer ao lado do botão "+N" centrado na borda.
const HORIZONTAL_NODE_GAP = 36;

/** Distância mínima entre dois nós do mesmo rank — e o passo do casal. */
const MIN_GAP = NODE_W + HORIZONTAL_NODE_GAP;

/**
 * Distância entre duas famílias nucleares diferentes no mesmo rank — maior que
 * `MIN_GAP` de propósito, para o agrupamento familiar ficar visível (~1.5×,
 * decisão de produto, não é arredondamento técnico).
 */
export const FAMILY_GAP = Math.round(MIN_GAP * 1.5);

/**
 * As cores das arestas são `var(...)` em vez de hex porque elas viram `style` inline no SVG do
 * reactflow — e estilo inline resolve custom property normalmente, então a linha troca de cor junto
 * com o tema sem o layout saber que tema existe (ADR-015).
 */
export const EDGE_COLORS = {
  father: { normal: 'var(--tree-edge-father)', highlighted: 'var(--tree-edge-father-on)' },
  mother: { normal: 'var(--tree-edge-mother)', highlighted: 'var(--tree-edge-mother-on)' },
  union: { normal: 'var(--tree-edge-union)', highlighted: 'var(--tree-edge-union-on)' },
  unionEnded: { normal: 'var(--tree-edge-ended)', highlighted: 'var(--tree-edge-ended-on)' },
} as const;

/** Prefixos dos ids de aresta — é por eles que o hover sabe recolorir cada tipo. */
const EDGE_PREFIX = { father: 'ef-', mother: 'em-', union: 'eu-' } as const;

export function isUnionEdge(edgeId: string) {
  return edgeId.startsWith(EDGE_PREFIX.union);
}

export function parentEdgeStyle(edgeId: string, highlighted: boolean) {
  const colors = edgeId.startsWith(EDGE_PREFIX.father) ? EDGE_COLORS.father : EDGE_COLORS.mother;
  return {
    stroke: highlighted ? colors.highlighted : colors.normal,
    strokeWidth: highlighted ? 3.2 : 2,
  };
}

export function unionEdgeStyle(ended: boolean, highlighted: boolean) {
  const colors = ended ? EDGE_COLORS.unionEnded : EDGE_COLORS.union;
  return {
    stroke: highlighted ? colors.highlighted : colors.normal,
    strokeWidth: highlighted ? 3.2 : 2,
    strokeDasharray: ended ? '6 5' : undefined,
  };
}

// ─── Dados do nó ──────────────────────────────────────────────────────────────

export interface NodeData {
  id: string;
  name: string;
  sex?: string | null;
  photoUrl?: string | null;
  kinshipDegree?: string | null;
  birthDate?: string | null;
  deathDate?: string | null;
  deceased: boolean;
  isCentralUser: boolean;
  hasParents: boolean;
  parentsExpanded: boolean;
  onToggleParents: (personId: string) => void;
  hasSideDown: boolean;
  /**
   * Quantos parentes de sangue o botão lateral traria — irmãos, tios, primos e a
   * descendência deles que ainda não estão desenhados. É o número do botão: numa
   * família de nove tios, saber que "↔" abre 40 pessoas muda a decisão de abrir.
   */
  hiddenSideDownCount: number;
  /** Pai e mãe cadastrados que ainda não estão desenhados (0, 1 ou 2). */
  hiddenParentsCount: number;
  /**
   * Em que fileira da pilha de irmãos a pessoa ficou: 0 é a fileira da
   * geração; 1 e 2 são as de baixo, numa família grande (ADR-031). A linha de
   * filiação de quem está embaixo desce pelo vão ao lado da coluna.
   */
  stackRow: number;
  sideDownExpanded: boolean;
  onToggleSideDown: (personId: string) => void;
  isHovered: boolean;
  isParentOfHovered: boolean;
  isChildOfHovered: boolean;
  isPartnerOfHovered: boolean;
}

// ─── Uniões ───────────────────────────────────────────────────────────────────

/** Uma união vista de fora, sem lado: a API entrega uma cópia para cada parceiro. */
interface UnionLink {
  id: string;
  aId: string;
  bId: string;
  status: UnionStatus;
}

function collectUnions(people: Person[]): UnionLink[] {
  const byId = new Map<string, UnionLink>();
  for (const person of people) {
    for (const union of person.unions ?? []) {
      if (byId.has(union.id)) continue;
      byId.set(union.id, {
        id: union.id,
        aId: person.id,
        bId: union.partnerId,
        status: union.status,
      });
    }
  }
  return [...byId.values()];
}

/**
 * Os pares que o layout mantém juntos sem haver união registrada: pai e mãe do
 * mesmo filho visível. Não são uniões — não viram linha desenhada, e o `status`
 * só existe porque o resto do layout ordena por ele — são a família nuclear que
 * o `fatherId|motherId` já define (a mesma chave do ADR-020) chegando também ao
 * posicionamento do casal.
 */
function coParentLinks(people: Person[], visibleIds: Set<string>, unions: UnionLink[]): UnionLink[] {
  const known = new Set(unions.map((u) => [u.aId, u.bId].sort().join('|')));
  const links = new Map<string, UnionLink>();
  for (const p of people) {
    const { fatherId, motherId } = p;
    if (!fatherId || !motherId) continue;
    if (!visibleIds.has(fatherId) || !visibleIds.has(motherId)) continue;
    const key = [fatherId, motherId].sort().join('|');
    if (known.has(key) || links.has(key)) continue;
    links.set(key, { id: `co-${key}`, aId: fatherId, bId: motherId, status: 'CURRENT' });
  }
  return [...links.values()];
}

/** Cônjuges de cada pessoa, na ordem em que a API os devolveu. */
function partnerIdsByPerson(unions: UnionLink[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const add = (from: string, to: string) => {
    if (!map.has(from)) map.set(from, []);
    map.get(from)!.push(to);
  };
  for (const union of unions) {
    add(union.aId, union.bId);
    add(union.bId, union.aId);
  }
  return map;
}

// ─── Quem aparece ─────────────────────────────────────────────────────────────

/**
 * Os parentes de sangue da pessoa central: ela, todos os ascendentes dela e toda
 * a descendência de cada um deles — irmãos, meios-irmãos, tios, primos,
 * sobrinhos, filhos e netos. Quem entra na família só por união (o cônjuge, o
 * marido da tia, a esposa do primo, a mãe da meia-irmã) fica de fora, e a
 * família dele também. É o mesmo "sobe até o ancestral comum, depois desce" do
 * RN-004, sem o limite de passos: um primo de 5º grau continua sendo de sangue.
 *
 * Sem pessoa central não há em relação a quem medir: devolve `null` (sem filtro).
 */
export function bloodRelatives(people: Person[]): Set<string> | null {
  const central = people.find((p) => p.isCentralUser);
  if (!central) return null;
  const byId = new Map(people.map((p) => [p.id, p]));
  const childrenOf = new Map<string, string[]>();
  for (const p of people) {
    for (const pid of [p.fatherId, p.motherId]) {
      if (!pid) continue;
      if (!childrenOf.has(pid)) childrenOf.set(pid, []);
      childrenOf.get(pid)!.push(p.id);
    }
  }

  const ancestors = [central.id];
  const seenUp = new Set(ancestors);
  for (let head = 0; head < ancestors.length; head++) {
    const person = byId.get(ancestors[head]);
    for (const pid of [person?.fatherId, person?.motherId]) {
      if (!pid || !byId.has(pid) || seenUp.has(pid)) continue;
      seenUp.add(pid);
      ancestors.push(pid);
    }
  }

  const blood = new Set<string>();
  const down = [...ancestors];
  while (down.length > 0) {
    const id = down.pop()!;
    if (blood.has(id)) continue;
    blood.add(id);
    down.push(...(childrenOf.get(id) ?? []));
  }
  return blood;
}

export interface VisiblePeople {
  people: Person[];
  /**
   * Quem está na árvore atravessando uma união: o cônjuge e, se ele for
   * expandido, a família dele (sogro, cunhado, avó do cônjuge). Esse pessoal
   * anda junto no layout — ver `inLawGroups`.
   */
  inLawIds: Set<string>;
}

export function buildVisiblePeople(
  people: Person[],
  expandedParents: Set<string>,
  expandedSideDown: Set<string>,
  includeSiblings: boolean,
): VisiblePeople {
  const pmap = new Map(people.map((p) => [p.id, p]));
  const childrenOf = new Map<string, Set<string>>();
  for (const p of people) {
    for (const pid of [p.fatherId, p.motherId]) {
      if (!pid) continue;
      if (!childrenOf.has(pid)) childrenOf.set(pid, new Set());
      childrenOf.get(pid)!.add(p.id);
    }
  }

  const visible = new Set<string>();
  const central = people.find((p) => p.isCentralUser);

  function addDescendants(id: string, seen = new Set<string>()) {
    if (seen.has(id)) return;
    seen.add(id);
    visible.add(id);
    for (const childId of childrenOf.get(id) ?? []) addDescendants(childId, seen);
  }

  function addAncestors(id: string) {
    const person = pmap.get(id);
    if (!person || !expandedParents.has(id)) return;
    for (const pid of [person.fatherId, person.motherId]) {
      if (!pid || !pmap.has(pid)) continue;
      visible.add(pid);
      addAncestors(pid);
    }
  }

  function addSiblingsAndCousinBranches(id: string) {
    const person = pmap.get(id);
    if (!person) return;

    // Irmaos: mesmos pais.
    for (const pid of [person.fatherId, person.motherId]) {
      if (!pid) continue;
      for (const siblingId of childrenOf.get(pid) ?? []) {
        if (siblingId === id) continue;
        visible.add(siblingId);
        addDescendants(siblingId);
      }
    }

    // Primos: filhos dos irmaos de pai/mae (incluindo descendentes desses ramos).
    for (const parentId of [person.fatherId, person.motherId]) {
      if (!parentId) continue;
      const parent = pmap.get(parentId);
      if (!parent) continue;
      visible.add(parentId);

      for (const grandParentId of [parent.fatherId, parent.motherId]) {
        if (!grandParentId) continue;
        visible.add(grandParentId);

        for (const auntUncleId of childrenOf.get(grandParentId) ?? []) {
          if (auntUncleId === parentId) continue;
          visible.add(auntUncleId);
          addDescendants(auntUncleId);
        }
      }
    }
  }

  if (central) {
    addDescendants(central.id);
    addAncestors(central.id);
    for (const id of [...visible]) addAncestors(id);
  } else {
    // Fallback sem central: mantém apenas pessoas com algum vínculo familiar.
    for (const p of people) {
      if (p.fatherId || p.motherId || childrenOf.has(p.id)) visible.add(p.id);
    }
  }

  // Com os pais da pessoa central abertos, os irmãos dela vêm junto: "Com
  // irmãos" ligado e a árvore mostrando só os pais, sem os irmãos, parecia
  // filho único. Tios e primos continuam esperando o botão lateral.
  if (includeSiblings && central && expandedParents.has(central.id)) {
    for (const pid of [central.fatherId, central.motherId]) {
      if (!pid) continue;
      for (const siblingId of childrenOf.get(pid) ?? []) addDescendants(siblingId);
    }
  }

  // Expansao lateral + para baixo aplicada apenas em nos visiveis.
  if (includeSiblings) {
    for (const id of expandedSideDown) {
      if (!visible.has(id)) continue;
      addSiblingsAndCousinBranches(id);
    }
  }

  // Cônjuges por último, sobre quem o sangue já trouxe: assim o cônjuge de alguém
  // que só apareceu numa expansão também aparece.
  const inLawIds = new Set<string>();
  const partnersOf = partnerIdsByPerson(collectUnions(people));
  const addPartners = (ids: string[]) => {
    for (const id of ids) {
      for (const partnerId of partnersOf.get(id) ?? []) {
        if (!pmap.has(partnerId) || visible.has(partnerId)) continue;
        visible.add(partnerId);
        inLawIds.add(partnerId);
      }
    }
  };

  addPartners([...visible]);

  // A família do cônjuge só entra quando ele é expandido: a árvore é de sangue,
  // e trazer a linha do sogro sem pedir dobraria o tamanho dela (RN-013 dá o
  // nome — sogro, cunhado —, mas quem decide se aparece é quem está olhando).
  const before = new Set(visible);
  for (const id of [...inLawIds]) {
    addAncestors(id);
    if (includeSiblings && expandedSideDown.has(id)) {
      addSiblingsAndCousinBranches(id);
    }
  }
  const inLawFamily = [...visible].filter((id) => !before.has(id));
  for (const id of inLawFamily) inLawIds.add(id);

  // Mais uma volta, para o cunhado não aparecer sozinho enquanto todo o resto
  // da árvore aparece em casal. Só uma: a lista percorrida não cresce de novo.
  addPartners(inLawFamily);

  return { people: people.filter((p) => visible.has(p.id)), inLawIds };
}

// ─── Layout ───────────────────────────────────────────────────────────────────

export interface LayoutOptions {
  people: Person[];
  expandedParents: Set<string>;
  expandedSideDown: Set<string>;
  includeSiblings: boolean;
  /**
   * "Só parentes de sangue": a árvore fica só com quem tem laço de sangue com a
   * pessoa central — ver `bloodRelatives`. Marido de tia, esposa de primo, a mãe
   * da meia-irmã e o próprio cônjuge saem, e com eles as uniões.
   */
  bloodOnly: boolean;
  onToggleParents: (personId: string) => void;
  onToggleSideDown: (personId: string) => void;
}

/** A caixa de um grupo de irmãos, no mesmo espaço de `node.position` (ADR-023). */
export interface FamilyGroup {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** De onde desce a chave até a fileira: o meio do casal, na base dos cards dele. */
  stem?: { x: number; y: number };
}

export function computeLayout({
  people: everyone,
  expandedParents,
  expandedSideDown,
  includeSiblings,
  bloodOnly,
  onToggleParents,
  onToggleSideDown,
}: LayoutOptions): { nodes: Node[]; edges: Edge[]; familyGroups: FamilyGroup[] } {
  // O filtro age antes de tudo: quem não é de sangue some do universo do layout,
  // e não só do desenho — assim os números dos botões ("+3", pais escondidos)
  // também não contam o tio por casamento nem a família dele.
  const blood = bloodOnly ? bloodRelatives(everyone) : null;
  const allPeople = blood ? everyone.filter((p) => blood.has(p.id)) : everyone;
  const { people: visiblePeople } = buildVisiblePeople(allPeople, expandedParents, expandedSideDown, includeSiblings);
  const allPeopleById = new Map(allPeople.map((p) => [p.id, p]));
  const allChildrenOf = new Map<string, Set<string>>();
  for (const p of allPeople) {
    for (const pid of [p.fatherId, p.motherId]) {
      if (!pid) continue;
      if (!allChildrenOf.has(pid)) allChildrenOf.set(pid, new Set());
      allChildrenOf.get(pid)!.add(p.id);
    }
  }
  const visibleIds = new Set(visiblePeople.map((p) => p.id));
  // Famílias grandes: os irmãos "folha" (sem cônjuge nem filho desenhados) de
  // uma fileira longa vão para fileiras de baixo, em colunas (ADR-031). Quem
  // empilha sai do layout inteiro — posicionamento, casais, espaçamento — e volta no fim,
  // pendurado na coluna de um irmão que ficou.
  const stacks = planStacks(visiblePeople, visibleIds, allChildrenOf, collectUnions(allPeople));
  const riderIds = new Set(stacks.flatMap((stack) => stack.riders));
  const people = visiblePeople.filter((p) => !riderIds.has(p.id));
  const layoutIds = new Set(people.map((p) => p.id));
  const hiddenInSubtreeCache = new Map<string, boolean>();

  const edges: Edge[] = [];
  for (const p of visiblePeople) {
    for (const [parentId, prefix] of [
      [p.fatherId, EDGE_PREFIX.father],
      [p.motherId, EDGE_PREFIX.mother],
    ] as const) {
      if (!parentId || !layoutIds.has(parentId)) continue;
      edges.push({
        id: `${prefix}${parentId}-${p.id}`,
        source: parentId,
        target: p.id,
        type: 'smoothstep',
        style: parentEdgeStyle(prefix, false),
      });
    }
  }

  const central = people.find((p) => p.isCentralUser);
  const unions = collectUnions(allPeople).filter((u) => layoutIds.has(u.aId) && layoutIds.has(u.bId));
  // O que o layout trata como casal é mais que a união registrada: quem tem um
  // filho em comum também anda junto (ADR-022). Na base real, **todos** os
  // filhos com pai e mãe cadastrados têm os pais sem união nenhuma registrada.
  // A união segue sendo o único dado que vira linha de união desenhada.
  const couples = [...unions, ...coParentLinks(people, layoutIds, unions)];
  const nodeGap = makeGapRule(allPeopleById, couples);
  const { positions: layoutPos, stackRowOf } = placePeople({
    people,
    couples: couples.map((c) => ({ aId: c.aId, bId: c.bId, ended: c.status === 'ENDED' })),
    stacks,
    centralId: central?.id ?? null,
    gapBetween: nodeGap,
    minGap: MIN_GAP,
    rowStep: NODE_H + RANK_SEP,
    stackRowStep: STACK_ROW_H,
  });
  resolveOverlaps(layoutPos);
  const familyGroups = buildFamilyGroups(visiblePeople, layoutPos);

  // As arestas de união saem depois do layout porque quem é fonte e quem é alvo
  // depende de quem ficou à esquerda.
  for (const union of unions) {
    const a = layoutPos.get(union.aId);
    const b = layoutPos.get(union.bId);
    if (!a || !b) continue;
    const [leftId, rightId] = a.x <= b.x ? [union.aId, union.bId] : [union.bId, union.aId];
    edges.push({
      id: `${EDGE_PREFIX.union}${union.id}`,
      source: leftId,
      sourceHandle: 'spouse-right',
      target: rightId,
      targetHandle: 'spouse-left',
      type: 'straight',
      style: unionEdgeStyle(union.status === 'ENDED', false),
    });
  }

  function subtreeHasHiddenNodes(rootId: string): boolean {
    const cached = hiddenInSubtreeCache.get(rootId);
    if (cached !== undefined) return cached;

    const visited = new Set<string>();
    function dfs(id: string): boolean {
      if (visited.has(id)) return false;
      visited.add(id);
      if (!visibleIds.has(id)) return true;
      for (const childId of allChildrenOf.get(id) ?? []) {
        if (dfs(childId)) return true;
      }
      return false;
    }

    const result = dfs(rootId);
    hiddenInSubtreeCache.set(rootId, result);
    return result;
  }

  const nodes: Node[] = visiblePeople.map((p) => {
    const n = layoutPos.get(p.id);
    const hasParents = Boolean(p.fatherId || p.motherId);

    let hasSideDown = false;
    if (includeSiblings) {
      for (const pid of [p.fatherId, p.motherId]) {
        if (!pid) continue;
        const siblings = allChildrenOf.get(pid);
        if (siblings && [...siblings].some((sid) => sid !== p.id && !visibleIds.has(sid))) {
          hasSideDown = true;
          break;
        }
      }

      if (!hasSideDown) {
        for (const parentId of [p.fatherId, p.motherId]) {
          if (!parentId) continue;
          const parent = allPeopleById.get(parentId);
          if (!parent) continue;
          for (const grandParentId of [parent.fatherId, parent.motherId]) {
            if (!grandParentId) continue;
            const auntUncles = allChildrenOf.get(grandParentId);
            if (auntUncles && [...auntUncles].some((id) => id !== parentId && subtreeHasHiddenNodes(id))) {
              hasSideDown = true;
              break;
            }
          }
          if (hasSideDown) break;
        }
      }
    }

    // Já aberto e sem mais nada escondido: o botão continua, para dar para recolher só esse lado.
    const sideOpen = expandedSideDown.has(p.id);
    const hiddenSideDownCount = hasSideDown
      ? countHidden(sideDownReach(p.id, allPeopleById, allChildrenOf), visibleIds)
      : 0;
    const hiddenParentsCount = [p.fatherId, p.motherId].filter(
      (pid) => pid && allPeopleById.has(pid) && !visibleIds.has(pid),
    ).length;

    const data: NodeData = {
      id: p.id,
      name: p.name,
      sex: p.sex,
      photoUrl: photoUrl(p),
      kinshipDegree: p.kinshipDegree,
      birthDate: p.birthDate,
      deathDate: p.deathDate,
      deceased: p.deceased,
      isCentralUser: p.isCentralUser,
      hasParents,
      parentsExpanded: expandedParents.has(p.id),
      onToggleParents,
      hasSideDown: hasSideDown || sideOpen,
      hiddenSideDownCount,
      hiddenParentsCount,
      stackRow: stackRowOf.get(p.id) ?? 0,
      sideDownExpanded: expandedSideDown.has(p.id),
      onToggleSideDown,
      isHovered: false,
      isParentOfHovered: false,
      isChildOfHovered: false,
      isPartnerOfHovered: false,
    };

    return {
      id: p.id,
      type: 'person',
      position: n ? { x: n.x - NODE_W / 2, y: n.y - NODE_H / 2 } : { x: 0, y: 0 },
      data,
    };
  });

  return { nodes, edges, familyGroups };
}

/**
 * A rede de segurança contra card em cima de card (ADR-031). O empacotamento
 * por família (ADR-022) zera as sobreposições nos casos que os testes cobrem,
 * mas na base real com "Abrir tudo" ainda sobravam onze pares — sogros e tios-avós
 * pousando no mesmo lugar. Aqui cada geração é corrigida com o mesmo PAVA do
 * alinhamento (`solvePositions`): todo mundo quer ficar onde está, a distância
 * mínima é `MIN_GAP`, e só quem está apertado se mexe — dividindo o aperto
 * para os dois lados, sem trocar a ordem de ninguém.
 */
function resolveOverlaps(layoutPos: Positions) {
  const rows = new Map<number, string[]>();
  for (const [id, pos] of layoutPos) {
    const y = Math.round(pos.y);
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y)!.push(id);
  }
  for (const ids of rows.values()) {
    if (ids.length < 2) continue;
    ids.sort((a, b) => layoutPos.get(a)!.x - layoutPos.get(b)!.x || a.localeCompare(b));
    const tight = ids.some((id, i) => i > 0 && layoutPos.get(id)!.x - layoutPos.get(ids[i - 1])!.x < MIN_GAP - 0.5);
    if (!tight) continue;
    const centers = solvePositions(
      ids.map((id) => ({ desired: layoutPos.get(id)!.x, weight: 1 })),
      ids.slice(1).map(() => MIN_GAP),
    );
    ids.forEach((id, i) => {
      layoutPos.get(id)!.x = centers[i];
    });
  }
}

// ─── Pilhas de irmãos (ADR-031) ───────────────────────────────────────────────

/**
 * A partir de quantas pessoas desenhadas a árvore empilha irmãos. Abaixo disso
 * a família cabe em fileira e fica mais fácil de ler assim — pilha é remédio
 * para largura, e família pequena não tem esse problema.
 */
export const STACK_MIN_VISIBLE = 25;
/** Quantos irmãos folha, numa família só, fazem valer a pena empilhar. */
export const STACK_MIN_LEAVES = 4;
/** Distância vertical entre uma fileira da pilha e a próxima. */
export const STACK_ROW_H = NODE_H + 34;

export interface SiblingStack {
  /** Os irmãos que ficam na fileira da geração e dão as colunas, na ordem de nascimento. */
  heads: string[];
  /** Os que descem, na ordem de nascimento; preenchem fileira por fileira. */
  riders: string[];
  rows: number;
}

function birthKey(p: Person): string {
  return p.birthDate ?? '9999';
}

/**
 * Quais famílias empilham e como. Só irmãos **folha** empilham — sem cônjuge e
 * sem filho desenhados —, porque não há nada pendurado neles: quem tem família
 * fica na fileira, onde o alinhamento de gerações (ADR-021) precisa dele. A
 * pessoa central nunca desce.
 */
export function planStacks(
  people: Person[],
  visibleIds: Set<string>,
  childrenOf: Map<string, Set<string>>,
  unions: { aId: string; bId: string }[],
): SiblingStack[] {
  if (people.length < STACK_MIN_VISIBLE) return [];
  const partnered = new Set<string>();
  for (const u of unions) {
    if (visibleIds.has(u.aId) && visibleIds.has(u.bId)) {
      partnered.add(u.aId);
      partnered.add(u.bId);
    }
  }
  const isLeaf = (p: Person) =>
    !partnered.has(p.id) && ![...(childrenOf.get(p.id) ?? [])].some((c) => visibleIds.has(c));

  const families = new Map<string, Person[]>();
  for (const p of people) {
    const visibleParent = [p.fatherId, p.motherId].some((id) => id && visibleIds.has(id));
    if (!visibleParent || !isLeaf(p)) continue;
    const key = personalFamilyKey(p);
    if (!families.has(key)) families.set(key, []);
    families.get(key)!.push(p);
  }

  const stacks: SiblingStack[] = [];
  for (const leaves of families.values()) {
    if (leaves.length < STACK_MIN_LEAVES) continue;
    const rows = leaves.length >= 6 ? 3 : 2;
    const cols = Math.ceil(leaves.length / rows);
    const ordered = [...leaves].sort((a, b) => birthKey(a).localeCompare(birthKey(b)));
    // A pessoa central fica em cima: entra no lugar do último da primeira fileira.
    const centralIndex = ordered.findIndex((p) => p.isCentralUser);
    if (centralIndex >= cols) {
      const [central] = ordered.splice(centralIndex, 1);
      ordered.splice(cols - 1, 0, central);
    }
    stacks.push({
      heads: ordered.slice(0, cols).map((p) => p.id),
      riders: ordered.slice(cols).map((p) => p.id),
      rows,
    });
  }
  return stacks;
}

/**
 * Quem a expansão lateral de `id` alcança, com a mesma regra de
 * `addSiblingsAndCousinBranches` em `buildVisiblePeople`: irmãos e a descendência
 * deles; pais, avós, tios e a descendência dos tios. Sem cônjuges — o número do
 * botão conta sangue, que é o que a expansão promete.
 */
export function sideDownReach(
  id: string,
  peopleById: Map<string, Person>,
  childrenOf: Map<string, Set<string>>,
): Set<string> {
  const reach = new Set<string>();
  const descend = (rootId: string) => {
    const stack = [rootId];
    while (stack.length) {
      const current = stack.pop()!;
      if (reach.has(current)) continue;
      reach.add(current);
      for (const child of childrenOf.get(current) ?? []) stack.push(child);
    }
  };
  const person = peopleById.get(id);
  if (!person) return reach;
  for (const parentId of [person.fatherId, person.motherId]) {
    if (!parentId) continue;
    for (const siblingId of childrenOf.get(parentId) ?? []) {
      if (siblingId !== id) descend(siblingId);
    }
    const parent = peopleById.get(parentId);
    if (!parent) continue;
    reach.add(parentId);
    for (const grandParentId of [parent.fatherId, parent.motherId]) {
      if (!grandParentId) continue;
      reach.add(grandParentId);
      for (const auntUncleId of childrenOf.get(grandParentId) ?? []) {
        if (auntUncleId !== parentId) descend(auntUncleId);
      }
    }
  }
  reach.delete(id);
  return reach;
}

function countHidden(ids: Set<string>, visibleIds: Set<string>): number {
  let n = 0;
  for (const id of ids) if (!visibleIds.has(id)) n++;
  return n;
}

/**
 * Para onde a viewport deve olhar: o meio do card da pessoa central (ADR-025).
 * Não havendo pessoa central — base recém-criada, ou o filtro escondeu todo
 * mundo —, vale o primeiro nó, que é melhor que canto nenhum.
 *
 * Mora aqui, e não na página, porque é conta sobre o desenho: a página só
 * repassa o ponto para o reactflow, sem decidir nada.
 */
export function viewportTarget(nodes: Node[]): { x: number; y: number } | null {
  const central = nodes.find((node) => (node.data as NodeData | undefined)?.isCentralUser);
  const target = central ?? nodes[0];
  if (!target) return null;
  return { x: target.position.x + NODE_W / 2, y: target.position.y + NODE_H / 2 };
}

type Positions = Map<string, { x: number; y: number }>;

// ─── Agrupamento familiar ───────────────────────────────────────────────────

/**
 * A chave da família nuclear de uma pessoa: quem são os pais dela. É a mesma
 * ideia que `siblingGroups` (acima) já usa para juntar irmãos — promovida a
 * função porque `spreadRanks` e `buildFamilyGroups` precisam da mesma noção.
 * Sem pai nem mãe conhecidos, a chave é o próprio id: duas pessoas "sem
 * família" não devem virar uma família só porque as duas têm a chave vazia.
 */
function personalFamilyKey(p: Person): string {
  const key = `${p.fatherId ?? ''}|${p.motherId ?? ''}`;
  return key === '|' ? p.id : key;
}

/**
 * A distância mínima exigida entre dois vizinhos: `MIN_GAP` dentro da mesma
 * família nuclear, `FAMILY_GAP` na fronteira entre famílias diferentes
 * (ADR-020). É **mínima**, nunca máxima — uma família com muitos filhos abre o
 * espaço que precisar, e as vizinhas se afastam (ADR-022). Duas pessoas são da
 * mesma família se são irmãs (mesma `personalFamilyKey`) ou formam um casal.
 */
function makeGapRule(peopleById: Map<string, Person>, couples: UnionLink[]): (a: string, b: string) => number {
  const familyKeyOf = (id: string) => {
    const person = peopleById.get(id);
    return person ? personalFamilyKey(person) : id;
  };
  const together = new Set(couples.flatMap((u) => [`${u.aId}|${u.bId}`, `${u.bId}|${u.aId}`]));
  return (idA, idB) => {
    const keyA = familyKeyOf(idA);
    const sameFamily = (keyA !== idA && keyA === familyKeyOf(idB)) || together.has(`${idA}|${idB}`);
    return sameFamily ? MIN_GAP : FAMILY_GAP;
  };
}

/**
 * A caixa de cada grupo de irmãos — os filhos que compartilham a mesma chave de
 * família — mais o ponto de onde desce a chave genealógica: o meio do casal, uma
 * geração acima (`stem`), quando pai ou mãe está visível.
 *
 * **É a fileira de irmãos, não a família inteira com o casal dentro** (ADR-023).
 * Como cada pessoa é filha de exatamente uma família, as caixas **particionam** a
 * árvore: não existe sobreposição possível entre elas. Envolvendo o casal junto,
 * a mesma pessoa entrava em duas caixas (filha numa, mãe na seguinte) e elas se
 * cruzavam sempre — 59 pares na base real, com o fundo sutil virando um borrão.
 *
 * Irmão único não forma caixa: não há grupo para marcar em volta de uma pessoa
 * só — a linha de filiação já diz de quem ela é filha.
 */
function buildFamilyGroups(people: Person[], layoutPos: Positions): FamilyGroup[] {
  const siblingsByKey = new Map<string, string[]>();
  for (const p of people) {
    const key = personalFamilyKey(p);
    if (key === p.id || !layoutPos.has(p.id)) continue;
    if (!siblingsByKey.has(key)) siblingsByKey.set(key, []);
    siblingsByKey.get(key)!.push(p.id);
  }

  const groups: FamilyGroup[] = [];
  for (const [key, ids] of siblingsByKey) {
    if (ids.length < 2) continue;

    const boxes = ids.map((id) => layoutPos.get(id)!);
    const parents = key
      .split('|')
      .filter((parentId) => parentId && layoutPos.has(parentId))
      .map((parentId) => layoutPos.get(parentId)!);
    groups.push({
      id: key,
      minX: Math.min(...boxes.map((b) => b.x)) - NODE_W / 2,
      maxX: Math.max(...boxes.map((b) => b.x)) + NODE_W / 2,
      minY: Math.min(...boxes.map((b) => b.y)) - NODE_H / 2,
      maxY: Math.max(...boxes.map((b) => b.y)) + NODE_H / 2,
      stem:
        parents.length === 0
          ? undefined
          : {
              x: (Math.min(...parents.map((p) => p.x)) + Math.max(...parents.map((p) => p.x))) / 2,
              y: Math.max(...parents.map((p) => p.y)) + NODE_H / 2,
            },
    });
  }
  return groups;
}

/**
 * Onde cada bloco de um rank vai ficar: o mais perto possível do destino que
 * pediu (`targets`), sem violar as separações exigidas entre vizinhos
 * (`separations[i]` é a distância mínima entre os centros de `i` e `i+1`) e sem
 * trocar a ordem. É a solução exata desse problema — minimizar a soma
 * ponderada dos quadrados dos desvios sujeito a
 * `centro[i+1] - centro[i] >= separação[i]` —, obtida descontando as
 * separações acumuladas e caindo numa regressão isotônica (PAVA, "pool
 * adjacent violators"): enquanto o bloco novo quer ficar à esquerda do
 * anterior, os dois viram um pool só, na média ponderada dos dois. Um passe
 * guloso da esquerda para a direita empurraria a família inteira para um lado;
 * aqui o grupo que não cabe se divide em volta do ponto que queria.
 *
 * O peso é o que resolve empate: quem está sendo centralizado na própria
 * família pesa 1, quem só quer ficar onde está pesa `LOOSE_WEIGHT` e desliza.
 */
function solvePositions(
  targets: { desired: number; weight: number }[],
  separations: number[],
): number[] {
  const offsets = [0];
  for (let i = 1; i < targets.length; i++) {
    offsets.push(offsets[i - 1] + separations[i - 1]);
  }

  const values: number[] = [];
  const weights: number[] = [];
  const sizes: number[] = [];
  for (let i = 0; i < targets.length; i++) {
    let value = targets[i].desired - offsets[i];
    let weight = targets[i].weight;
    let size = 1;
    while (values.length > 0 && values[values.length - 1] > value) {
      const pooledValue = values.pop()!;
      const pooledWeight = weights.pop()!;
      value = (value * weight + pooledValue * pooledWeight) / (weight + pooledWeight);
      weight += pooledWeight;
      size += sizes.pop()!;
    }
    values.push(value);
    weights.push(weight);
    sizes.push(size);
  }

  const centers: number[] = [];
  for (let pool = 0; pool < values.length; pool++) {
    for (let member = 0; member < sizes[pool]; member++) {
      // Arredondado ao micropixel: a média ponderada do pool traz ruído de
      // ponto flutuante (um gap de 232 saindo 231,99999999999997), e ele se
      // acumularia rank a rank até virar uma distância "quase certa" em vez de
      // certa. Um milionésimo de pixel não muda desenho nenhum.
      centers.push(Math.round((values[pool] + offsets[centers.length]) * 1e6) / 1e6);
    }
  }
  return centers;
}
