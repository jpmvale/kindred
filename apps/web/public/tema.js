/*
 * Aplica o tema no <html> ANTES da primeira pintura — sem isto a tela pisca
 * clara até o bundle carregar.
 *
 * Arquivo externo, e não `<script>` embutido no index.html, por causa do CSP:
 * a política do proxy é `script-src 'self'`, que recusa inline. As saídas
 * seriam hash (muda a cada build e quebra em produção sem aviso) ou nonce por
 * requisição (exige servidor gerando HTML — e aqui o front é estático, servido
 * pelo Caddy). Tirar o script de dentro do HTML resolve as duas coisas de uma
 * vez e não deixa nada para envelhecer.
 *
 * Continua rodando antes da pintura: a tag no <head> é SEM `defer` e SEM
 * `async`, então o navegador para, busca e executa — a mesma ordem de antes,
 * com uma requisição a mais na mesma origem.
 *
 * Esta é a única cópia da chave e da regra fora do `src/theme.ts` — mexeu lá,
 * mexa aqui.
 */
(function () {
  try {
    var pref = localStorage.getItem('kindred-theme') || 'system';
    var dark =
      pref === 'dark' ||
      (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
  }
})();
