# Instalar o TimeTracker

## Você precisa de

- Linux com [Docker](https://docs.docker.com/engine/install/) e Docker Compose 2.24.4 ou mais novo (`docker compose version`).
- Git.

## Instalar

```bash
git clone https://github.com/LeonardoSteinke/timetracker && cd timetracker
cp .env.example .env
sed -i "s/^JWT_SECRET=.*/JWT_SECRET=$(openssl rand -hex 32)/; s/^REGISTRATION_CODE=.*/REGISTRATION_CODE=$(openssl rand -hex 12)/" .env
mkdir -p data
docker compose up -d --build
```

A linha do `sed` cria os dois segredos: a chave das sessões e o código de administrador. Se `openssl` ou `sed` não estiverem disponíveis, edite o `.env` à mão.

## Primeiro acesso

Abra `http://localhost:3000` (ou o IP do servidor, na rede de casa) e crie a conta. A primeira vira administradora. As próximas entram por convite, em **Ajustes → Convites**.

## Configuração

| Variável do `.env` | Para que serve |
|---|---|
| `JWT_SECRET` | Assina as sessões. Trocar desconecta todo mundo. |
| `REGISTRATION_CODE` | Código que cria outra conta administradora. Guarde como senha. |
| `PORTA` | Porta no seu computador (padrão 3000). |
| `TZ` | Fuso padrão. |
| `VAPID_SUBJECT` | Seu contato para o serviço de notificações: `mailto:` de um domínio real ou um endereço `https://`. Sem um valor real, os avisos falham no iPhone. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Opcionais: o app cria as chaves sozinho. |
| `PROJECT_NAME`, `PROXY_NETWORK` | Só no modo com proxy: nome do container e rede Docker. |

Jornada, tolerância, intervalo mínimo e fuso são de cada pessoa, em **Ajustes**. Conta nova começa com 8h48 de segunda a sexta, 10 min de tolerância e 30 min de intervalo.

## Quem entra e como

Há dois níveis de acesso e dois jeitos de se cadastrar:

- **Admin master** — quem usa o `REGISTRATION_CODE` do `.env`. Enxerga a tela de
  usuários: cota de convites de cada um, redefinir senha, promover e excluir
  contas. Guarde esse código como segredo e troque quando quiser fechar a porta
  (editar o `.env` e `docker compose up -d`).
- **Usuário comum** — entra por um convite gerado dentro do app, em **Ajustes →
  Convites**. Cada convite vale para uma pessoa, expira em 7 dias e sai da cota de
  quem convidou (5 por padrão, ajustável por usuário pelo master). Convite aceito
  ocupa a vaga para sempre; revogar ou deixar vencer um não usado devolve a vaga.
  Revogar apaga o convite, e o convite some junto com a conta que entrou por ele —
  a lista mostra só o que ainda vale ou ainda existe.

O primeiro cadastro de uma instância vazia vira master mesmo sem código, para dar
partida. Redefinir a senha de alguém (pelo master ou pela própria pessoa) derruba
as sessões abertas nos outros aparelhos.

## Publicar com HTTPS

O TimeTracker funciona atrás de um proxy reverso (nginx, Caddy, Cloudflare Tunnel).

1. No `.env`, apague as linhas `COMPOSE_PATH_SEPARATOR`, `COMPOSE_FILE` e `PORTA`.
2. Ponha em `PROXY_NETWORK` o nome da rede Docker onde o proxy está. Veja com `docker network ls`; se ainda não existir, crie com `docker network create proxy`.
3. Rode `docker compose up -d --build`. A porta deixa de ser publicada: só o proxy alcança o app.

Exemplo para o nginx:

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ""      close;
}
map $http_x_forwarded_proto $client_proto {
    default $scheme;
    "~."    $http_x_forwarded_proto;
}

server {
    listen 80;
    listen 443 ssl;
    server_name ponto.seudominio.com.br;

    ssl_certificate     /caminho/cert.pem;
    ssl_certificate_key /caminho/key.pem;

    location / {
        proxy_pass http://timetracker:3000;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $client_proto;
        proxy_set_header Upgrade           $http_upgrade;
        proxy_set_header Connection        $connection_upgrade;
    }
}
```

O `$client_proto` guarda o protocolo que o visitante usou de verdade. Sem ele, atrás de outro proxy (Cloudflare Tunnel, por exemplo), o app acha que a conexão é insegura.

Declare os dois `listen`: se o domínio também resolver para o servidor dentro de casa, o navegador vai direto na 443.

Na Cloudflare, ajuste **Browser Cache TTL** para *Respect Existing Headers*. O padrão guarda arquivos `.js` por 4 horas.

## Notificações push

As chaves VAPID (a identidade do servidor perante o serviço de push) são geradas
na primeira boot e guardadas em `data/vapid.json`, junto do banco — nada para
configurar. Apagar esse arquivo derruba todas as assinaturas já feitas nos
aparelhos; para gerenciar as chaves à mão, defina `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` no `.env`, que têm prioridade.

Dois requisitos são do navegador, não do app:

- **HTTPS com certificado válido.** Sem isso o navegador não registra o service
  worker, e sem service worker não há push (nem modo offline). Certificado
  self-signed ou acesso por HTTP puro não servem — na prática, publique atrás de
  um proxy com certificado de verdade (Let's Encrypt, Cloudflare Tunnel).
- **No iPhone, o app instalado na tela de início** (iOS 16.4+). No Safari em aba
  o pedido de permissão nem aparece. No Android funciona também pela aba.

O agendador roda no próprio processo do backend: a cada minuto ele recalcula o
dia de quem tem aparelho assinado e dispara o aviso que acabou de vencer. Não há
fila de agendamentos — editar um ponto, mudar a jornada ou marcar um feriado já
valem no minuto seguinte.

## Atualizar

Faça o backup antes e depois rode:

```bash
git pull
docker compose up -d --build
```

## Backup e restauração

Tudo fica na pasta `data`. O app cria uma cópia por dia em `data/backups` e guarda as três últimas. Leve essa pasta para outro disco.

Para uma cópia na hora, com o app ligado:

```bash
docker compose exec app node -e "require('better-sqlite3')('/app/data/timetracker.db').exec(\"VACUUM INTO '/app/data/copia.db'\")"
```

O comando falha se `copia.db` já existir. Para restaurar, pare o app, apague `timetracker.db-wal` e `timetracker.db-shm`, ponha a cópia no lugar de `data/timetracker.db` e suba de novo.

## Problemas comuns

| O que aparece | O que fazer |
|---|---|
| `port is already allocated` | Mude `PORTA` no `.env` e suba de novo. |
| `SQLITE_CANTOPEN` ou `EACCES` | A pasta `data` não é sua. Rode `sudo chown -R $(id -u):$(id -g) data`. Se `id -u` não for 1000, ponha também `PUID` e `PGID` no `.env`. |
| `network ... not found` | Você está no modo com proxy: confira `PROXY_NETWORK`. |
| Outra coisa | Veja `docker compose logs -f`. |

Para parar: `docker compose down`. Seus dados continuam guardados.
