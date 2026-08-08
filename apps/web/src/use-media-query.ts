import { useSyncExternalStore } from 'react';

/**
 * `true` enquanto a media query casa com a janela.
 *
 * Quase todo o ajuste de tela estreita do kindred é CSS — é lá que ele pertence
 * (ADR-029). Este gancho existe para o punhado de casos em que a versão de
 * celular não é o mesmo desenho em outra largura, e sim **outro desenho**: hoje,
 * a grade do mês virando agenda. Esconder uma das duas com `display: none`
 * deixaria as duas no DOM, e o leitor de tela leria o mês duas vezes.
 *
 * `useSyncExternalStore` em vez de `useState` + efeito: assim a primeira pintura
 * já sai com a resposta certa, sem o quadro intermediário com o desenho errado.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => matchMedia(query).matches,
    // No servidor não há janela; o kindred é SPA e nunca chega aqui, mas o
    // terceiro argumento evita que um render fora do navegador exploda.
    () => false,
  );
}

/** O mesmo ponto de virada usado pelo CSS para trocar barra lateral por gaveta. */
export const MOBILE_QUERY = '(max-width: 47.99rem)';
