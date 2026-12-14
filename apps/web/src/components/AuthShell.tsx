import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Brand from './Brand';

/*
 * A moldura das telas de fora do app — entrar, criar conta e o primeiro
 * cadastro. Antes elas eram uma `.page` estreita colada no topo, sem marca, e
 * pareciam um formulário perdido; aqui o cartão fica no centro, sobre o fundo
 * com o brilho da marca, e o nome do app vem em cima levando de volta para a
 * aterrissagem.
 */
export default function AuthShell({
  title,
  subtitle,
  footer,
  wide = false,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  footer?: ReactNode;
  /** O primeiro cadastro tem mais campos e precisa de um cartão mais largo. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="auth-page">
      <div className={`auth-panel${wide ? ' is-wide' : ''}`}>
        <Link to="/" className="auth-brand" aria-label="kindred — página inicial">
          <Brand size={34} />
        </Link>
        <div className="auth-card">
          <div className="auth-heading">
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {children}
        </div>
        {footer && <p className="auth-foot">{footer}</p>}
      </div>
    </div>
  );
}
