import type { ComponentType } from 'react';
import {
  CalendarIcon,
  LocationIcon,
  PeopleIcon,
  SettingsIcon,
  TreeIcon,
} from './components/icons';

export interface NavItem {
  to: string;
  label: string;
  /** Rótulo da barra de abas do celular, onde cada aba tem ~70px. */
  shortLabel: string;
  Icon: ComponentType<{ size?: number }>;
}

/** O menu principal. A barra lateral e a barra de abas do celular leem daqui. */
export const NAV_ITEMS: NavItem[] = [
  { to: '/people',    label: 'Pessoas',       shortLabel: 'Pessoas',    Icon: PeopleIcon },
  { to: '/calendar',  label: 'Calendário',    shortLabel: 'Calendário', Icon: CalendarIcon },
  { to: '/tree',      label: 'Árvore',        shortLabel: 'Árvore',     Icon: TreeIcon },
  { to: '/locations', label: 'Locais',        shortLabel: 'Locais',     Icon: LocationIcon },
  { to: '/settings',  label: 'Configurações', shortLabel: 'Ajustes',    Icon: SettingsIcon },
];

/** Iniciais do nome para o avatar da conta: "Ana Maria Souza" → "AS". */
export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
}
