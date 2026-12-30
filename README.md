<p align="center"><img src="web/public/icon-192.png" alt="" width="96"></p>
<h1 align="center">TimeTracker</h1>
<p align="center">Registro de ponto e banco de horas que roda na sua máquina.</p>
<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-d9603b" alt="Licença MIT"></a>
  <img src="https://img.shields.io/badge/PWA-instal%C3%A1vel-1f3a3d" alt="PWA instalável">
  <a href="https://buymeacoffee.com/leonardosteinke"><img src="https://img.shields.io/badge/apoiar-um%20caf%C3%A9-ffdd00?logo=buymeacoffee&logoColor=black" alt="Apoiar com um café"></a>
</p>

<p align="center">
  <img src="docs/telas/14-hoje-trabalhando.png" width="240" alt="Tela Hoje, com o cronômetro do dia">
  <img src="docs/telas/16-semana.png" width="240" alt="Tela Semana, com trabalhado e previsto">
  <img src="docs/telas/17-historico.png" width="240" alt="Tela Histórico, com o saldo acumulado">
</p>

Aplicativos de ponto costumam ser pagos e guardar seus horários no servidor dos outros. Este guarda tudo num arquivo seu e calcula o banco de horas de verdade: cada dia tem uma jornada prevista, e o saldo soma o que passou ou faltou.

*Self-hosted time clock and overtime balance. Installable PWA, single container, SQLite. The app and docs are in Portuguese.*

## O que ele faz

- **Bate o ponto:** entrada, saída e intervalos, com cronômetro ao vivo e aviso se você voltar antes do intervalo mínimo.
- **Mostra o saldo:** por dia, por semana e acumulado, com tolerância configurável.
- **Corrige o passado:** abra qualquer dia para incluir, ajustar ou remover registros.
- **Entende exceções:** feriado, férias, atestado, folga e jornada especial.
- **Acompanha mudanças de jornada:** a nova carga vale a partir da data escolhida, sem recalcular os dias anteriores.
- **Separa trabalhos:** cada um com seus pontos, jornada, férias e saldo.
- **Avisa no celular:** quando a jornada fecha ou o intervalo já pode terminar, mesmo com o app fechado.
- **Funciona sem internet:** o ponto fica no aparelho e sobe quando a conexão volta, sem duplicar.
- **Atende várias pessoas:** entrada por convite e tela de administração.
- **Exporta CSV** pronto para o Excel em português.

Veja [todas as telas](docs/telas/README.md).

## Instalar

Precisa de Docker com Compose 2.24.4 ou mais novo.

```bash
git clone https://github.com/LeonardoSteinke/timetracker && cd timetracker
cp .env.example .env
sed -i "s/^JWT_SECRET=.*/JWT_SECRET=$(openssl rand -hex 32)/; s/^REGISTRATION_CODE=.*/REGISTRATION_CODE=$(openssl rand -hex 12)/" .env
mkdir -p data
docker compose up -d --build
```

Abra `http://localhost:3000` e crie a conta: a primeira administra as outras.

## Documentação

| Guia | O que tem |
|---|---|
| [Instalação](docs/INSTALACAO.md) | configuração, HTTPS, notificações, backup e problemas comuns |
| [Desenvolvimento](docs/DESENVOLVIMENTO.md) | rodar sem Docker, estrutura, fusos e API |
| [Telas](docs/telas/README.md) | imagens de todas as telas |

## Bom saber

- **Notificações e uso sem internet exigem HTTPS** com certificado válido. Em `http://` na rede de casa, o resto funciona.
- **No iPhone**, os avisos só chegam com o app adicionado à tela de início (iOS 16.4 ou mais novo).
- **Não é ponto eletrônico oficial.** Serve para o seu controle, não para cumprir exigências legais de uma empresa.

## Feito com

Node 24, Express e SQLite no servidor; React, TypeScript e Vite na interface. Tudo num container só.

## Apoiar

O TimeTracker é gratuito. Se ele for útil para você, um café ajuda a mantê-lo:

<a href="https://buymeacoffee.com/leonardosteinke"><img src="https://img.shields.io/badge/Me%20pague%20um%20caf%C3%A9-ffdd00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Me pague um café"></a>

## Licença

[MIT](LICENSE).
