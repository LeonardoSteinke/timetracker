# TimeTracker — guia para manutenção

## Visão geral

O TimeTracker é um PWA self-hosted para registro de ponto e banco de horas. O frontend React fica em `web/`; o backend Express e o SQLite ficam em `server/`. O build de produção é feito em duas etapas pelo `Dockerfile`: o Vite gera os arquivos estáticos e o Express serve tanto `/api` quanto o frontend.

## Frontend

- Entrada: `web/src/main.tsx`; autenticação global: `web/src/auth.tsx`.
- Rotas e menu inferior: `web/src/App.tsx`.
- Linha do tempo: `web/src/timeline.ts` (montagem, testada em `web/test/`) e `pages/TimelineView.tsx`.
- Telas: `web/src/pages/`; configurações são subrotas em `pages/Settings/`.
- API tipada: `web/src/api.ts`; cálculos e formatação: `web/src/util.ts`.
- Offline: `web/src/offline.ts` mantém cache e fila local idempotente.
- PWA/instalação/push: `web/src/install.tsx`, `push.ts` e `version.ts`.
- O CSS é global e dividido em duas folhas, carregadas pelo `index.html`:
  - `web/public/base.css`: componentes, layout e responsividade dos dois temas; sempre ativa. **Estilo de componente novo vai aqui, uma vez só**, usando só variáveis (`--bg`, `--text`, `--indigo`...).
  - `web/src/styles.css`: cores dos temas (Nocturno, o padrão, no `:root`; Petróleo) e a visualização em linha do tempo.
  - Tamanho de fonte, canto e espaçamento usam as escalas do topo da `base.css` (`--fs-*`, `--radius-*`, `--space-*`); `--fs-label` (11,5 px) é o menor texto permitido. Tema muda cor por variável (`--on-strong`, `--shadow-ink`, `--card-pos`...), nunca com cor fixa dentro de um componente.
  `src/theme.ts` guarda o tema (`data-theme`) e a visualização da tela Hoje (`data-view`: linha do tempo ou painel). A base fica em `public/` porque o Vite juntaria tudo de `src/` num CSS só.


O shell reserva espaço para a navegação inferior fixa. A barra considera `env(safe-area-inset-bottom)` e as páginas consideram o safe area superior. A largura útil padrão é `--maxw: 560px`; regras para 420 px e 350 px tratam celulares estreitos. Ao criar uma tela, use `.page` como raiz e não aplique uma segunda compensação para o menu inferior.

## Backend e dados

- Entrada e montagem das rotas: `server/index.js`.
- Banco, schema e migrações incrementais: `server/db.js`.
- Vários trabalhos: jornada, tolerância, intervalo, pontos, exceções e banco de horas são por trabalho (`jobs`, `server/jobs.js`); a API recebe `?job=ID` e sem ele usa o primeiro ativo. Toda consulta nova a `punches`, `day_overrides` ou `schedule_versions` filtra por `job_id`. No app, `web/src/api.ts` acrescenta o trabalho escolhido (`jobs.ts`) a esses pedidos; a fila offline guarda o do momento do toque.
- Autenticação/cookies/JWT: `server/auth.js`.
- Regras de tempo e fuso: `server/time.js`; instantes são UTC no banco e datas e horas locais são resolvidas no servidor.
- Cálculo diário/semanal: `server/summary.js`.
- `server/security.js`: histórico de acessos (90 dias), bloqueio após 5 senhas erradas e aviso push aos admins. O limite geral da API fica em `server/index.js`.
- Rotas ficam em `server/routes/`; notificações em `notify.js` e `push.js`.
- `server/backup.js` cria um snapshot diário em `data/backups/` e conserva os
  três dias mais recentes. A pasta não é versionada porque fica dentro de `data/`.

O estado persistente de produção é o SQLite em `data/`. Nunca altere a regra de fuso apenas no cliente: edição de pontos, agrupamento por dia e horário de verão precisam continuar centralizados no servidor.

## Regras importantes

- Pontos alternam entrada/saída pela ordem cronológica; o tipo visual deriva da posição. A fila offline envia `clientId`, evitando duplicação no reenvio.
- O frontend replica alguns cálculos para atualização ao vivo e modo offline; qualquer mudança nessas regras deve permanecer equivalente a `summary.js`.
- A sessão usa cookie `httpOnly`; falha de rede preserva o usuário em cache, enquanto `401` limpa a sessão local.
- Preserve safe areas do iOS, `100dvh`, inputs com no mínimo 16 px e ausência de overflow horizontal ao mexer em responsividade.

## Verificação

Antes de concluir mudanças, rode `cd server && npm test` e
`cd web && npm test && npm run build`. Confira visualmente as larguras de 320, 360, 390 e
560 px e os modos claro/escuro quando mexer em CSS.

### Roteiro de telas

`e2e/telas.mjs` sobe um servidor descartável com relógio fixo, cria uma conta
nova, passa pelo assistente e por todas as telas em 390 px (escuro) e 320 px
(claro), nos temas Nocturno e Petróleo, e falha em erro de página, estouro de
largura, rota sem imagem ou cor de um tema aparecendo no outro
(`e2e/cores.mjs`: cor nova de tema entra lá também).

**Toda mudança de tela ou de funcionalidade atualiza o roteiro:** ajuste
`e2e/telas.mjs` (e `e2e/rotas.mjs` para rota nova), rode
`cd e2e && npm ci && npm run telas` e inclua `docs/telas/` no mesmo commit.
O diff das imagens é a revisão visual da mudança. `npm test` em `e2e/` só
confere, sem gravar. Os dados são de exemplo: o repositório é público.
