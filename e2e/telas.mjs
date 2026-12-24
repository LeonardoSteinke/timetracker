// Cria uma conta nova num servidor descartável e passa por todas as telas.
// Falha se uma tela quebrar, estourar a largura ou ficar sem imagem.
//   npm run telas   → refaz o build e grava docs/telas/
//   npm test        → só confere, sem gravar (usa o web/dist que já existe)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { ROTAS } from './rotas.mjs';
import { procurarCores, SO_DO_TEMA } from './cores.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DESTINO = path.join(RAIZ, 'docs', 'telas');
const SALVAR = !process.argv.includes('--sem-salvar');
const AGORA = '2026-12-16T16:20:00-03:00'; // uma quarta-feira à tarde
const HOJE = AGORA.slice(0, 10);
const Database = createRequire(path.join(RAIZ, 'server', 'package.json'))('better-sqlite3');
const NAVEGADOR = [
  process.env.NAVEGADOR,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/brave-browser',
].find((p) => p && existsSync(p));

// só o primeiro perfil grava imagens; os outros conferem largura e cores
const PERFIS = [
  { largura: 390, altura: 844, esquema: 'dark', tema: 'nocturno', salvar: SALVAR },
  { largura: 320, altura: 568, esquema: 'light', tema: 'nocturno' }, // o celular mais apertado
  { largura: 390, altura: 844, esquema: 'dark', tema: 'petroleo' },
  { largura: 320, altura: 568, esquema: 'light', tema: 'petroleo' },
];

async function subirServidor() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tt-telas-'));
  const porta = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn(
    process.execPath,
    ['--import', path.join(RAIZ, 'e2e', 'relogio.mjs'), path.join(RAIZ, 'server', 'index.js')],
    {
      env: {
        ...process.env,
        TZ: 'America/Sao_Paulo',
        RELOGIO: AGORA,
        DATA_DIR: dir,
        WEB_DIR: path.join(RAIZ, 'web', 'dist'),
        PORT: String(porta),
        JWT_SECRET: 'segredo-so-do-roteiro-de-telas',
        REGISTRATION_CODE: 'exemplo',
        API_RATE_LIMIT: '5000',
      },
      stdio: ['ignore', 'ignore', 'inherit'],
    }
  );
  // execução interrompida não pode deixar o servidor para trás
  const encerrar = () => proc.kill('SIGKILL');
  process.once('exit', encerrar);
  for (const sinal of ['SIGINT', 'SIGTERM']) process.once(sinal, () => process.exit(1));
  const url = `http://127.0.0.1:${porta}`;
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${url}/api/health`)).ok) break;
    } catch {
      assert.ok(i < 100, 'o servidor não subiu');
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  const parar = async () => {
    process.off('exit', encerrar);
    encerrar();
    await fs.rm(dir, { recursive: true, force: true });
  };
  return { url, banco: path.join(dir, 'timetracker.db'), parar };
}

async function percorrer(navegador, perfil) {
  const servidor = await subirServidor();
  const contexto = await navegador.newContext({
    viewport: { width: perfil.largura, height: perfil.altura },
    colorScheme: perfil.esquema,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) roteiro-de-telas',
  });
  await contexto.addInitScript((tema) => {
    if (!localStorage.getItem('timetracker.theme')) localStorage.setItem('timetracker.theme', tema);
  }, perfil.tema);
  const p = await contexto.newPage();
  await p.clock.setFixedTime(new Date(AGORA));
  const erros = [];
  p.on('pageerror', (e) => erros.push(`${p.url()}: ${e.message}`));
  p.on('response', (r) => r.status() >= 500 && erros.push(`${r.status()} em ${r.url()}`));

  const imagens = [];
  const misturas = new Map();
  const visitadas = new Set();

  async function foto(nome, titulo) {
    await p.waitForLoadState('networkidle');
    await p.locator('.spinner').waitFor({ state: 'detached' });
    await p.waitForTimeout(150);
    const caminho = new URL(p.url()).pathname.replace(/^\/dia\/.*/, '/dia/:date');
    const tela = await p.evaluate(() => {
      const raiz = document.querySelector('.welcome') ?? document.documentElement;
      return { sobra: raiz.scrollWidth - window.innerWidth, altura: raiz.scrollHeight };
    });
    if (tela.sobra > 0) erros.push(`${nome}: ${tela.sobra}px além da largura de ${perfil.largura}px`);
    if (await p.locator('.app-shell').count()) visitadas.add(caminho);
    if (await p.locator('.welcome').count()) visitadas.add('/boas-vindas');
    const ativo = await p.evaluate(() => document.documentElement.dataset.theme);
    const outro = ativo === 'petroleo' ? 'nocturno' : 'petroleo';
    for (const m of await p.evaluate(procurarCores, SO_DO_TEMA[outro][perfil.esquema])) {
      if (!misturas.has(m)) misturas.set(m, nome);
    }
    if (!perfil.salvar) return;
    const arquivo = `${String(imagens.length + 1).padStart(2, '0')}-${nome}.png`;
    // a tela inteira numa imagem só, sem a barra de baixo cortar o meio
    await p.setViewportSize({ width: perfil.largura, height: Math.max(perfil.altura, tela.altura) });
    await p.screenshot({ path: path.join(DESTINO, arquivo), animations: 'disabled' });
    await p.setViewportSize({ width: perfil.largura, height: perfil.altura });
    imagens.push({ arquivo, titulo });
  }

  // o botão de registrar não pode ficar atrás do menu (só na altura de um celular comum)
  async function botaoAVista(onde) {
    if (perfil.altura < 800) return;
    await p.waitForLoadState('networkidle');
    await p.locator('.spinner').waitFor({ state: 'detached' });
    const acao = await p.getByRole('button', { name: /^Registrar/ }).boundingBox();
    const menu = await p.locator('.bottom-nav').boundingBox();
    const sobra = Math.round(acao.y + acao.height - menu.y);
    if (sobra > 0) erros.push(`${onde}: o botão de registrar passa ${sobra}px por baixo do menu`);
  }

  const botao = (nome) => p.getByRole('button', { name: nome, exact: true });
  const clicar = (nome) => botao(nome).click();
  const ir = (rota) => p.goto(servidor.url + rota);
  async function api(metodo, rota, dados) {
    const r = await p.request.fetch(`${servidor.url}/api${rota}`, { method: metodo, data: dados });
    assert.ok(r.ok(), `${metodo} ${rota}: ${r.status()} ${await r.text()}`);
    return r.json();
  }

  try {
    // ── cadastro ──
    await ir('/');
    await foto('entrar', 'Entrar');
    await p.locator('.segmented').getByText('Criar conta').click();
    await p.getByLabel('Nome', { exact: true }).fill('Ana Exemplo');
    await p.getByLabel('Usuário').fill('ana');
    await p.getByLabel('Senha', { exact: true }).fill('senha-exemplo');
    await p.getByLabel('Confirmar senha').fill('senha-exemplo');
    await p.getByLabel(/Código de convite/).fill('exemplo');
    await foto('criar-conta', 'Criar conta');
    await p.locator('form button[type=submit]').click();
    await p.locator('.welcome').waitFor();

    // ── primeiros passos e assistente ──
    for (const nome of ['ponto', 'banco-de-horas', 'ferias-e-folgas']) {
      await foto(`apresentacao-${nome}`, `Apresentação: ${nome.replaceAll('-', ' ')}`);
      await clicar('Continuar');
    }
    await foto('assistente-dias', 'Assistente: dias de trabalho');
    await clicar('Continuar');
    await clicar('40h');
    await foto('assistente-horas', 'Assistente: horas por semana');
    await clicar('Continuar');
    await foto('assistente-intervalo', 'Assistente: intervalo mínimo');
    await clicar('Continuar');
    await foto('assistente-resumo', 'Assistente: resumo');
    await clicar('Ajustar dia a dia');
    await foto('assistente-ajuste', 'Assistente: ajuste dia a dia');
    await clicar('Salvar jornada');
    await p.getByText('Tudo pronto').waitFor();
    await foto('assistente-fim', 'Assistente: tudo pronto');
    await clicar('Começar a usar');
    await p.locator('.app-shell').waitFor();
    const salvo = await api('GET', '/settings');
    assert.equal(salvo.schedule['1'].expected, 480, 'o assistente não gravou a jornada de 40h');

    // ── conta vazia ──
    await botaoAVista('Hoje sem registros');
    await foto('hoje-primeiro-acesso', 'Hoje, sem nenhum registro');
    await clicar('Registrar entrada');
    await foto('hoje-confirmar-ponto', 'Confirmação do ponto');
    await clicar('Cancelar');

    // ── duas semanas de histórico: extra, falta, dia sem saída e exceções ──
    const dia = (date, ...horas) =>
      horas.reduce((fila, time) => fila.then(() => api('POST', '/punches', { date, time, force: true })), Promise.resolve());
    const comum = ['09:00', '12:00', '13:00', '18:00'];
    for (const d of ['01', '02', '03', '07', '10', '14']) await dia(`2026-12-${d}`, ...comum);
    await dia('2026-12-04', '09:00', '12:00', '13:00', '19:30');
    await dia('2026-12-09', '09:00', '12:00', '13:00', '16:00');
    await dia('2026-12-11', '09:00', '12:00', '13:00');
    await dia('2026-12-15', '08:30', '12:00', '13:00', '18:20');
    await dia(HOJE, '09:00', '12:00', '13:00');
    await api('PUT', '/overrides/2026-12-08', { kind: 'holiday', note: 'Feriado municipal' });
    await api('PUT', '/overrides/2026-12-18', { kind: 'dayoff' });
    // o SQLite carimba com o relógio real; sem isto as imagens mudariam todo dia
    const banco = new Database(servidor.banco);
    banco.prepare('UPDATE users SET created_at = ?').run('2026-12-01 12:00:00');
    banco.prepare('UPDATE access_log SET ts = ?').run('2026-12-01T12:00:00.000Z');
    banco.close();

    // ── telas principais ──
    await ir('/');
    await foto('hoje-trabalhando', 'Hoje, trabalhando (linha do tempo)');
    await p.getByRole('button', { name: 'Editar Entrada das 09:00' }).click();
    await foto('hoje-editar-registro', 'Editar um registro sem sair de Hoje');
    assert.equal(new URL(p.url()).pathname, '/', 'editar em Hoje saiu da tela');
    await clicar('Cancelar');
    await ir('/semana');
    await foto('semana', 'Semana');
    await ir('/historico');
    await foto('historico', 'Histórico');
    await clicar('Marcar férias ou folga em um período');
    await foto('historico-periodo', 'Histórico: exceção em período');
    await ir('/dia/2026-12-11');
    await foto('dia-sem-saida', 'Dia com a saída faltando');
    await ir('/dia/2026-12-15');
    await foto('dia', 'Edição de um dia');
    await p.getByText('Entrada', { exact: true }).first().click();
    await foto('dia-editar-registro', 'Editar ou excluir um registro');
    await clicar('Cancelar');
    await p.getByRole('button', { name: /Adicionar registro/ }).first().click();
    await foto('dia-novo-registro', 'Novo registro');
    assert.equal(await p.getByLabel('Horário', { exact: true }).inputValue(), '16:20', 'o novo registro não veio com a hora atual');
    await clicar('Intervalo');
    await p.getByLabel('Saída', { exact: true }).fill('15:00');
    await p.getByLabel('Volta', { exact: true }).fill('15:45');
    await foto('dia-novo-intervalo', 'Adicionar um intervalo (saída e volta)');
    const horasDoDia = async () => (await api('GET', '/reports/day?date=2026-12-15')).day.punches.map((x) => x.time);
    const antes = await horasDoDia();
    await clicar('Adicionar intervalo');
    await p.getByRole('dialog').waitFor({ state: 'detached' });
    assert.deepEqual(await horasDoDia(), [...antes, '15:00', '15:45'].sort());

    // excluir de um toque, com a volta
    await p.getByRole('button', { name: 'Editar Saída das 15:00' }).click();
    await clicar('Excluir registro');
    await p.locator('.undo-toast').waitFor();
    await foto('dia-excluido', 'Registro excluído, com a opção de desfazer');
    assert.equal((await horasDoDia()).includes('15:00'), false, 'não excluiu');
    await clicar('Desfazer');
    await p.getByRole('button', { name: 'Editar Saída das 15:00' }).waitFor();
    assert.deepEqual(await horasDoDia(), [...antes, '15:00', '15:45'].sort());

    // ── ajustes ──
    const ajustes = [
      ['/config', 'ajustes', 'Ajustes'],
      ['/config/jornada', 'ajustes-jornada', 'Jornada'],
      ['/config/notificacoes', 'ajustes-notificacoes', 'Notificações'],
      ['/config/preferencias', 'ajustes-preferencias', 'Fuso e início da semana'],
      ['/config/conta', 'ajustes-conta', 'Conta e senha'],
      ['/config/convites', 'ajustes-convites', 'Convites'],
      ['/config/aplicativo', 'ajustes-aplicativo', 'Aplicativo'],
      ['/config/temas', 'ajustes-temas', 'Temas'],
      ['/usuarios', 'usuarios', 'Usuários e acessos'],
      ['/boas-vindas', 'rever-primeiros-passos', 'Rever os primeiros passos'],
    ];
    for (const [rota, nome, titulo] of ajustes) {
      await ir(rota);
      await foto(nome, titulo);
    }

    // ── segundo trabalho ──
    await ir('/config/trabalhos');
    await foto('trabalhos-um', 'Trabalhos, com um só');
    await p.getByRole('link', { name: 'Adicionar trabalho' }).click();
    await p.getByLabel('Nome', { exact: true }).fill('Clínica');
    await foto('novo-trabalho-nome', 'Novo trabalho: nome');
    await clicar('Continuar');
    await clicar('Continuar');
    await clicar('30h');
    await clicar('Continuar');
    await clicar('Continuar');
    await foto('novo-trabalho-resumo', 'Novo trabalho: jornada');
    await clicar('Criar trabalho');
    const seletor = p.getByRole('navigation', { name: 'Trabalho' });
    await seletor.waitFor();
    const chip = (nome) => seletor.getByRole('button', { name: nome });
    const [j1, j2] = await api('GET', '/jobs');
    const pontosDeHoje = async (j) => (await api('GET', `/reports/day?date=${HOJE}&job=${j.id}`)).day.punches.length;

    // os dois abertos ao mesmo tempo, sem um mexer no outro
    await api('POST', `/punches?job=${j2.id}`, { date: '2026-12-15', time: '14:00' });
    await api('POST', `/punches?job=${j2.id}`, { date: '2026-12-15', time: '20:00' });
    await api('POST', `/punches?job=${j2.id}`, { date: HOJE, time: '14:00' });
    assert.deepEqual([await pontosDeHoje(j1), await pontosDeHoje(j2)], [3, 1]);
    await ir('/');
    await seletor.locator('.job-open').nth(1).waitFor();
    assert.equal(await chip('Clínica').getAttribute('aria-pressed'), 'true');
    await botaoAVista('Hoje com o seletor');
    await foto('hoje-segundo-trabalho', 'Hoje no segundo trabalho, com os dois abertos');
    await chip('Trabalho 1').click();
    await p.getByText('09:00', { exact: true }).first().waitFor();
    await foto('hoje-primeiro-trabalho', 'Hoje no primeiro trabalho');
    await ir('/semana');
    await chip('Clínica').click();
    await p.getByText('14:00 – 20:00').waitFor();
    await foto('semana-segundo-trabalho', 'Semana do segundo trabalho');

    // período marcado nos dois de uma vez
    await ir('/historico');
    await clicar('Marcar férias ou folga em um período');
    await p.getByLabel('De', { exact: true }).fill('2026-12-28');
    await p.getByLabel('Até', { exact: true }).fill('2026-12-31');
    await p.getByLabel('Valer para todos os trabalhos').check();
    await foto('periodo-todos-os-trabalhos', 'Período valendo para todos os trabalhos');
    await clicar('Aplicar ao período');
    await p.locator('.ok-msg').waitFor();
    for (const j of [j1, j2]) {
      const { overrides } = await api('GET', `/overrides?from=2026-12-28&to=2026-12-31&job=${j.id}`);
      assert.equal(overrides.length, 4, `férias não marcadas em ${j.name}`);
    }

    // sem internet: troca de trabalho e o ponto vai para o certo
    await ir('/');
    await chip('Clínica').waitFor();
    await p.waitForLoadState('networkidle');
    await contexto.setOffline(true);
    await chip('Trabalho 1').click();
    await clicar('Registrar saída');
    await clicar('Confirmar');
    await p.getByText('16:20', { exact: true }).first().waitFor();
    // o ponto ainda na fila também se corrige e se exclui, com volta
    await p.getByRole('button', { name: 'Editar Saída das 16:20' }).click();
    await clicar('−5 min');
    await clicar('Salvar horário');
    await p.getByRole('button', { name: 'Editar Saída das 16:15' }).click();
    await clicar('Excluir registro');
    await p.getByRole('button', { name: 'Editar Saída das 16:15' }).waitFor({ state: 'detached' });
    await clicar('Desfazer');
    await p.getByRole('button', { name: 'Editar Saída das 16:15' }).waitFor();
    await contexto.setOffline(false);
    for (let i = 0; (await pontosDeHoje(j1)) !== 4; i++) {
      assert.ok(i < 50, 'o ponto offline não chegou ao primeiro trabalho');
      await p.waitForTimeout(200);
    }
    assert.equal(await pontosDeHoje(j2), 1, 'o ponto offline caiu no trabalho errado');

    await ir('/config/trabalhos');
    await foto('trabalhos-dois', 'Trabalhos, com dois');
    p.once('dialog', (d) => d.accept());
    await p.locator('.card', { hasText: 'Clínica' }).getByRole('button', { name: 'Encerrar' }).click();
    await p.getByText('encerrado', { exact: true }).waitFor();
    await foto('trabalhos-encerrado', 'Um trabalho encerrado');
    await p.locator('.card', { hasText: 'Clínica' }).getByRole('button', { name: 'Ver histórico' }).click();
    await chip('Clínica (encerrado)').waitFor();
    await foto('historico-encerrado', 'Histórico de um trabalho encerrado');
    await chip('Trabalho 1').click();

    // ── a outra visualização e o outro tema ──
    await p.evaluate(() => localStorage.setItem('timetracker.view', 'painel'));
    await ir('/');
    await foto('hoje-painel', 'Hoje na visualização Painel');
    await p.evaluate(() => localStorage.setItem('timetracker.theme', 'petroleo'));
    await ir('/semana');
    await foto('semana-petroleo', 'Semana no tema Petróleo');

    for (const [m, onde] of misturas) erros.push(`cor do outro tema: ${m} (ex.: ${onde})`);
    for (const rota of ROTAS) if (!visitadas.has(rota)) erros.push(`rota sem imagem: ${rota}`);
    assert.deepEqual(erros, [], `${perfil.tema} ${perfil.esquema} ${perfil.largura}px:\n${erros.join('\n')}`);
    return imagens;
  } finally {
    await contexto.close();
    await servidor.parar();
  }
}

assert.ok(existsSync(path.join(RAIZ, 'web', 'dist', 'index.html')), 'sem build: rode npm run telas');
if (SALVAR) {
  await fs.rm(DESTINO, { recursive: true, force: true });
  await fs.mkdir(DESTINO, { recursive: true });
}
const navegador = await chromium.launch({ executablePath: NAVEGADOR });
try {
  for (const perfil of PERFIS) {
    const nome = `${perfil.tema} ${perfil.esquema} ${perfil.largura}px`;
    const imagens = await percorrer(navegador, perfil).catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
      return [];
    });
    console.log(`${process.exitCode ? 'conferido' : 'ok'} ${nome}`);
    if (!imagens.length) continue;
    const secoes = imagens.map(
      (i) => `### ${i.titulo}\n\n<img src="${i.arquivo}" width="300" alt="${i.titulo}">\n`
    );
    await fs.writeFile(
      path.join(DESTINO, 'README.md'),
      `# Telas do TimeTracker\n\nGeradas por \`cd e2e && npm run telas\` com uma conta nova e dados de exemplo. Não edite à mão.\n\n${secoes.join('\n')}`
    );
    console.log(`${imagens.length} imagens em docs/telas/`);
  }
} finally {
  await navegador.close();
}
