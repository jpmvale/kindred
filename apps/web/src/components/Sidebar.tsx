import { NavLink, Link } from 'react-router-dom';
import type { AuthUser } from '@kindred/types';
import { authApi } from '../api/auth';
import ThemeToggle from './ThemeToggle';
import Brand from './Brand';
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, LogoutIcon } from './icons';
import { NAV_ITEMS, initials } from '../nav';

interface Props {
  user: AuthUser;
  collapsed: boolean;
  onToggle: () => void;
  /** Gaveta aberta — só vale no celular; no desktop a barra está sempre visível. */
  open: boolean;
  onClose: () => void;
}

export default function Sidebar({ user, collapsed, onToggle, open, onClose }: Props) {
  async function handleLogout() {
    await authApi.logout();
    // Recarga completa, não navegação do router: descarta qualquer dado em
    // memória de forma garantida, sem depender de revalidar cada loader.
    window.location.href = '/login';
  }

  return (
    <aside
      className={`sidebar${collapsed ? ' is-collapsed' : ''}${open ? ' is-open' : ''}`}
    >
      <div className="sidebar-header">
        <Link to="/people" className="sidebar-brand" aria-label="kindred — início">
          <Brand size={30} showName={!collapsed} />
        </Link>
        <button
          className="sidebar-toggle sidebar-toggle-desktop"
          onClick={onToggle}
          title={collapsed ? 'Expandir' : 'Recolher'}
          aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
        >
          {collapsed ? <ChevronRightIcon size={18} /> : <ChevronLeftIcon size={18} />}
        </button>
        <button
          className="sidebar-toggle sidebar-close"
          onClick={onClose}
          title="Fechar menu"
          aria-label="Fechar menu"
        >
          <CloseIcon />
        </button>
      </div>

      <nav className="sidebar-nav" aria-label="Menu principal">
        {!collapsed && <span className="sidebar-section">Navegação</span>}
        {NAV_ITEMS.map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            title={collapsed ? label : undefined}
            className={({ isActive }) => `sidebar-link${isActive ? ' is-active' : ''}`}
          >
            <Icon />
            {!collapsed && <span className="sidebar-link-label">{label}</span>}
          </NavLink>
        ))}
      </nav>

      <div className="sidebar-footer">
        {!collapsed ? (
          <div className="sidebar-account">
            <Link to="/settings" className="sidebar-user" title={user.email}>
              <span className="sidebar-user-avatar" aria-hidden="true">
                {initials(user.name)}
              </span>
              <span className="sidebar-user-text">
                <span className="sidebar-user-name">{user.name}</span>
                <span className="sidebar-user-email">{user.email}</span>
              </span>
            </Link>
            <button
              className="sidebar-toggle"
              onClick={() => void handleLogout()}
              title="Sair"
              aria-label="Sair"
            >
              <LogoutIcon size={18} />
            </button>
          </div>
        ) : (
          <button
            className="sidebar-toggle sidebar-logout-collapsed"
            onClick={() => void handleLogout()}
            title="Sair"
            aria-label="Sair"
          >
            <LogoutIcon size={18} />
          </button>
        )}
        <ThemeToggle collapsed={collapsed} />
      </div>
    </aside>
  );
}
