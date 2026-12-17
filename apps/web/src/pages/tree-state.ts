import type { Person } from '@kindred/types';

/*
 * O que está aberto na árvore, lembrado entre visitas (ADR-032).
 *
 * Antes, cada visita começava do zero: só o card da pessoa central, num canvas
 * vazio, e o que a pessoa tinha aberto da última vez se perdia ao recarregar.
 * Agora o ponto de partida já é uma árvore — os pais e os irmãos — e o que for
 * aberto fica guardado no navegador, por pessoa central (trocar quem é o centro
 * troca a árvore inteira, então o que estava aberto para outra não serve).
 */

export interface TreeState {
  expandedParents: Set<string>;
  expandedSideDown: Set<string>;
  includeSiblings: boolean;
  /** "Só parentes de sangue" ligado: some quem entrou na família por união. */
  bloodOnly: boolean;
}

const KEY_PREFIX = 'kindred.arvore.';

/** O começo de toda árvore: os pais da pessoa central abertos (e, com eles, os irmãos). */
export function defaultTreeState(people: Person[]): TreeState {
  const central = people.find((p) => p.isCentralUser);
  const hasParents = Boolean(central && (central.fatherId || central.motherId));
  return {
    expandedParents: new Set(central && hasParents ? [central.id] : []),
    expandedSideDown: new Set(),
    includeSiblings: true,
    bloodOnly: false,
  };
}

/** É o estado de partida? Decide se o botão diz "Abrir tudo" ou "Recolher tudo". */
export function isDefaultExpansion(state: Pick<TreeState, 'expandedParents' | 'expandedSideDown'>, people: Person[]) {
  const base = defaultTreeState(people);
  return (
    state.expandedSideDown.size === 0 &&
    state.expandedParents.size === base.expandedParents.size &&
    [...state.expandedParents].every((id) => base.expandedParents.has(id))
  );
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadTreeState(people: Person[]): TreeState {
  const base = defaultTreeState(people);
  const central = people.find((p) => p.isCentralUser);
  const raw = central ? storage()?.getItem(KEY_PREFIX + central.id) : null;
  if (!raw) return base;
  try {
    const saved = JSON.parse(raw) as {
      parents?: string[];
      side?: string[];
      siblings?: boolean;
      blood?: boolean;
      /** Do antigo "Com cônjuges", que o filtro de sangue substituiu. */
      spouses?: boolean;
    };
    // Quem foi apagado desde a última visita sai da lista sem quebrar nada.
    const known = new Set(people.map((p) => p.id));
    const keep = (ids: unknown) =>
      new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && known.has(id)) : []);
    return {
      expandedParents: keep(saved.parents),
      expandedSideDown: keep(saved.side),
      includeSiblings: saved.siblings ?? true,
      // Quem tinha desligado os cônjuges queria a árvore sem quem entra por casamento.
      bloodOnly: saved.blood ?? saved.spouses === false,
    };
  } catch {
    return base;
  }
}

export function saveTreeState(people: Person[], state: TreeState) {
  const central = people.find((p) => p.isCentralUser);
  if (!central) return;
  try {
    storage()?.setItem(
      KEY_PREFIX + central.id,
      JSON.stringify({
        parents: [...state.expandedParents],
        side: [...state.expandedSideDown],
        siblings: state.includeSiblings,
        blood: state.bloodOnly,
      }),
    );
  } catch {
    // Navegação privada ou cota cheia: a árvore funciona igual, só não lembra.
  }
}
