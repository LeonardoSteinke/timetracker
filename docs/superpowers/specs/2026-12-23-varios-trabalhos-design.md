# Vários trabalhos

## Para quê
Quem tem mais de um emprego precisa de um ponto e um banco de horas para cada um.

## Decidido
- Cada trabalho tem pontos, jornada e banco de horas próprios; um não compensa o outro.
- O ponto pode ficar aberto em dois trabalhos ao mesmo tempo, sem aviso de sobreposição.
- Um trabalho por vez na tela, com seletor no topo (Hoje, Semana, Histórico, dia e
  Jornada). Um ponto marca no seletor quem está com registro aberto.
- Quem tem um trabalho só não vê seletor nem nome: o app fica como é hoje.
- O que já existe vira o primeiro trabalho, sem perder histórico.

## Propostas (corrigir se necessário)
- **Por trabalho:** nome, jornada e suas mudanças com data, tolerância, intervalo mínimo,
  férias/folga/feriado, banco de horas, CSV.
- **Da conta:** fuso, início da semana, tema, avisos ligados ou não.
- **Férias e feriados:** valem para o trabalho selecionado, com a opção "marcar em todos".
- **Avisos:** dizem o nome do trabalho e são calculados para cada um.
- **Gerenciar:** em Ajustes, "Trabalhos": adicionar (assistente de jornada com um passo de
  nome antes), renomear, encerrar. Encerrado sai do seletor e o histórico continua
  consultável; excluir de vez só se não houver nenhum ponto. Sempre sobra um ativo.
- **Seletor:** lembra o último escolhido neste aparelho.

## Fora do escopo
Total somado entre trabalhos, valor por hora, limite legal somando empregos,
compartilhar um trabalho entre contas.

## Caminhos considerados
1. **Tabela de trabalhos, com o trabalho em cada ponto, jornada e exceção.** Mexe no
   banco, mas é uma conta só e um lugar só. **Escolhido.**
2. Uma conta por emprego com troca rápida. Quase não muda o código, mas duplica login,
   avisos e ajustes.
3. Etiqueta no ponto, com jornada única. Simples, mas não separa o banco de horas.

## Dados
- `jobs(id, user_id, name, position, archived_at, schedule, tolerance_minutes, min_break_minutes)`.
- `job_id` em `punches`, `day_overrides`, `schedule_versions` e `notifications_sent`
  (nestas três a chave primária passa a incluir o trabalho: as tabelas são reconstruídas).
- Migração única, numa transação, com cópia do banco antes: um trabalho por usuário,
  com a jornada atual, e tudo apontando para ele.
- API: o trabalho é um parâmetro opcional; sem ele vale o primeiro ativo. Assim um app
  antigo ainda aberto continua funcionando. Trabalho de outra conta responde 404.
- A entrada e saída alternadas, o intervalo e o saldo são calculados dentro de um trabalho.
- A fila offline guarda o trabalho de cada ponto no momento do toque.

## Etapas (cada uma publicável)
1. Banco e servidor. Nada muda na tela.
2. Telas de gerenciar, seletor e fila offline (juntos, para um ponto sem internet nunca
   cair no trabalho errado).
3. Avisos, "marcar em todos", CSV.

## Verificação
Testes de servidor com um banco no formato antigo (saldo idêntico antes e depois da
migração), isolamento entre trabalhos e entre contas, e o roteiro de telas com uma conta
de um trabalho e outra de dois.
