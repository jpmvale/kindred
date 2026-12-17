import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import ReactFlow, {
  Background,
  BackgroundVariant,
  Handle,
  MiniMap,
  Position,
  ReactFlowProvider,
  getRectOfNodes,
  useEdgesState,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  useStore,
  type EdgeProps,
  type Node,
  type NodeProps,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { useLoaderData } from 'react-router-dom';
import type { Person } from '@kindred/types';
import {
  bloodRelatives,
  computeLayout,
  NODE_W,
  NODE_H,
  viewportTarget,
  type NodeData,
  type FamilyGroup,
} from './tree-layout';
import { buildDisplayEdges, lineagePath, type LineageEdgeData, type UnionEdgeData } from './tree-edges';
import { MOTION_MS, boxOf, easeOutCubic, frameAt, isStill, startBoxes, type Box } from './tree-motion';
import { immediateFamily, lineageOf, revealPlan, type Relation } from './tree-focus';
import { defaultTreeState, isDefaultExpansion, loadTreeState, saveTreeState } from './tree-state';
import { relationsOf } from './person-relations';
import PersonDetailPanel from '../components/PersonDetailPanel';
import { SearchIcon, TreeIcon } from '../components/icons';
import { parsePartialDate } from '../date';
import { MOBILE_QUERY, useMediaQuery } from '../use-media-query';

/*
 * A árvore (ADRs 009, 020–026, 031).
 *
 * O **onde** cada pessoa fica é do `tree-layout.ts`, função pura e testada. Esta
 * página cuida do resto: como o card se parece, as linhas (`tree-edges.ts`), o
 * movimento entre um desenho e o próximo (`tree-motion.ts`), quem acende quando
 * alguém é escolhido (`tree-focus.ts`) e os controles por cima do desenho.
 */

/** Abaixo deste zoom o card troca o detalhe pelo nome grande: de longe, só ele se lê. */
const FAR_ZOOM = 0.55;
/**
 * Abaixo deste, nem o nome se lê: a árvore vira mapa (ADR-032) — cada pessoa um
 * bloco da cor dela, as linhas com espessura fixa na tela, e tocar alguém leva
 * até ele. É o que "ver a árvore inteira" mostra numa família de duzentas.
 */
const MAP_ZOOM = 0.3;
/** O zoom mínimo para ler um card: abaixo dele a câmera não afasta sozinha. */
const READABLE_ZOOM = 0.55;
/** Largura do card de detalhe no desktop, com a folga — o desenho se afasta dele. */
const DETAIL_PANEL_W = 372;
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const WIDE_QUERY = '(min-width: 64rem)';

// ─── Estado de destaque, lido pelos cards e pelas linhas ─────────────────────

interface TreeUi {
  hoveredId: string | null;
  relation: Map<string, Relation>;
  /** A linhagem de quem está escolhido; `null` quando ninguém está. */
  focus: Set<string> | null;
  selectedId: string | null;
  /** De longe demais para ler: o card vira bloco e mostra o nome só no hover. */
  map: boolean;
}

const TreeUiContext = createContext<TreeUi>({
  hoveredId: null,
  relation: new Map(),
  focus: null,
  selectedId: null,
  map: false,
});

// ─── Card da pessoa ──────────────────────────────────────────────────────────

/** As pontas das linhas não aparecem: a linha já diz de onde sai e aonde chega. */
const HIDDEN_HANDLE: React.CSSProperties = {
  width: 1,
  height: 1,
  minWidth: 0,
  minHeight: 0,
  border: 'none',
  background: 'transparent',
  pointerEvents: 'none',
};

/** O ano de uma data parcial (RN-027) — `1988-05-30`, `1988-05` e `1988` dão 1988. */
function year(d?: string | null) {
  return parsePartialDate(d)?.year ?? null;
}

function sexClass(sex?: string | null) {
  if (sex === 'MALE') return 'is-male';
  if (sex === 'FEMALE') return 'is-female';
  return 'is-unknown';
}

function ChevronUp() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m6 15 6-6 6 6" />
    </svg>
  );
}

function Minus() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden>
      <path d="M6 12h12" />
    </svg>
  );
}

function Spread() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M8 7 3 12l5 5M16 7l5 5-5 5" />
    </svg>
  );
}

/** Botão sobre o card: não pode arrastar a árvore nem escolher a pessoa ao ser tocado. */
function NodeButton({
  className,
  title,
  onPress,
  children,
}: {
  className: string;
  title: string;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`tn-btn nodrag nopan ${className}`}
      title={title}
      aria-label={title}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onPress();
      }}
    >
      {children}
    </button>
  );
}

function PersonNode({ data }: NodeProps<NodeData>) {
  const d = data;
  const ui = useContext(TreeUiContext);
  const dead = Boolean(d.deceased || d.deathDate);
  const by = year(d.birthDate);
  const dy = year(d.deathDate);
  const lifespan = by ? (dy ? `${by} – ${dy}` : String(by)) : dy ? `† ${dy}` : null;
  const relation = ui.relation.get(d.id);

  const kin = d.isCentralUser ? 'Você' : (d.kinshipDegree ?? '');
  // Rótulo comprido ("Prima em 2º grau") e ano não cabem juntos: o rótulo vence.
  // Estimativa em px (11px semibold ≈ 6,3px por letra; o selo tem 14px de respiro), contra a largura
  // que sobra no card: 128px, ou 118px com o botão lateral. Contar letras soltas deixava "Prima em 3º…".
  const textRoom = d.hasSideDown ? 118 : 128;
  const showYears =
    Boolean(lifespan) && kin.length * 6.3 + 14 + 6 + (lifespan?.length ?? 0) * 6.2 <= textRoom;

  const className = [
    'tn',
    sexClass(d.sex),
    d.hasSideDown && 'has-side',
    d.isCentralUser && 'is-central',
    d.stackRow > 0 && 'is-stacked',
    dead && 'is-deceased',
    ui.hoveredId === d.id && 'is-hovered',
    relation && `is-${relation}`,
    ui.selectedId === d.id && 'is-selected',
    ui.focus && !ui.focus.has(d.id) && 'is-dimmed',
  ]
    .filter(Boolean)
    .join(' ');

  const sideTitle = d.sideDownExpanded
    ? 'Recolher irmãos, tios e primos'
    : d.hiddenSideDownCount > 0
      ? `Mostrar mais ${d.hiddenSideDownCount} ${d.hiddenSideDownCount === 1 ? 'parente' : 'parentes'}: irmãos, tios e primos`
      : 'Mostrar irmãos, tios e primos';

  return (
    <>
      <Handle type="target" position={Position.Top} id="up" style={HIDDEN_HANDLE} />
      <Handle type="target" position={Position.Left} id="spouse-left" style={HIDDEN_HANDLE} />
      <div className={className} style={{ width: NODE_W, height: NODE_H }} title={ui.map ? `${d.name}${kin ? ` · ${kin}` : ''}` : undefined}>
        <div className="tn-avatar" aria-hidden>
          {d.photoUrl ? <img src={d.photoUrl} alt="" /> : d.name.charAt(0).toUpperCase()}
        </div>
        <div className="tn-text">
          <div className="tn-name">
            {dead && <span className="tn-cross" aria-label="falecido">†</span>}
            {d.name}
          </div>
          <div className="tn-meta">
            {d.isCentralUser ? (
              <span className="tn-you">Você</span>
            ) : d.kinshipDegree ? (
              <span className="tn-kin">{d.kinshipDegree}</span>
            ) : null}
            {showYears && <span className="tn-years">{lifespan}</span>}
          </div>
        </div>

        {d.hasParents && (d.parentsExpanded || d.hiddenParentsCount > 0) && (
          <NodeButton
            className={`tn-btn-up${d.parentsExpanded ? ' is-open' : ''}`}
            title={d.parentsExpanded ? 'Recolher pais' : 'Expandir pais'}
            onPress={() => d.onToggleParents(d.id)}
          >
            {d.parentsExpanded ? <Minus /> : <ChevronUp />}
          </NodeButton>
        )}
        {d.hasSideDown && (
          <NodeButton
            className={`tn-btn-side${d.sideDownExpanded ? ' is-open' : ''}`}
            title={sideTitle}
            onPress={() => d.onToggleSideDown(d.id)}
          >
            {d.sideDownExpanded ? (
              <Minus />
            ) : (
              <>
                {d.hiddenSideDownCount > 0 ? <span className="tn-count">+{d.hiddenSideDownCount}</span> : <Spread />}
              </>
            )}
          </NodeButton>
        )}
      </div>
      <Handle type="source" position={Position.Right} id="spouse-right" style={HIDDEN_HANDLE} />
      <Handle type="source" position={Position.Bottom} id="down" style={HIDDEN_HANDLE} />
    </>
  );
}

/**
 * A fileira de irmãos, marcada por trás (ADR-023). Só decoração. A chave que
 * descia do casal virou a própria linha de filiação, que agora nasce entre os
 * dois e abre em barramento sobre a fileira (ADR-031).
 */
function FamilyGroupNode() {
  return <div className="tree-family" aria-hidden />;
}

// ─── Linhas ──────────────────────────────────────────────────────────────────

function LineageEdge({ sourceX, sourceY, targetX, targetY, target, data }: EdgeProps<LineageEdgeData>) {
  const ui = useContext(TreeUiContext);
  if (!data) return null;
  const sx = sourceX + data.originOffsetX;
  const sy = data.fromMiddle ? sourceY - NODE_H / 2 : sourceY;
  // Na pilha de irmãos, a descida vai pelo vão à esquerda da coluna (o espaço entre dois cards).
  const lane = data.stackRow > 0 ? { x: targetX - NODE_W / 2 - 11, jogY: targetY - 17 } : undefined;
  const d = lineagePath(sx, sy, sourceY + data.busDrop, targetX, targetY, lane);

  const hovered = ui.hoveredId !== null && (target === ui.hoveredId || data.parentIds.includes(ui.hoveredId));
  const inFocus = ui.focus !== null && ui.focus.has(target) && data.parentIds.some((id) => ui.focus!.has(id));
  const className = [
    'tree-line',
    (hovered || inFocus) && 'is-on',
    ui.focus && !inFocus && 'is-dimmed',
  ]
    .filter(Boolean)
    .join(' ');

  return <path className={className} d={d} fill="none" />;
}

function UnionEdge({ sourceX, sourceY, targetX, targetY, source, target, data }: EdgeProps<UnionEdgeData>) {
  const ui = useContext(TreeUiContext);
  const ended = Boolean(data?.ended);
  const implicit = Boolean(data?.implicit);
  const on = ui.hoveredId !== null && (source === ui.hoveredId || target === ui.hoveredId);
  const inFocus = ui.focus !== null && (source === ui.selectedId || target === ui.selectedId);
  const className = [
    'tree-union',
    ended && 'is-ended',
    implicit && 'is-implicit',
    (on || inFocus) && 'is-on',
    ui.focus && !inFocus && 'is-dimmed',
  ]
    .filter(Boolean)
    .join(' ');
  const mx = (sourceX + targetX) / 2;
  const my = (sourceY + targetY) / 2;
  return (
    <g className={className}>
      <path d={`M ${sourceX} ${sourceY} L ${targetX} ${targetY}`} fill="none" />
      {!ended && !implicit && <circle cx={mx} cy={my} r={3.5} />}
    </g>
  );
}

const NODE_TYPES = { person: PersonNode, familyGroup: FamilyGroupNode };
const EDGE_TYPES = { lineage: LineageEdge, union: UnionEdge };

/** Folga ao redor dos cards dentro da marca do grupo de irmãos. */
const FAMILY_GROUP_PADDING = 16;

function familyGroupNodes(familyGroups: FamilyGroup[]): Node[] {
  return familyGroups.map((g) => ({
    id: `group-${g.id}`,
    type: 'familyGroup',
    position: { x: g.minX - FAMILY_GROUP_PADDING, y: g.minY - FAMILY_GROUP_PADDING },
    style: {
      width: g.maxX - g.minX + FAMILY_GROUP_PADDING * 2,
      height: g.maxY - g.minY + FAMILY_GROUP_PADDING * 2,
      zIndex: -1,
    },
    selectable: false,
    draggable: false,
    focusable: false,
    connectable: false,
    data: {},
  }));
}

// ─── Zoom: perto ou longe ────────────────────────────────────────────────────

/** Avisa só quando o zoom cruza um limiar — e não a cada quadro do gesto. */
function ZoomLevelWatcher({ onChange }: { onChange: (level: 'near' | 'far' | 'map') => void }) {
  const level = useStore((s) => (s.transform[2] < MAP_ZOOM ? 'map' : s.transform[2] < FAR_ZOOM ? 'far' : 'near'));
  useEffect(() => onChange(level), [level, onChange]);
  return null;
}

/**
 * No mapa, a linha precisa manter a espessura na tela: o zoom do reactflow é um
 * `transform` de CSS, que `vector-effect` não desfaz. O inverso do zoom vai numa
 * variável e o CSS multiplica.
 */
function StrokeScaler({ target }: { target: React.RefObject<HTMLDivElement | null> }) {
  const zoom = useStore((s) => s.transform[2]);
  useEffect(() => {
    target.current?.style.setProperty('--tree-zoom-inv', String(1 / Math.max(zoom, 0.01)));
  }, [zoom, target]);
  return null;
}

// ─── Busca ───────────────────────────────────────────────────────────────────

function normalize(text: string) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

function TreeSearch({
  people,
  drawnIds,
  onPick,
}: {
  people: Person[];
  drawnIds: Set<string>;
  onPick: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return [];
    return people
      .filter((p) => normalize(p.name).includes(q))
      .sort((a, b) => Number(drawnIds.has(b.id)) - Number(drawnIds.has(a.id)))
      .slice(0, 8);
  }, [query, people, drawnIds]);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Element)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const pick = (id: string) => {
    onPick(id);
    setOpen(false);
    setQuery('');
    (document.activeElement as HTMLElement | null)?.blur();
  };

  return (
    <div className="tree-search" ref={wrapRef}>
      <SearchIcon size={16} className="tree-search-icon" />
      <input
        type="search"
        className="tree-search-input"
        placeholder="Buscar na árvore"
        aria-label="Buscar pessoa na árvore"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, matches.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter' && matches[active]) {
            pick(matches[active].id);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {open && query.trim() && (
        <ul className="tree-search-results" role="listbox">
          {matches.length === 0 && <li className="tree-search-empty">Ninguém com esse nome</li>}
          {matches.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                className={i === active ? 'is-active' : undefined}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(p.id)}
              >
                <span className={`tree-search-dot ${sexClass(p.sex)}${p.isCentralUser ? ' is-central' : ''}`} aria-hidden>
                  {p.name.charAt(0).toUpperCase()}
                </span>
                <span className="tree-search-name">
                  {p.name}
                  <small>
                    {p.isCentralUser ? 'Você' : p.kinshipDegree ?? ''}
                    {!drawnIds.has(p.id) && ' · abre a árvore até aqui'}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Ícones dos controles ────────────────────────────────────────────────────

function ZoomIcon({ kind }: { kind: 'in' | 'out' | 'fit' | 'me' | 'options' }) {
  const paths: Record<typeof kind, ReactNode> = {
    in: <path d="M12 5v14M5 12h14" />,
    out: <path d="M5 12h14" />,
    fit: <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />,
    me: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
        <circle cx="12" cy="12" r="7.5" />
      </>
    ),
    options: <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4" />,
  };
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {paths[kind]}
    </svg>
  );
}

// ─── Conteúdo ────────────────────────────────────────────────────────────────

function toggled(set: Set<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

function TreeContent() {
  const people = useLoaderData() as Person[];
  const { setCenter, setViewport, getViewport, getZoom, zoomIn, zoomOut, fitView } = useReactFlow();
  // Vira `true` quando o reactflow mediu todos os nós — o enquadramento inicial espera por isso (BL-15).
  const nodesInitialized = useNodesInitialized();
  const compact = useMediaQuery(MOBILE_QUERY);
  const wide = useMediaQuery(WIDE_QUERY);
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  // O que estava aberto na última visita (ou os pais e irmãos, na primeira).
  const [initial] = useState(() => loadTreeState(people));
  const [includeSiblings, setIncludeSiblings] = useState(initial.includeSiblings);
  const [bloodOnly, setBloodOnly] = useState(initial.bloodOnly);
  const [expandedParents, setExpandedParents] = useState<Set<string>>(initial.expandedParents);
  const [expandedSideDown, setExpandedSideDown] = useState<Set<string>>(initial.expandedSideDown);
  const [hoveredPersonId, setHoveredPersonId] = useState<string | null>(null);
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [zoomLevel, setZoomLevel] = useState<'near' | 'far' | 'map'>('near');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);

  useEffect(() => {
    saveTreeState(people, { expandedParents, expandedSideDown, includeSiblings, bloodOnly });
  }, [people, expandedParents, expandedSideDown, includeSiblings, bloodOnly]);
  const containerRef = useRef<HTMLDivElement>(null);

  /** O card que disparou a última mudança: é dele que a família nova sai, e é ele que fica parado na tela. */
  const [origin, setOrigin] = useState<string | null>(null);
  /** Onde cada nó está desenhado agora — inclusive no meio de uma animação. */
  const displayedRef = useRef<Map<string, Box>>(new Map());
  /** Pessoa buscada que ainda não estava desenhada: a árvore abre e, quando assentar, vai até ela. */
  const pendingRevealRef = useRef<string | null>(null);
  const framedRef = useRef(false);

  const selectedRelations = useMemo(
    () => (selectedPersonId ? relationsOf(selectedPersonId, people) : null),
    [selectedPersonId, people],
  );

  const onToggleParents = useCallback((personId: string) => {
    setOrigin(personId);
    setExpandedParents((prev) => toggled(prev, personId));
  }, []);

  const onToggleSideDown = useCallback((personId: string) => {
    setOrigin(personId);
    setExpandedSideDown((prev) => toggled(prev, personId));
  }, []);

  const layout = useMemo(
    () =>
      computeLayout({
        people,
        expandedParents,
        expandedSideDown,
        includeSiblings,
        bloodOnly,
        onToggleParents,
        onToggleSideDown,
      }),
    [people, expandedParents, expandedSideDown, includeSiblings, bloodOnly, onToggleParents, onToggleSideDown],
  );

  const empty = layout.nodes.length === 0;
  const drawnIds = useMemo(() => new Set(layout.nodes.map((node) => node.id)), [layout]);
  const centralId = useMemo(() => people.find((p) => p.isCentralUser)?.id ?? null, [people]);

  const ui = useMemo<TreeUi>(
    () => ({
      hoveredId: hoveredPersonId,
      relation: immediateFamily(hoveredPersonId, people),
      focus: selectedPersonId ? lineageOf(selectedPersonId, people) : null,
      selectedId: selectedPersonId,
      map: zoomLevel === 'map',
    }),
    [hoveredPersonId, selectedPersonId, people, zoomLevel],
  );

  /**
   * Leva a pessoa para a parte da tela que o card de detalhe não cobre — à
   * esquerda dele no desktop, acima da folha no celular. Sem `force`, só mexe
   * se ela estiver escondida ou cortada: clicar num card já visível não
   * sacode a tela.
   */
  /** A parte da tela onde o desenho aparece de fato: sem os controles e sem o card de detalhe. */
  const visibleArea = useCallback(
    (withDetail: boolean) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return null;
      if (compact) {
        if (!withDetail) return { left: 8, right: rect.width - 8, top: 64, bottom: rect.height - 64 };
        // A folha de baixo tem a altura do conteúdo: mede-se a dela, não um palpite.
        // `offsetHeight` ignora o deslizar de entrada (é `transform`), então já vale a final.
        const sheet = document.querySelector<HTMLElement>('.person-detail-panel');
        const sheetTop = sheet ? window.innerHeight - sheet.offsetHeight - rect.top : rect.height * 0.38;
        return { left: 8, right: rect.width - 8, top: 8, bottom: Math.max(96, sheetTop - 8) };
      }
      return {
        left: 16,
        right: rect.width - (withDetail ? DETAIL_PANEL_W : 16),
        top: 64,
        bottom: rect.height - 16,
      };
    },
    [compact],
  );

  const revealPerson = useCallback(
    (personId: string, opts: { force?: boolean; zoom?: number } = {}) => {
      const node = layout.nodes.find((n) => n.id === personId);
      const area = visibleArea(true);
      if (!node || !area) return;
      const viewport = getViewport();
      const zoom = opts.zoom ?? viewport.zoom;
      const cx = node.position.x + NODE_W / 2;
      const cy = node.position.y + NODE_H / 2;
      const sx = cx * zoom + viewport.x;
      const sy = cy * zoom + viewport.y;
      const halfW = (NODE_W * zoom) / 2 + 12;
      const halfH = (NODE_H * zoom) / 2 + 12;
      const visible =
        zoom === viewport.zoom &&
        sx - halfW >= area.left &&
        sx + halfW <= area.right &&
        sy - halfH >= area.top &&
        sy + halfH <= area.bottom;
      if (visible && !opts.force) return;
      const tx = (area.left + area.right) / 2;
      const ty = (area.top + area.bottom) / 2;
      setViewport({ x: tx - cx * zoom, y: ty - cy * zoom, zoom }, { duration: reducedMotion ? 0 : 450 });
    },
    [layout, getViewport, setViewport, visibleArea, reducedMotion],
  );

  /**
   * Depois de expandir, quem entrou pode ter nascido fora da tela — no celular,
   * os pais de quem está no topo sobem para trás da busca. A tela desliza o
   * mínimo para mostrar a família nova junto com o card que a trouxe; se ela não
   * couber inteira, fica centrada, mas o card de origem não sai de vista.
   */
  const revealArrivals = useCallback(
    (originId: string, arrivals: string[]) => {
      const area = visibleArea(Boolean(selectedPersonId));
      const byId = new Map(layout.nodes.map((n) => [n.id, n]));
      const origin = byId.get(originId);
      if (!area || !origin || arrivals.length === 0) return;
      const boxes = [origin, ...arrivals.map((id) => byId.get(id)).filter((n): n is Node => Boolean(n))];
      const view = getViewport();
      // Em coordenadas do desenho: a caixa de quem chegou, com o card de origem.
      const minX = Math.min(...boxes.map((n) => n.position.x));
      const maxX = Math.max(...boxes.map((n) => n.position.x + NODE_W));
      const minY = Math.min(...boxes.map((n) => n.position.y - 14));
      const maxY = Math.max(...boxes.map((n) => n.position.y + NODE_H));
      const areaW = area.right - area.left;
      const areaH = area.bottom - area.top;
      // Se a família nova não cabe, a câmera afasta — até o zoom em que um card
      // ainda se lê. Daí para baixo, ela fica centrada e o card de origem à vista.
      const fits = Math.min(areaW / (maxX - minX), areaH / (maxY - minY));
      const zoom = fits >= view.zoom ? view.zoom : Math.max(Math.min(view.zoom, READABLE_ZOOM), fits);
      const toScreen = (x: number, y: number) => ({ x: x * zoom + view.x, y: y * zoom + view.y });
      // Mantém o card de origem onde estava na tela, e então desliza o mínimo.
      const ox = origin.position.x + NODE_W / 2;
      const oy = origin.position.y + NODE_H / 2;
      const before = { x: ox * view.zoom + view.x, y: oy * view.zoom + view.y };
      const after = toScreen(ox, oy);
      let vx = view.x + (before.x - after.x);
      let vy = view.y + (before.y - after.y);
      const fitAxis = (lo: number, hi: number, oLo: number, oHi: number, aLo: number, aHi: number) => {
        let d = 0;
        if (hi - lo > aHi - aLo) d = (aLo + aHi) / 2 - (lo + hi) / 2;
        else if (lo < aLo) d = aLo - lo;
        else if (hi > aHi) d = aHi - hi;
        // O card de origem continua à vista.
        if (oLo + d < aLo) d = aLo - oLo;
        if (oHi + d > aHi) d = aHi - oHi;
        return d;
      };
      const sx = (x: number) => x * zoom + vx;
      const sy = (y: number) => y * zoom + vy;
      vx += fitAxis(sx(minX), sx(maxX), sx(origin.position.x), sx(origin.position.x + NODE_W), area.left, area.right);
      vy += fitAxis(sy(minY), sy(maxY), sy(origin.position.y - 14), sy(origin.position.y + NODE_H), area.top, area.bottom);
      if (Math.abs(vx - view.x) < 2 && Math.abs(vy - view.y) < 2 && zoom === view.zoom) return;
      setViewport({ x: vx, y: vy, zoom }, { duration: reducedMotion ? 0 : 420 });
    },
    [visibleArea, selectedPersonId, layout, getViewport, setViewport, reducedMotion],
  );

  const selectPerson = useCallback(
    (personId: string, opts: { force?: boolean; zoom?: number } = {}) => {
      setSelectedPersonId(personId);
      // Espera o card abrir: no celular a folha muda a área visível.
      requestAnimationFrame(() => revealPerson(personId, opts));
    },
    [revealPerson],
  );

  /**
   * Abre só o caminho até alguém que não está desenhado (`revealPlan`) e, quando
   * a árvore assentar, leva a tela até ele. Sem caminho de sangue, abre tudo.
   */
  const openUpTo = useCallback(
    (personId: string) => {
      pendingRevealRef.current = personId;
      setOrigin(null);
      // Buscou a esposa do primo com o filtro de sangue ligado: o filtro sai, senão ela nunca apareceria.
      if (bloodOnly && !bloodRelatives(people)?.has(personId)) setBloodOnly(false);
      const plan = revealPlan(personId, people);
      if (!plan) {
        const all = new Set(people.filter((p) => p.fatherId || p.motherId).map((p) => p.id));
        setExpandedParents(all);
        setIncludeSiblings(true);
        setExpandedSideDown(new Set(all));
        return;
      }
      setExpandedParents((prev) => new Set([...prev, ...plan.parents]));
      if (plan.sideDown.length > 0) {
        setIncludeSiblings(true);
        setExpandedSideDown((prev) => new Set([...prev, ...plan.sideDown]));
      }
    },
    [people, bloodOnly],
  );

  /** Escolher alguém no card de detalhe leva a árvore até ele (ADR-026) — abrindo o caminho, se preciso. */
  const focusPerson = useCallback(
    (personId: string) => {
      setSelectedPersonId(personId);
      if (drawnIds.has(personId)) revealPerson(personId, { force: true });
      else openUpTo(personId);
    },
    [drawnIds, revealPerson, openUpTo],
  );

  const expandAll = useCallback(() => {
    const knownIds = new Set(people.map((p) => p.id));
    const idsToExpand = new Set<string>();
    for (const p of people) {
      if ((p.fatherId && knownIds.has(p.fatherId)) || (p.motherId && knownIds.has(p.motherId))) {
        idsToExpand.add(p.id);
      }
    }
    setOrigin(null);
    setExpandedParents(idsToExpand);
    setExpandedSideDown(includeSiblings ? new Set(idsToExpand) : new Set());
  }, [people, includeSiblings]);

  /** Volta ao começo: os pais e os irmãos da pessoa central. */
  const collapseAll = useCallback(() => {
    const base = defaultTreeState(people);
    // Depois de recolher, a tela volta para você: a câmera podia estar longe, no lado que sumiu.
    if (centralId) pendingRevealRef.current = centralId;
    setOrigin(null);
    setExpandedParents(base.expandedParents);
    setExpandedSideDown(base.expandedSideDown);
  }, [people, centralId]);

  const anyExpanded = !isDefaultExpansion({ expandedParents, expandedSideDown }, people);

  const pickFromSearch = useCallback(
    (personId: string) => {
      if (drawnIds.has(personId)) {
        selectPerson(personId, { force: true, zoom: Math.max(getZoom(), 0.9) });
        return;
      }
      setSelectedPersonId(personId);
      openUpTo(personId);
    },
    [drawnIds, selectPerson, getZoom, openUpTo],
  );

  /*
   * O desenho novo entra em movimento (ADR-031). Cada nó desliza de onde estava
   * para onde o layout mandou; quem é novo sai do card que foi expandido. A
   * viewport anda junto na medida exata para esse card **não sair do lugar**
   * na tela — é ele que o dedo acabou de tocar. Sem card de origem (filtros,
   * abrir/recolher tudo), quem fica parada é a pessoa central.
   *
   * Isso substitui o recentrar a cada expansão do ADR-025: o zoom continua
   * intocado, mas a tela já não pula para o centro — fica onde a pessoa estava
   * olhando.
   */
  useEffect(() => {
    const target = [...familyGroupNodes(layout.familyGroups), ...layout.nodes];
    const previous = displayedRef.current;
    const first = previous.size === 0;
    const originId = origin;

    const withEntrance = first
      ? target
      : target.map((n) => (n.type === 'person' && !previous.has(n.id) ? { ...n, className: 'is-entering' } : n));
    const finalBoxes = new Map(target.map((n) => [n.id, boxOf(n)]));
    setEdges(buildDisplayEdges(layout.nodes, people, layout.edges));

    const arrivals = first ? [] : layout.nodes.filter((n) => !previous.has(n.id)).map((n) => n.id);
    const settle = () => {
      setNodes(withEntrance);
      displayedRef.current = finalBoxes;
      if (originId && arrivals.length > 0) revealArrivals(originId, arrivals);
      const pending = pendingRevealRef.current;
      if (pending && finalBoxes.has(pending)) {
        pendingRevealRef.current = null;
        requestAnimationFrame(() => revealPerson(pending, { force: true, zoom: Math.max(getZoom(), 0.9) }));
      }
    };

    const start = startBoxes(withEntrance, previous, originId);
    const anchorId = pendingRevealRef.current ? null : (originId ?? centralId);
    const anchorFrom = anchorId ? start.get(anchorId) : undefined;
    const anchorTo = anchorId ? finalBoxes.get(anchorId) : undefined;
    const viewport0 = getViewport();
    const anchorAt = (t: number) => {
      if (!anchorFrom || !anchorTo) return;
      setViewport({
        x: viewport0.x - (anchorTo.x - anchorFrom.x) * t * viewport0.zoom,
        y: viewport0.y - (anchorTo.y - anchorFrom.y) * t * viewport0.zoom,
        zoom: viewport0.zoom,
      });
    };

    if (first || isStill(withEntrance, start)) {
      settle();
      return;
    }
    if (reducedMotion || typeof requestAnimationFrame !== 'function') {
      anchorAt(1);
      settle();
      return;
    }

    // O primeiro quadro já sai agora: quem deixou de estar no desenho some na hora,
    // sem esperar o próximo frame da animação.
    setNodes(frameAt(withEntrance, start, 0));
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const t = easeOutCubic((now - t0) / MOTION_MS);
      const frame = frameAt(withEntrance, start, t);
      setNodes(frame);
      displayedRef.current = new Map(frame.map((n) => [n.id, boxOf(n)]));
      anchorAt(t);
      if (t < 1) raf = requestAnimationFrame(step);
      else settle();
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // A viewport é lida no começo de cada transição, não é dependência dela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  /*
   * O primeiro enquadramento, quando o reactflow já mediu os nós (BL-15). Família
   * pequena, que cabe inteira na tela num zoom legível, aparece inteira e
   * centralizada; família grande abre na pessoa central em zoom de leitura
   * (ADR-025) — o desenho inteiro de 13 mil px caberia, mas em tijolinhos.
   */
  useEffect(() => {
    if (empty || !nodesInitialized || framedRef.current) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    framedRef.current = true;
    const bounds = getRectOfNodes(layout.nodes);
    const fit = Math.min(rect.width / (bounds.width + 120), rect.height / (bounds.height + 160));
    if (fit >= 0.72) {
      fitView({ padding: 0.22, maxZoom: compact ? 1 : 1.1 });
      return;
    }
    const target = viewportTarget(layout.nodes);
    if (target) setCenter(target.x, target.y, { zoom: compact ? 0.8 : 1 });
  }, [empty, nodesInitialized, layout, fitView, setCenter, compact]);

  const centerOnMe = useCallback(() => {
    const target = viewportTarget(layout.nodes);
    if (!target) return;
    setCenter(target.x, target.y, { zoom: Math.max(getZoom(), compact ? 0.8 : 0.9), duration: 500 });
  }, [layout, setCenter, getZoom, compact]);

  /**
   * A árvore inteira na parte da tela que os controles não cobrem — a barra de
   * cima, a legenda e o minimapa ficam fora da conta, senão eles tampavam as
   * pontas. Numa família grande o zoom cai abaixo do de leitura e a árvore vira
   * mapa (`MAP_ZOOM`): de lá, tocar alguém leva até ele.
   */
  const showAll = useCallback(() => {
    const area = visibleArea(Boolean(selectedPersonId));
    if (!area || layout.nodes.length === 0) return;
    const bounds = getRectOfNodes(layout.nodes);
    const sideReserve = !compact && !selectedPersonId ? 220 : 0;
    const right = area.right - sideReserve;
    const pad = 24;
    const zoom = Math.min(
      1.1,
      (right - area.left - pad * 2) / bounds.width,
      (area.bottom - area.top - pad * 2) / bounds.height,
    );
    const cx = (area.left + right) / 2;
    const cy = (area.top + area.bottom) / 2;
    setViewport(
      { x: cx - (bounds.x + bounds.width / 2) * zoom, y: cy - (bounds.y + bounds.height / 2) * zoom, zoom },
      { duration: reducedMotion ? 0 : 550 },
    );
  }, [visibleArea, selectedPersonId, layout, compact, setViewport, reducedMotion]);

  /** O zoom mínimo é o que cabe a árvore inteira: com 0,06 fixo, uma família larga não cabia nunca. */
  const minZoom = useMemo(() => {
    // A janela basta como medida (e não depende de ref no render): a tela da árvore ocupa quase toda.
    if (typeof window === 'undefined' || layout.nodes.length === 0) return 0.06;
    const bounds = getRectOfNodes(layout.nodes);
    return Math.min(0.06, (window.innerWidth * 0.8) / bounds.width, (window.innerHeight * 0.8) / bounds.height);
  }, [layout]);

  const onZoomLevel = useCallback((level: 'near' | 'far' | 'map') => setZoomLevel(level), []);

  if (empty) {
    return (
      <div className="tree-empty">
        <span className="empty-state-icon"><TreeIcon size={28} /></span>
        <p>Nenhuma pessoa cadastrada</p>
      </div>
    );
  }

  const options = (
    <>
      <button
        type="button"
        className="tree-chip is-action"
        onClick={anyExpanded ? collapseAll : expandAll}
        title={anyExpanded ? 'Recolher tudo' : 'Abrir todos os relacionamentos'}
      >
        <TreeIcon size={15} />
        <span>{anyExpanded ? 'Recolher tudo' : 'Abrir tudo'}</span>
      </button>
      <label className="tree-chip">
        <input
          type="checkbox"
          checked={includeSiblings}
          onChange={(e) => {
            const checked = e.target.checked;
            setOrigin(null);
            setIncludeSiblings(checked);
            if (!checked) setExpandedSideDown(new Set());
          }}
        />
        Com irmãos
      </label>
      <label className="tree-chip" title="Esconde quem entrou na família por casamento: marido de tia, esposa de primo, cônjuges">
        <input
          type="checkbox"
          checked={bloodOnly}
          onChange={(e) => {
            setOrigin(null);
            setBloodOnly(e.target.checked);
          }}
        />
        Só parentes de sangue
      </label>
    </>
  );

  const className = [
    'tree-viewport',
    selectedRelations && 'has-detail',
    zoomLevel !== 'near' && 'is-far',
    zoomLevel === 'map' && 'is-map',
    selectedPersonId && 'has-focus',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    // Preenche a moldura em vez de medir a viewport: no celular a barra de topo
    // come uma faixa. Quem dá a altura é o `.app-main`, que é `position: relative`.
    <div className={className} ref={containerRef}>
      <TreeUiContext.Provider value={ui}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          minZoom={minZoom}
          maxZoom={2.5}
          nodesDraggable={false}
          panOnDrag
          nodesConnectable={false}
          elementsSelectable={false}
          zoomOnDoubleClick={false}
          proOptions={{ hideAttribution: true }}
          onNodeMouseEnter={(_, node) => node.type === 'person' && setHoveredPersonId(node.id)}
          onNodeMouseLeave={() => setHoveredPersonId(null)}
          onNodeClick={(_, node) => {
            if (node.type !== 'person') return;
            // No mapa, tocar alguém é ir até ele: dali não se lê nem o nome.
            if (zoomLevel === 'map') selectPerson(node.id, { force: true, zoom: 0.9 });
            else selectPerson(node.id);
          }}
          onPaneClick={() => {
            setSelectedPersonId(null);
            setOptionsOpen(false);
          }}
        >
          <ZoomLevelWatcher onChange={onZoomLevel} />
          <StrokeScaler target={containerRef} />
          {/* A cor do pontilhado vem do CSS: atributo de SVG não entende `var(...)`. */}
          <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} />
          {wide && !selectedRelations && layout.nodes.length > 20 && (
            <MiniMap
              className="tree-minimap"
              position="bottom-right"
              pannable
              zoomable
              ariaLabel="Mapa da árvore"
              nodeClassName={(node) =>
                node.type === 'familyGroup'
                  ? 'mm-family'
                  : `mm-person ${sexClass((node.data as NodeData).sex)}${(node.data as NodeData).isCentralUser ? ' is-central' : ''}`
              }
              nodeBorderRadius={12}
            />
          )}
        </ReactFlow>
      </TreeUiContext.Provider>

      <div className="tree-hud tree-hud-top">
        <TreeSearch people={people} drawnIds={drawnIds} onPick={pickFromSearch} />
        {/* Com o card de detalhe aberto sobra pouca largura: as opções recolhem num botão, como no celular. */}
        {compact || selectedRelations ? (
          <div className="tree-options-wrap">
            <button
              type="button"
              className={`tree-chip is-icon${optionsOpen ? ' is-pressed' : ''}`}
              aria-expanded={optionsOpen}
              aria-label="Opções da árvore"
              title="Opções da árvore"
              onClick={() => setOptionsOpen((v) => !v)}
            >
              <ZoomIcon kind="options" />
            </button>
            {optionsOpen && <div className="tree-options-pop">{options}</div>}
          </div>
        ) : (
          <div className="tree-options">{options}</div>
        )}
      </div>

      <div className="tree-hud tree-hud-bottom-left" role="toolbar" aria-label="Navegação da árvore">
        <button type="button" className="tree-tool" onClick={() => zoomIn({ duration: 220 })} title="Aproximar" aria-label="Aproximar">
          <ZoomIcon kind="in" />
        </button>
        <button type="button" className="tree-tool" onClick={() => zoomOut({ duration: 220 })} title="Afastar" aria-label="Afastar">
          <ZoomIcon kind="out" />
        </button>
        <span className="tree-tool-sep" aria-hidden />
        <button type="button" className="tree-tool" onClick={showAll} title="Ver a árvore inteira" aria-label="Ver a árvore inteira">
          <ZoomIcon kind="fit" />
        </button>
        <button type="button" className="tree-tool" onClick={centerOnMe} title="Voltar para você" aria-label="Voltar para você">
          <ZoomIcon kind="me" />
        </button>
      </div>

      {/* A legenda fica recolhida num botão: aberta o tempo todo, ela cobria primos no canto. */}
      {!compact && (
        <div className={`tree-hud tree-legend-wrap${wide && layout.nodes.length > 20 ? ' has-minimap' : ''}`}>
          {legendOpen && (
            <div className="tree-legend" id="tree-legend">
              <div className="tree-legend-row">
                <svg width="26" height="12" aria-hidden><path d="M2 2 V6 H24 V12" className="legend-line" /></svg>
                <span>Pais e filhos</span>
              </div>
              <div className="tree-legend-row">
                <svg width="26" height="12" aria-hidden><path d="M2 6 H24" className="legend-line" /></svg>
                <span>Pais sem união cadastrada</span>
              </div>
              {!bloodOnly && (
                <>
                  <div className="tree-legend-row">
                    <svg width="26" height="12" aria-hidden><path d="M2 6 H24" className="legend-union" /><circle cx="13" cy="6" r="3" className="legend-knot" /></svg>
                    <span>União</span>
                  </div>
                  <div className="tree-legend-row">
                    <svg width="26" height="12" aria-hidden><path d="M2 6 H24" className="legend-union is-ended" /></svg>
                    <span>União desfeita</span>
                  </div>
                </>
              )}
              <div className="tree-legend-row">
                <span className="legend-chip">+12</span>
                <span>Abre irmãos, tios e primos escondidos</span>
              </div>
              <p className="tree-legend-hint">
                A família da sua mãe fica à esquerda, a do seu pai à direita. Toque num card para ver a linhagem.
              </p>
            </div>
          )}
          <button
            type="button"
            className={`tree-chip is-icon tree-legend-toggle${legendOpen ? ' is-pressed' : ''}`}
            aria-expanded={legendOpen}
            aria-controls="tree-legend"
            aria-label={legendOpen ? 'Fechar legenda' : 'Abrir legenda'}
            title={legendOpen ? 'Fechar legenda' : 'Legenda'}
            onClick={() => setLegendOpen((v) => !v)}
          >
            ?
          </button>
        </div>
      )}

      {zoomLevel === 'map' && (
        <p className="tree-map-hint" role="status">
          Vista de mapa · toque numa pessoa para chegar perto
        </p>
      )}

      {selectedRelations && (
        <PersonDetailPanel
          relations={selectedRelations}
          onClose={() => setSelectedPersonId(null)}
          onSelectPerson={focusPerson}
          drawnIds={drawnIds}
        />
      )}
    </div>
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────

export default function TreePage() {
  return (
    <ReactFlowProvider>
      <TreeContent />
    </ReactFlowProvider>
  );
}
