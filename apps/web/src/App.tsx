import { useState } from 'react';
import { Link, NavLink, Outlet, useLoaderData, useLocation } from 'react-router-dom';
import type { AuthUser } from '@kindred/types';
import Sidebar from './components/Sidebar';
import { NAV_ITEMS, initials } from './nav';
import { BrandMark } from './components/Brand';
import { MenuIcon } from './components/icons';

/**
 * A moldura de todas as telas menos `/setup`/`/login`/`/register`. Só busca o
 * usuário logado (via `layoutLoader`, que roda antes daqui, ADR-010) para
 * repassar à sidebar — quem garante que a sessão existe é o próprio loader.
 *
 * São duas molduras conforme a largura (ADR-029): no desktop a barra lateral
 * fica fixa ao lado do conteúdo e pode ser recolhida; no celular ela vira gaveta
 * sobre o conteúdo, aberta pelo botão da barra de topo. Os dois estados são
 * separados de propósito — recolher e abrir são gestos de telas diferentes, e
 * misturá-los num booleano só faria a gaveta nascer meio aberta.
 *
 * No celular a navegação do dia a dia é a **barra de abas** embaixo (ADR-030):
 * trocar de tela com o polegar, sem abrir gaveta. A gaveta continua para o que é
 * de conta — quem está logado, tema e sair.
 */
export default function AppLayout() {
  const { user } = useLoaderData() as { user: AuthUser };
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const location = useLocation();

  // Navegou, a gaveta fecha: no celular ela cobre o conteúdo, e deixá-la aberta
  // esconderia justamente a tela que a pessoa acabou de pedir. Ajustado durante
  // o render, e não num efeito — é o jeito que o React recomenda para estado que
  // reage a uma mudança de prop, e assim o voltar do navegador fecha a gaveta
  // igual a um toque no menu.
  const [lastPath, setLastPath] = useState(location.pathname);
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname);
    if (navOpen) setNavOpen(false);
  }

  return (
    <div className="app-layout">
      <header className="app-topbar">
        <button
          type="button"
          className="app-topbar-menu"
          onClick={() => setNavOpen(true)}
          aria-label="Abrir menu"
          aria-expanded={navOpen}
        >
          <MenuIcon size={22} />
        </button>
        <Link to="/people" className="app-topbar-title" aria-label="kindred — início">
          <BrandMark size={28} />
          <span>kindred</span>
        </Link>
        <button
          type="button"
          className="app-topbar-avatar"
          onClick={() => setNavOpen(true)}
          aria-label={`Conta de ${user.name}`}
          title={user.name}
        >
          {initials(user.name)}
        </button>
      </header>

      {navOpen && (
        <div
          className="app-scrim"
          onClick={() => setNavOpen(false)}
          aria-hidden="true"
        />
      )}

      <Sidebar
        user={user}
        collapsed={sidebarCollapsed}
        onToggle={() => setSidebarCollapsed((c) => !c)}
        open={navOpen}
        onClose={() => setNavOpen(false)}
      />

      <main className="app-main">
        <Outlet />
      </main>

      <nav className="app-tabbar" aria-label="Navegação rápida">
        {NAV_ITEMS.map(({ to, shortLabel, Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) => `app-tab${isActive ? ' is-active' : ''}`}
          >
            <span className="app-tab-icon">
              <Icon size={22} />
            </span>
            <span className="app-tab-label">{shortLabel}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
