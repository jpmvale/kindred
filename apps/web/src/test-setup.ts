import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Sem `globals: true` no Vitest, a limpeza automática do testing-library não
// acontece sozinha — sem isto, um teste enxergaria a tela do anterior.
afterEach(cleanup);

// O reactflow observa o tamanho do container; o jsdom não tem ResizeObserver.
// Dublê vazio: nada aqui mede nada, e o layout de verdade é testado à parte,
// no módulo puro (`tree-layout.test.ts`).
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// O jsdom não implementa `matchMedia`, e o `use-media-query.ts` pergunta por ela
// já no primeiro render (é o que decide grade ou agenda no calendário). Dublê
// que responde sempre "não casa": os testes rodam na moldura larga, e a de
// celular é verificada no navegador. Um teste que precise da estreita
// sobrescreve isto no próprio arquivo.
globalThis.matchMedia ??= ((query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  }) as MediaQueryList) as typeof matchMedia;

// O jsdom não implementa createObjectURL/revokeObjectURL — usado no download
// do backup (BL-06). O identificador em si não importa, só não pode lançar.
URL.createObjectURL ??= () => 'blob:teste';
URL.revokeObjectURL ??= () => {};
