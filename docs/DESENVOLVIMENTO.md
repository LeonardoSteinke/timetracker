# Desenvolver o TimeTracker

Precisa de Node 24. As regras do projeto estão em [AGENTS.md](../AGENTS.md).

```bash
# servidor, porta 3000
cd server && npm ci
DATA_DIR=./data JWT_SECRET=dev REGISTRATION_CODE=dev npm run dev

# interface, porta 5173, em outro terminal
cd web && npm ci && npm run dev
```

Testes: `npm test` em `server` e em `web`. As imagens de `docs/telas` saem de `cd e2e && npm ci && npm run telas`.

## Fusos horários

Todo instante é gravado em ISO 8601 UTC. A conversão para o fuso do usuário
acontece **inteiramente no servidor**: o cliente envia data e hora locais
(`{ date: "2026-06-10", time: "09:00" }`) e recebe as horas já resolvidas. Assim
editar um ponto de um dia passado dá o mesmo resultado independente do fuso do
aparelho, e as bordas de horário de verão são tratadas num lugar só
(`server/time.js`).

## Estrutura

```
server/
  index.js          Express, estáticos e fallback da SPA
  db.js             schema SQLite e migrações idempotentes
  time.js           conversão de fuso e cálculo de tempo trabalhado
  summary.js        resumo por dia, previsto e saldo acumulado
  auth.js           cadastro, login, JWT
  push.js           chaves VAPID e envio de Web Push
  notify.js         agendador dos avisos (roda a cada minuto)
  invites.js        convites: cota, validade e consumo
  routes/           punches, reports, settings, overrides, push, invites, admin
web/
  public/push-sw.js handlers de push anexados ao service worker do Workbox
  src/pages/        Dashboard, Week, History, DayEditor, Settings, Users, Login
  src/api.ts        cliente HTTP e tipos compartilhados
  src/offline.ts    fila de pontos e retrato do dia para uso sem conexão
  src/push.ts       assinatura de notificações do aparelho
```

## API

Todas as rotas exigem o cookie de sessão, exceto cadastro e login.

| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/api/auth/register` | Cadastro (exige o código de convite) |
| `POST` | `/api/auth/login` | Login |
| `GET` | `/api/punches/today` | Estado atual e resumo de hoje |
| `POST` | `/api/punches` | Registra ponto (agora, ISO, ou `date`+`time`; `clientId` torna o envio idempotente) |
| `PATCH` | `/api/punches/:id` | Corrige horário, tipo ou observação |
| `DELETE` | `/api/punches/:id` | Remove um ponto |
| `GET` | `/api/reports/day?date=` | Detalhe de um dia, com horas locais |
| `GET` | `/api/reports/week?start=` | Semana de 7 dias |
| `GET` | `/api/reports/range?from=&to=` | Intervalo arbitrário |
| `GET` | `/api/reports/total` | Saldo acumulado |
| `GET` | `/api/reports/export.csv?from=&to=` | Exportação CSV |
| `PATCH` | `/api/auth/me` | Altera o nome de exibição (o nome de usuário não muda) |
| `GET` | `/api/settings` · `PUT` | Jornada, tolerância, intervalo mínimo, fuso, início da semana |
| `GET` | `/api/overrides?from=&to=` | Exceções de jornada |
| `PUT` | `/api/overrides/:date` | Define feriado/férias/atestado/folga/especial |
| `DELETE` | `/api/overrides/:date` | Remove a exceção |
| `GET` | `/api/push/config` | Chave pública VAPID (dispensa sessão) |
| `POST` | `/api/push/subscribe` · `/unsubscribe` | Liga/desliga os avisos neste aparelho |
| `POST` | `/api/push/test` | Dispara um aviso de teste |
| `GET` | `/api/invites` · `POST` · `DELETE /:id` | Meus convites: cota, gerar, revogar |
| `GET` | `/api/admin/users` | Lista de usuários (só admin master) |
| `PATCH` | `/api/admin/users/:id` | Cota de convites e nível de acesso |
| `POST` | `/api/admin/users/:id/password` | Redefine a senha de um usuário |
| `DELETE` | `/api/admin/users/:id` | Exclui a conta e tudo que é dela |
