import { useState } from 'react';
import { Outlet, useLoaderData, useLocation } from 'react-router-dom';
import type { AuthUser } from '@kindred/types';
import Sidebar from './components/Sidebar';

function MenuIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="3" y1="6" x2="21" y2="6"/>
      <line x1="3" y1="12" x2="21" y2="12"/>
      <line x1="3" y1="18" x2="21" y2="18"/>
    </svg>
  );
}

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
          <MenuIcon />
        </button>
        <span className="app-topbar-brand">Kindred</span>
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
    </div>
  );
}
