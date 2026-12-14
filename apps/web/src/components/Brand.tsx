/*
 * A marca do kindred: o mesmo desenho do favicon (um nó em cima, dois embaixo,
 * ligados) mais o nome. Aparece na barra lateral, na barra de topo do celular,
 * nas telas de entrada e na aterrissagem — antes cada uma escrevia "Kindred" em
 * texto puro, com peso e tamanho próprios.
 *
 * As cores vêm dos tokens (`--brand-mark-*`), então a marca acompanha o tema.
 */

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="32" height="32" rx="9" fill="var(--brand-mark-bg)" />
      <g stroke="var(--brand-mark-fg)" strokeWidth="2" strokeLinecap="round" fill="none">
        <path d="M16 12.5V17M10 17h12M10 17v2.5M22 17v2.5" />
      </g>
      <g fill="var(--brand-mark-fg)">
        <circle cx="16" cy="10" r="3.2" />
        <circle cx="10" cy="22.5" r="3.2" />
        <circle cx="22" cy="22.5" r="3.2" />
      </g>
    </svg>
  );
}

export default function Brand({ size = 28, showName = true }: { size?: number; showName?: boolean }) {
  return (
    <span className="brand">
      <BrandMark size={size} />
      {showName && <span className="brand-name">kindred</span>}
    </span>
  );
}
