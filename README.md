<p align="center"><img src="assets/logo.svg" alt="TimeTracker: seu ponto e seu banco de horas, na sua máquina" width="640"></p>

<p align="center">
  <img src="https://img.shields.io/badge/node-24-1f3a3d" alt="Node 24">
  <img src="https://img.shields.io/badge/PWA-instal%C3%A1vel-1f3a3d" alt="PWA instalável">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-d9603b" alt="Licença MIT"></a>
  <a href="https://buymeacoffee.com/leonardosteinke"><img src="https://img.shields.io/badge/apoiar-um%20caf%C3%A9-ffdd00?logo=buymeacoffee&logoColor=black" alt="Apoiar com um café"></a>
  <a href="https://www.linkedin.com/in/leonardo-steinke/"><img src="https://img.shields.io/badge/LinkedIn-conectar-0a66c2" alt="Conectar no LinkedIn"></a>
</p>

Sabe aquela dúvida no fim do mês, se você está devendo hora ou se é a empresa que deve? O TimeTracker responde. Você bate o ponto pelo celular, ele soma tudo contra a sua jornada e mostra o saldo na hora. Seus horários ficam num arquivo seu, não no servidor dos outros.

*Self-hosted time clock and overtime balance. Installable PWA, single container, SQLite. The app and docs are in Portuguese.*

<p align="center">
  <img src="docs/telas/14-hoje-trabalhando.png" width="200" alt="Tela Hoje, com o cronômetro do dia">
  <img src="docs/telas/16-semana.png" width="200" alt="Tela Semana, com trabalhado e previsto">
  <img src="docs/telas/17-historico.png" width="200" alt="Tela Histórico, com o saldo acumulado">
</p>

## Antes e depois

| Acontece | Com o TimeTracker |
|---|---|
| Esqueci de bater a saída ontem. | Abra o dia, corrija, e o saldo se ajusta. |
| Quinta foi feriado. | Marque o dia, e a jornada prevista vira zero. |
| Passei de 44 para 40 horas semanais. | Vale a partir da data; os dias anteriores não mudam. |
| Fiquei sem sinal na hora do ponto. | O registro fica no celular e sobe depois, sem duplicar. |
| Tenho dois trabalhos. | Cada um tem seus pontos, férias e saldo. |

## O que ele faz

- **Bate o ponto:** entrada, saída e intervalos, com cronômetro ao vivo e aviso se você voltar antes do intervalo mínimo.
- **Mostra o saldo:** por dia, por semana e acumulado, com tolerância configurável.
- **Avisa no celular:** quando a jornada fecha ou o intervalo já pode terminar, mesmo com o app fechado.
- **Atende várias pessoas:** entrada por convite e tela de administração.
- **Exporta CSV** pronto para o Excel em português.

Veja [todas as telas](docs/telas/README.md).

### Como o saldo é calculado

Cada dia tem uma jornada prevista. O saldo do dia é o que passou ou faltou, e o acumulado soma todos os dias desde o primeiro ponto, **mesmo os que ficaram sem registro**.

```mermaid
flowchart LR
  A[Pontos do dia] --> B[Horas trabalhadas]
  C[Jornada prevista] --> D{Feriado, férias ou folga?}
  D -- sim --> E[Previsto ajustado]
  D -- não --> F[Previsto normal]
  B --> G[Saldo do dia]
  E --> G
  F --> G
  G --> H[Banco de horas]
```

## Escolha como usar

| | Para quem | Comece por |
|---|---|---|
| 🏠 **Na rede de casa** | quer testar ou usar no computador e no celular, em casa | [abaixo](#com-docker) |
| 🌐 **Com HTTPS** | quer avisos, uso sem internet e acesso de fora | [docs/INSTALACAO.md](docs/INSTALACAO.md#publicar-com-https) |
| 🛠️ **No código** | quer mexer ou contribuir | [docs/DESENVOLVIMENTO.md](docs/DESENVOLVIMENTO.md) |

### Com Docker

Precisa do Docker Compose 2.24.4 ou mais novo.

```bash
git clone https://github.com/LeonardoSteinke/timetracker && cd timetracker
cp .env.example .env
sed -i "s/^JWT_SECRET=.*/JWT_SECRET=$(openssl rand -hex 32)/; s/^REGISTRATION_CODE=.*/REGISTRATION_CODE=$(openssl rand -hex 12)/" .env
mkdir -p data
docker compose up -d --build
```

Abra `http://localhost:3000` e crie a conta: a primeira administra as outras. O passo a passo, com backup e problemas comuns, está em [docs/INSTALACAO.md](docs/INSTALACAO.md).

## Bom saber

- **Avisos e uso sem internet exigem HTTPS** com certificado válido. Em `http://` na rede de casa, o resto funciona.
- **iPhone.** Os avisos só chegam com o app na tela de início (iOS 16.4 ou mais novo).
- **Privacidade.** Os horários ficam no seu servidor. Só os avisos passam pelo serviço de notificações do navegador.
- **Não é ponto eletrônico oficial.** Serve para o seu controle, não para cumprir exigências legais de uma empresa.

## Contribuir

Achou um erro? [Abra uma issue](https://github.com/LeonardoSteinke/timetracker/issues) dizendo o que fez e o que esperava. Para mexer no código, rode `npm test` em `server` e em `web`.

## Apoiar

O TimeTracker é gratuito. Se ele salvou o seu banco de horas, um café ajuda a mantê-lo:

<a href="https://buymeacoffee.com/leonardosteinke"><img src="https://img.shields.io/badge/Me%20pague%20um%20caf%C3%A9-ffdd00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Me pague um café"></a>

## Contato

Feito por Leonardo Steinke. Vamos nos conectar no [LinkedIn](https://www.linkedin.com/in/leonardo-steinke/).

## Licença

[MIT](LICENSE).
