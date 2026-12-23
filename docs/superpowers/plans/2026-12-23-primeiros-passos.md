# Primeiros passos e assistente de jornada

**Objetivo:** conta nova vê uma apresentação e configura a jornada antes de usar o app.

**Desenho aprovado:** apresentação em 3 telas (ponto, banco de horas, férias/folga/feriado);
assistente (dias, horas por semana com atalhos 44/40/36/30 e ajuste por dia, intervalo mínimo,
resumo); final com instalação e avisos. Pode pular (fica a jornada padrão). Só contas novas.
Rever em Ajustes mostra só a apresentação, para não recalcular o histórico.

**Abordagens:** (a) marca no servidor, `users.onboarded` — vale em qualquer aparelho;
(b) marca no aparelho — mais simples, mas repetiria no segundo aparelho. Escolhida: (a).

## Tarefas

1. Servidor: coluna `users.onboarded` (padrão 1 para quem já existe; cadastro grava 0),
   devolvida por register/login/me; `POST /api/auth/onboarded`. Teste: `server/test/primeiros-passos.test.js`.
2. Web, regra: `distribuir` e `montarJornada(dias, semanalMin)` em `views.ts`. Teste: `web/test/views.test.mjs`.
3. Web, tela: `pages/Welcome.tsx`, portão em `App.tsx`, item em Ajustes.
4. Verificar: testes, build, 320/390/560 px, claro e escuro, cadastro real na cópia de teste.
