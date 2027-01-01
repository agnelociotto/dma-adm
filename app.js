// DMA ADM no navegador. Só fala com o Supabase pelas funções adm_* do banco,
// que conferem o papel de quem chama: MASTER e ADM leem; só MASTER altera.
"use strict";

const CFG = window.DMA_CONFIG;
const SESSION_KEY = "dma_adm_sessao";
const $ = (sel) => document.querySelector(sel);

// ---------------------------------------------------------------- utilidades

/** Texto seguro para HTML (nomes e e-mails vêm dos usuários). */
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
const BR = "pt-BR";
const ZONE = "America/Sao_Paulo";
const money = (v) => (Number(v) || 0).toLocaleString(BR, { style: "currency", currency: "BRL" });
const num = (v) => (Number(v) || 0).toLocaleString(BR);
const date = (v) => (v ? new Date(v).toLocaleDateString(BR, { timeZone: ZONE }) : "—");
const dateTime = (v) => (v ? new Date(v).toLocaleString(BR, { timeZone: ZONE, dateStyle: "short", timeStyle: "short" }) : "—");
function ago(v) {
  if (!v) return "nunca";
  const days = Math.floor((Date.now() - new Date(v).getTime()) / 86400000);
  if (days <= 0) return "hoje";
  if (days === 1) return "ontem";
  if (days < 60) return `há ${days} dias`;
  return `há ${Math.floor(days / 30)} meses`;
}

const TYPES = { MASTER: "Master", ADM: "Administrador", BETA: "Beta teste", INFLUENCER: "Influencer", COMUM: "Comum" };
const SITUATIONS = { EM_DIA: "Em dia", TESTE: "Em teste", TOLERANCIA: "Tolerância", VENCIDA: "Vencida", BLOQUEADA: "Bloqueada", ISENTA: "Isenta" };
const MODES = { AUTOMATICA: "Automática", ASSISTIDA: "Automática assistida", MANUAL: "Manual" };
const ASSIGNABLE = ["ADM", "BETA", "INFLUENCER", "COMUM"];

// ---------------------------------------------------------------- Supabase

let session = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
let role = null;

function saveSession(s) {
  session = s ? { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at, email: s.user?.email ?? session?.email } : null;
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

/** Mensagem amigável para um erro do Supabase. */
function friendly(status, body) {
  const text = body?.msg || body?.message || body?.error_description || body?.error || "";
  if (/invalid login credentials|invalid_grant/i.test(text)) return "E-mail ou senha incorretos.";
  if (/email not confirmed/i.test(text)) return "Confirme o e-mail antes de entrar.";
  if (status >= 500) return "O servidor não respondeu direito. Tente de novo.";
  return text || `Erro ${status}`;
}

async function auth(path, payload) {
  const res = await fetch(`${CFG.url}/auth/v1/${path}`, {
    method: "POST",
    headers: { apikey: CFG.anonKey, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(friendly(res.status, body));
  return body;
}

async function token() {
  if (!session) throw new Error("Entre na sua conta.");
  if (session.expires_at && session.expires_at * 1000 < Date.now() + 60000) {
    try {
      saveSession(await auth("token?grant_type=refresh_token", { refresh_token: session.refresh_token }));
    } catch (e) {
      saveSession(null);
      show();
      throw new Error("Sessão expirada. Entre de novo.");
    }
  }
  return session.access_token;
}

/** Chama uma função do banco (RPC). */
async function rpc(name, args = {}) {
  const res = await fetch(`${CFG.url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: CFG.anonKey, Authorization: `Bearer ${await token()}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(friendly(res.status, body));
  return body;
}

// ---------------------------------------------------------------- telas

async function show() {
  const logged = !!session;
  $("#login").hidden = logged;
  $("#top").hidden = true;
  $("#conteudo").innerHTML = "";
  if (!logged) return;
  $("#conteudo").innerHTML = `<p class="center muted">Carregando…</p>`;
  try {
    role = await rpc("meu_papel");
  } catch (e) {
    return message(e.message, true);
  }
  if (role !== "MASTER" && role !== "ADM") {
    return message(`Esta conta (${esc(session.email || "")}) não tem acesso ao DMA ADM. Só Master e Administrador entram.`, true);
  }
  $("#top").hidden = false;
  $("#aba-prints").hidden = role !== "MASTER";
  $("#who").textContent = `${session.email || ""} · ${role === "MASTER" ? "Master (pode alterar)" : "Administrador (só leitura)"}`;
  openTab(location.hash.slice(1) || "painel");
}

function message(html, withExit) {
  $("#conteudo").innerHTML = `<div class="card narrow center"><p>${html}</p>${withExit ? `<button class="ghost" onclick="logout()">Sair</button>` : ""}</div>`;
}

const TABS = { painel: dashboard, atividade: activity, usuarios: users, prints: prints, arvore: tree, variaveis: settings };

async function openTab(name) {
  if (!TABS[name] || (name === "prints" && role !== "MASTER")) name = "painel";
  location.hash = name;
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
  const box = $("#conteudo");
  box.innerHTML = `<p class="center muted">Carregando…</p>`;
  try {
    await TABS[name](box);
  } catch (e) {
    box.innerHTML = `<div class="card center"><p class="erro">${esc(e.message)}</p><button class="ghost" id="denovo">Tentar de novo</button></div>`;
    $("#denovo").onclick = () => openTab(name);
  }
}

function logout() {
  const t = session?.access_token;
  if (t) fetch(`${CFG.url}/auth/v1/logout`, { method: "POST", headers: { apikey: CFG.anonKey, Authorization: `Bearer ${t}` } }).catch(() => {});
  saveSession(null);
  role = null;
  show();
}
window.logout = logout;

function tiles(items) {
  return `<div class="tiles">${items.map(([label, value]) => `<div class="card tile"><div class="v">${esc(value)}</div><div class="muted">${esc(label)}</div></div>`).join("")}</div>`;
}

function breakdown(title, map, labels) {
  const rows = Object.keys(labels).filter((k) => map?.[k]).map((k) => `<tr><td>${labels[k]}</td><td style="text-align:right"><b>${num(map[k])}</b></td></tr>`);
  return rows.length ? `<div class="card"><b>${title}</b><table>${rows.join("")}</table></div>` : "";
}

// ---------------------------------------------------------------- Painel

async function dashboard(box) {
  const d = await rpc("adm_painel");
  const s = d.por_situacao || {};
  const comuns = d.por_classificacao?.COMUM || 0;
  const conversion = comuns ? `${((d.assinantes * 100) / comuns).toLocaleString(BR, { maximumFractionDigits: 1 })}%` : "—";
  const days = new Map((d.cadastros_por_dia || []).map((x) => [x.dia, x.n]));
  const series = [];
  for (let i = 29; i >= 0; i--) {
    const day = new Date(Date.now() - i * 86400000).toLocaleDateString("en-CA", { timeZone: ZONE });
    series.push(days.get(day) || 0);
  }
  const max = Math.max(1, ...series);
  const top = (d.top_indicadores || []).map((t) =>
    `<tr><td>${esc(t.nome)}</td><td>${num(t.indicados)}</td><td>${num(t.novos_30)}</td><td>${num(t.pagantes)}</td></tr>`).join("");
  const forecast = d.receita?.valor_assinatura != null ? money(d.receita.valor_assinatura * d.assinantes) : "—";

  box.innerHTML = `
    <div class="row"><span class="muted" style="flex:1">Atualizado ${dateTime(d.gerado_em)}</span><button class="ghost" id="atualizar">Atualizar</button></div>
    <h2>Usuários</h2>
    ${tiles([["Cadastrados", num(d.usuarios)], ["Assinantes em dia", num(d.assinantes)], ["Conversão (assinantes ÷ comuns)", conversion],
             ["Em teste", num(s.TESTE)], ["Vencidas e em tolerância", num((s.VENCIDA || 0) + (s.TOLERANCIA || 0))], ["Vencem em 7 dias", num(d.vencendo_7)]])}
    <div class="grid2" style="margin-top:10px">${breakdown("Por classificação", d.por_classificacao, TYPES)}${breakdown("Por situação", s, SITUATIONS)}</div>
    <p class="muted">Cartão recorrente ativo: ${num(d.recorrentes)}.</p>
    <h2>Novos usuários</h2>
    ${tiles([["Hoje", num(d.novos?.hoje)], ["7 dias", num(d.novos?.dias_7)], ["30 dias", num(d.novos?.dias_30)],
             ["Por indicação (30 dias)", num(d.novos?.indicados_30)], ["Direto da conta principal (30 dias)", num(d.novos?.diretos_30)]])}
    <div class="card" style="margin-top:10px"><b>Cadastros por dia (30 dias, máximo ${max})</b>
      <div class="bars">${series.map((n) => `<div class="${n ? "" : "zero"}" style="height:${n ? (n * 100) / max : 2}%" title="${n}"></div>`).join("")}</div>
      <div class="row muted"><span style="flex:1">há 30 dias</span><span>hoje</span></div></div>
    <h2>Quem mais indica</h2>
    <div class="card">${top ? `<table><tr><th>Nome</th><th>Indicados</th><th>Novos 30 d</th><th>Pagantes</th></tr>${top}</table>` : `<span class="muted">Ninguém indicou ainda.</span>`}</div>
    <h2>Uso do app</h2>
    ${tiles([["Ativos hoje", num(d.uso?.ativos_hoje)], ["Ativos 7 dias", num(d.uso?.ativos_7)], ["Ativos 30 dias", num(d.uso?.ativos_30)],
             ["Viagens 7 dias", num(d.uso?.viagens_7)], ["Ofertas lidas 7 dias", num(d.uso?.ofertas_7)]])}
    <p class="muted">Ativo = ficou online no DMA no período.</p>
    <h2>Receita</h2>
    ${tiles([["Este mês", money(d.receita?.mes)], ["Mês anterior", money(d.receita?.mes_anterior)], ["Total", money(d.receita?.total)],
             ["Previsão por mês (assinantes de hoje)", forecast]])}`;
  $("#atualizar").onclick = () => openTab("painel");
}

// ---------------------------------------------------------------- Atividade dos motoristas

/** Dia no Brasil (AAAA-MM-DD), n dias atrás. */
const dayAgo = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString("en-CA", { timeZone: ZONE });
/** Data sem hora (AAAA-MM-DD) para dd/mm/aaaa, sem passar por fuso. */
const plainDate = (v) => String(v).split("-").reverse().join("/");
const percent = (part, total) => (total ? `${Math.round((part * 100) / total)}%` : "—");
const hours = (minutes) => `${num(Math.floor(minutes / 60))}h${String(Math.round(minutes % 60)).padStart(2, "0")}`;
const PLATFORMS = { UBER: "Uber", 99: "99", PARTICULAR: "Particular", OUTRA: "Não identificada" };
const PERIODS = {
  hoje: ["Hoje", () => [dayAgo(0), dayAgo(0)]],
  ontem: ["Ontem", () => [dayAgo(1), dayAgo(1)]],
  dias7: ["7 dias", () => [dayAgo(6), dayAgo(0)]],
  dias30: ["30 dias", () => [dayAgo(29), dayAgo(0)]],
  mes: ["Este mês", () => [`${dayAgo(0).slice(0, 8)}01`, dayAgo(0)]],
};
const COLUMNS = [["recebidas", "Ofertas"], ["aceitas", "Aceitas"], ["taxa", "Aceitação"], ["recusadas", "Recusadas"], ["interesse", "Só interesse"],
  ["finalizadas", "Viagens feitas"], ["canceladas", "Canceladas"], ["minutos", "Jornada"]];

async function activity(box) {
  let period = "dias7";
  let [from, to] = PERIODS[period][1]();
  let list = [];
  let sort = "recebidas";
  let query = "";
  let request = 0;
  box.innerHTML = `
    <div class="chips" id="periodos"></div>
    <div class="row"><label class="date">De <input type="date" id="de"></label><label class="date">Até <input type="date" id="ate"></label></div>
    <p class="erro" id="erro-atividade"></p>
    <div id="totais"></div>
    <input id="busca-atividade" placeholder="Buscar motorista" style="margin:12px 0">
    <div class="card scroll"><table><thead><tr><th>Motorista</th>${COLUMNS.map(([k, name]) => `<th class="n"><button class="sort" data-sort="${k}">${name}</button></th>`).join("")}</tr></thead><tbody id="linhas-atividade"></tbody></table></div>
    <p class="muted">Toque em um motorista para ver as ofertas dele. São as que o DMA leu na tela: as que tocaram com o DMA desligado não aparecem, então o número real pode ser maior.
      Aceitas e recusadas vêm do botão tocado no card do DMA (no modo Automático, do que aconteceu na Uber). Oferta sem resposta conta como recusada. Só interesse é quem tocou em Tenho interesse e ficou sem a viagem.
      Viagens feitas incluem as digitadas à mão e as particulares, por isso podem passar das aceitas.</p>`;

  const render = () => {
    box.querySelectorAll("[data-sort]").forEach((b) => b.classList.toggle("on", b.dataset.sort === sort));
    const q = query.trim().toLowerCase();
    const rank = (u) => (sort === "taxa" ? (u.recebidas ? u.aceitas / u.recebidas : -1) : u[sort]);
    const shown = list.filter((u) => !q || [u.nome, u.email].some((v) => (v || "").toLowerCase().includes(q))).sort((a, b) => rank(b) - rank(a));
    const cell = (u, k) => (k === "taxa" ? percent(u.aceitas, u.recebidas) : k === "minutos" ? hours(u.minutos) : num(u[k]));
    $("#linhas-atividade").innerHTML = shown.map((u) => `
      <tr class="click" data-id="${u.id}"><td><b>${esc(u.nome)}</b><br><span class="muted">${esc(TYPES[u.classificacao] || u.classificacao)}</span></td>
        ${COLUMNS.map(([k]) => `<td class="n">${cell(u, k)}</td>`).join("")}</tr>`).join("")
      || `<tr><td colspan="${COLUMNS.length + 1}" class="muted">Nenhum motorista encontrado.</td></tr>`;
    $("#linhas-atividade").querySelectorAll("tr[data-id]").forEach((tr) => (tr.onclick = () => activityDialog(shown.find((u) => String(u.id) === tr.dataset.id), from, to, shown)));
  };
  const load = async () => {
    const mine = ++request;
    $("#de").value = from;
    $("#ate").value = to;
    $("#periodos").innerHTML = Object.entries(PERIODS).map(([k, [name]]) => `<button class="chip ${k === period ? "on" : ""}" data-p="${k}">${name}</button>`).join("");
    $("#periodos").querySelectorAll("button").forEach((b) => (b.onclick = () => { period = b.dataset.p; [from, to] = PERIODS[period][1](); load(); }));
    $("#erro-atividade").textContent = "";
    try {
      const rows = await rpc("adm_atividades", { p_de: from, p_ate: to });
      if (mine !== request || !$("#totais")) return; // já pediu outro período ou saiu da aba
      list = rows;
    } catch (e) {
      if (mine !== request || !$("#totais")) return;
      list = [];
      $("#erro-atividade").textContent = e.message;
    }
    const sum = (k) => list.reduce((t, u) => t + Number(u[k]), 0);
    const active = list.filter((u) => u.recebidas || u.finalizadas || u.canceladas || u.jornadas).length;
    $("#totais").innerHTML = tiles([["Motoristas com atividade", `${num(active)} de ${num(list.length)}`], ["Ofertas recebidas", num(sum("recebidas"))],
      ["Aceitas", num(sum("aceitas"))], ["Taxa de aceitação", percent(sum("aceitas"), sum("recebidas"))],
      ["Viagens feitas", num(sum("finalizadas"))], ["Viagens canceladas", num(sum("canceladas"))]]);
    render();
  };
  const custom = () => {
    if (!$("#de").value || !$("#ate").value) return;
    [from, to] = [$("#de").value, $("#ate").value].sort();
    period = null;
    load();
  };
  $("#de").onchange = custom;
  $("#ate").onchange = custom;
  $("#busca-atividade").oninput = (e) => { query = e.target.value; render(); };
  box.querySelectorAll("[data-sort]").forEach((b) => (b.onclick = () => { sort = b.dataset.sort; render(); }));
  await load();
}

async function activityDialog(u, from, to, drivers) {
  const dlg = $("#dialogo");
  const other = u.canceladas - u.canceladas_passageiro - u.canceladas_motorista;
  dlg.innerHTML = `
    <h2 style="margin-top:0">${esc(u.nome)}</h2>
    <p class="muted">${from === to ? plainDate(from) : `${plainDate(from)} a ${plainDate(to)}`}</p>
    <dl>
      <dt>Ofertas recebidas</dt><dd>${num(u.recebidas)}</dd>
      <dt>Aceitas</dt><dd>${num(u.aceitas)} (${percent(u.aceitas, u.recebidas)})</dd>
      <dt>Recusadas</dt><dd>${num(u.recusadas)} (${percent(u.recusadas, u.recebidas)})</dd>
      <dt>Interesse sem a viagem</dt><dd>${num(u.interesse)}</dd>
      <dt>Viagens feitas</dt><dd>${num(u.finalizadas)}</dd>
      <dt>Canceladas pelo passageiro</dt><dd>${num(u.canceladas_passageiro)}</dd>
      <dt>Canceladas pelo motorista</dt><dd>${num(u.canceladas_motorista)}</dd>
      ${other ? `<dt>Canceladas sem informar por quem</dt><dd>${num(other)}</dd>` : ""}
      <dt>Jornadas</dt><dd>${num(u.jornadas)} (${hours(u.minutos)})</dd>
    </dl>
    <div id="detalhe"><p class="muted">Carregando…</p></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="ghost" id="ver-ofertas">Ver ofertas</button><button class="primary" id="fechar">Fechar</button></div>`;
  $("#fechar").onclick = () => dlg.close();
  $("#ver-ofertas").onclick = () => { dlg.close(); offersPage(u, from, to, "atividade", drivers); };
  dlg.showModal();
  const detail = $("#detalhe");
  const table = (title, first, rows, name) => `<b>${title}</b><div class="scroll"><table><tr><th>${first}</th><th class="n">Ofertas</th><th class="n">Aceitas</th><th class="n">Feitas</th><th class="n">Canceladas</th></tr>
    ${rows.map((r) => `<tr><td>${esc(name(r))}</td><td class="n">${num(r.recebidas)}</td><td class="n">${num(r.aceitas)}</td><td class="n">${num(r.finalizadas)}</td><td class="n">${num(r.canceladas)}</td></tr>`).join("")}</table></div>`;
  try {
    const d = await rpc("adm_atividade_motorista", { p_usuario: u.id, p_de: from, p_ate: to });
    detail.innerHTML = d.por_dia.length
      ? table("Por aplicativo", "Aplicativo", d.por_plataforma, (r) => PLATFORMS[r.plataforma] || r.plataforma) + "<br>" + table("Por dia", "Dia", d.por_dia, (r) => plainDate(r.dia))
      : `<p class="muted">Nenhuma oferta ou viagem neste período.</p>`;
  } catch (e) {
    detail.innerHTML = `<p class="erro">${esc(e.message)}</p>`;
  }
}

// ---------------------------------------------------------------- Ofertas de um motorista

const ACTIONS = { ACEITA: "Aceita", RECUSADA: "Recusada", INTERESSE: "Só interesse" };
const OFFER_PAGE = 100;
const decimal = (v) => Number(v).toLocaleString(BR, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const plainMoney = (v) => Number(v).toLocaleString(BR, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const optMoney = (v) => (v == null ? "—" : money(v));
const leg = (min, km) => (min == null && km == null ? "—" : [min == null ? null : `${num(min)} min`, km == null ? null : `${decimal(km)} km`].filter(Boolean).join(" · "));

/** Preferências atuais do motorista, em linhas de <dl>. */
function preferenceRows(f) {
  if (!f) return `<dt>Preferências</dt><dd>ainda não salvou</dd>`;
  const range = (min, goal, fmt) => (min == null ? "—" : `mínimo ${fmt(min)} · meta ${fmt(goal)}`);
  const grade = (v) => Number(v).toLocaleString(BR, { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  const fuel = [f.combustivel, f.preco != null ? `${money(f.preco)}/${f.unidade || "L"}` : "sem preço", f.consumo != null ? `${decimal(f.consumo)} km/${f.unidade || "L"}` : "sem consumo"].filter(Boolean).join(" · ");
  const rows = [
    ["R$/km", range(f.por_km_min, f.por_km_meta, money)],
    ["R$/h", range(f.por_hora_min, f.por_hora_meta, money)],
    ["Nota do passageiro", range(f.nota_min, f.nota_meta, grade)],
    ["Meta por dia", f.meta_diaria != null ? money(f.meta_diaria) : "não definida"],
    ["Meta por jornada", f.meta_jornada != null ? money(f.meta_jornada) : "não definida"],
    ["Combustível", fuel],
    ["Custo por km", f.custo_km != null ? money(f.custo_km) : "falta preço ou consumo"],
    ["Categorias que aceita", f.categorias ? f.categorias.join(", ") || "nenhuma" : "todas"],
    ["Paradas no card", f.paradas_mostrar ? `mostra${f.paradas_piora ? " e piora a nota da oferta" : ""}` : "não mostra"],
    ["Gravação das viagens", MODES[f.modo_gravacao] || "—"],
    ["Tempo do card", f.tempo_card_s ? `${num(f.tempo_card_s)} s` : "até tocar"],
    ["Jornada com km zerado", f.jornada_km_zero ? "sim" : "não"],
    ["Alteradas em", dateTime(f.atualizado_em)],
  ];
  return rows.map(([name, value]) => `<dt>${name}</dt><dd>${esc(value)}</dd>`).join("");
}

/** O que aconteceu depois da oferta: viagem feita, cancelada ou em andamento. */
function outcome(o) {
  const v = o.viagem;
  if (!v) return "";
  if (v.situacao === "FINALIZADA") {
    const total = Number(v.valor || 0) + Number(v.gorjeta || 0);
    return `Viagem feita${o.valor != null && Math.abs(total - o.valor) >= 0.01 ? `, recebeu ${money(total)}` : ""}`;
  }
  if (v.situacao === "CANCELADA") return `Cancelada${v.cancelado_por === "PASSAGEIRO" ? " pelo passageiro" : v.cancelado_por === "MOTORISTA" ? " pelo motorista" : ""}`;
  return "Viagem em andamento";
}

/** Resumo do motorista: totais, padrão de aceite e gráficos. */
function summaryHtml(offers) {
  if (!offers.length) return "";
  const p = PADRAO.pattern(offers);
  const accepted = offers.filter((o) => o.aceitou);
  const average = (list, key) => {
    const known = list.filter((o) => o[key] != null);
    return known.length ? money(known.reduce((t, o) => t + Number(o[key]), 0) / known.length) : "—";
  };
  const wanted = offers.filter((o) => o.quis);
  const refused = offers.filter((o) => !o.quis);
  const compare = [["Valor", "valor"], ["R$/km", "porKm"], ["R$/h", "porHora"], ["Lucro estimado", "lucro"]]
    .map(([name, key]) => `<tr><td>${name}</td><td class="n">${average(wanted, key)}</td><td class="n">${average(refused, key)}</td></tr>`).join("");
  const share = (c) => `${percent(c.wanted, c.total)} (${num(c.wanted)} de ${num(c.total)})`;

  let text;
  if (!p.enough) {
    text = `<p>Ainda não dá para dizer se há um padrão. São ${num(p.total)} ofertas, ${num(p.wanted)} com Aceitar ou Tenho interesse. Preciso de pelo menos 30 ofertas, com 8 aceitas e 8 recusadas. Tente um período maior.</p>
      ${p.total >= 30 && p.wanted < 8 ? `<p class="muted">Quando o motorista aceita direto na Uber ou na 99, sem tocar no card do DMA, a oferta aparece aqui como recusada.</p>` : ""}`;
  } else if (!p.findings.length) {
    text = `<p>Não apareceu um padrão claro: nenhuma das medidas separa bem as ofertas que ele aceita das que recusa.</p>`;
  } else {
    text = `<p>Ele aceita ${percent(p.wanted, p.total)} do que recebe. O que mais muda essa conta:</p>
      <ul>${p.findings.map((f) => `<li>Quando <b>${esc(f.text)}</b>, aceita ${share(f.inside)}. Fora disso, ${share(f.outside)}.</li>`).join("")}</ul>
      ${p.combo ? `<p>Quando ${p.combo.texts.map((t) => `<b>${esc(t)}</b>`).join(" e ")}, aceita ${share(p.combo)}.</p>` : ""}
      <p class="muted">É o que os números mostram, não o motivo dele. Só entram diferenças difíceis de explicar por acaso.</p>`;
  }

  const days = PADRAO.perDay(offers);
  const max = Math.max(...days.map((d) => d.total));
  const bar = (n, name) => (n ? `<i class="${name}" style="flex-grow:${n}"></i>` : "");
  const daily = days.length > 1 ? `<div class="card"><b>Ofertas por dia</b> <span class="muted">(dia mais cheio: ${num(max)})</span>
      <div class="legend"><span><i class="quis"></i>Aceitas ou com interesse</span><span><i class="recusou"></i>Recusadas</span></div>
      <div class="stack">${days.map((d) => `<div title="${plainDate(d.dia)}: ${num(d.total)} ofertas, ${num(d.wanted)} aceitas ou com interesse"><div style="height:${(d.total * 100) / max}%">${bar(d.total - d.wanted, "recusou")}${bar(d.wanted, "quis")}</div></div>`).join("")}</div>
      <div class="row muted"><span style="flex:1">${plainDate(days[0].dia)}</span><span>${plainDate(days[days.length - 1].dia)}</span></div></div>` : "";
  const chart = (g) => `<div class="card"><b>${esc(g.title)}</b>${g.rows.map((c) => `
      <div class="rate" title="${esc(c.label)}: ${num(c.wanted)} de ${num(c.total)}"><div class="row"><span style="flex:1">${esc(c.label)}</span><span><b>${percent(c.wanted, c.total)}</b> <span class="muted">${num(c.wanted)} de ${num(c.total)}</span></span></div>
      <div class="track"><i style="width:${(c.wanted * 100) / c.total}%"></i></div></div>`).join("")}</div>`;

  return `<h2>Resumo</h2>
    ${tiles([["Ofertas", num(p.total)], ["Aceitas", `${num(accepted.length)} (${percent(accepted.length, p.total)})`], ["Só interesse", num(p.wanted - accepted.length)],
      ["Recusadas", `${num(p.total - p.wanted)} (${percent(p.total - p.wanted, p.total)})`], ["Valor das aceitas", money(accepted.reduce((t, o) => t + Number(o.valor || 0), 0))]])}
    <div class="grid2" style="margin-top:10px">
      <div class="card"><b>Padrão de aceite</b>${text}</div>
      <div class="card"><b>Média das ofertas</b><table><tr><th></th><th class="n">Aceitas ou com interesse</th><th class="n">Recusadas</th></tr>${compare}</table></div>
    </div>
    ${daily ? `<div style="margin-top:10px">${daily}</div>` : ""}
    <h2>Quanto ele aceita em cada situação</h2>
    <p class="muted">A barra é a parte das ofertas que ele aceitou ou em que tocou em Tenho interesse. Com poucas ofertas, a porcentagem engana: olhe o número ao lado.</p>
    <div class="grid2">${PADRAO.groups(offers).map(chart).join("")}</div>
    <h2>Valores por categoria</h2>`;
}

let offersView = "carrossel"; // ou "lista"; vale até fechar o site

/**
 * Página com as ofertas do motorista [u]. [back] é a aba para onde o Voltar leva e
 * [drivers] a lista de onde ele veio, para passar ao motorista anterior ou seguinte.
 */
async function offersPage(u, from, to, back, drivers = [u]) {
  const box = $("#conteudo");
  let action = null;
  let rows = [];
  let request = 0;
  box.innerHTML = `
    <div class="row"><button class="ghost" id="voltar">‹ Voltar</button><h2 style="margin:0;flex:1">Ofertas de ${esc(u.nome)}</h2>
      ${drivers.length > 1 ? `<button class="ghost" id="of-anterior" ${drivers.indexOf(u) <= 0 ? "disabled" : ""}>‹ Motorista anterior</button><button class="ghost" id="of-proximo" ${drivers.indexOf(u) >= drivers.length - 1 ? "disabled" : ""}>Próximo motorista ›</button>` : ""}</div>
    <div class="row" style="margin-top:10px"><label class="date">De <input type="date" id="of-de" value="${esc(from)}"></label><label class="date">Até <input type="date" id="of-ate" value="${esc(to)}"></label></div>
    <p class="erro" id="of-erro"></p>
    <div id="of-preferencias"></div>
    <div id="of-resumo"></div>
    <div id="of-categorias"></div>
    <h2>Ofertas</h2>
    <div class="row"><div class="chips" id="of-acoes" style="flex:1"></div><div class="chips" id="of-modo"><button class="chip" data-m="carrossel">Carrossel</button><button class="chip" data-m="lista">Lista</button></div></div>
    <div id="of-carrossel">
      <div class="row"><button class="ghost" id="of-esq" aria-label="Oferta anterior">‹</button><span id="of-posicao" class="muted" style="flex:1;text-align:center"></span><button class="ghost" id="of-dir" aria-label="Próxima oferta">›</button></div>
      <div class="carousel" id="of-cards" tabindex="0" aria-label="Ofertas, da mais recente para a mais antiga"></div>
    </div>
    <div id="of-lista" class="card scroll"><table><thead><tr><th>Quando</th><th>Categoria</th><th class="n">Valor</th><th class="n">R$/km</th><th class="n">R$/h</th><th class="n">Combustível</th><th class="n">Lucro estimado</th><th class="n">Até o passageiro</th><th class="n">Viagem</th><th>Ação do motorista</th></tr></thead><tbody id="of-linhas"></tbody></table></div>
    <div class="center" style="padding:14px"><button class="ghost" id="of-mais" hidden>Mostrar mais</button></div>
    <p class="muted">Leituras repetidas do mesmo card aparecem uma vez, e oferta sem resposta conta como recusada. R$/km e R$/h contam também o trajeto até o passageiro.
      Cores, mínimos, metas, combustível e lucro usam as preferências que o motorista tinha na hora da oferta. Lucro estimado é o valor menos o combustível; sem preço ou consumo nas preferências, não dá para calcular.
      Os endereços não aparecem aqui, para proteger os passageiros.${role === "MASTER" ? " O print mostra a tela inteira do motorista, com os endereços: só o Master pode abrir." : ""}</p>`;
  $("#voltar").onclick = () => openTab(back);
  const go = (step) => () => offersPage(drivers[drivers.indexOf(u) + step], from, to, back, drivers);
  if ($("#of-anterior")) { $("#of-anterior").onclick = go(-1); $("#of-proximo").onclick = go(1); }

  const note = { GOOD: "bom", FAIR: "medio", BAD: "ruim" };
  const limits = (min, goal) => (min == null || goal == null ? "" : `<br><span class="muted">mín. ${plainMoney(min)} · meta ${plainMoney(goal)}</span>`);
  const extrasOf = (o) => {
    const extras = [o.dinamico ? `dinâmico ${money(o.dinamico)}` : "", o.paradas ? `${num(o.paradas)} parada${o.paradas > 1 ? "s" : ""}` : "", o.direcionada ? "direcionada" : "",
      o.incompleta ? "leitura incompleta" : "", o.manual ? "lida pelo botão" : ""].filter(Boolean).join(" · ");
    return extras;
  };
  const afterOf = (o) => [outcome(o), o.segundos != null ? `respondeu em ${num(o.segundos)} s` : o.acao === "RECUSADA" ? "não respondeu" : ""].filter(Boolean).join(" · ");
  const line = (o) => {
    const extras = extrasOf(o);
    const after = afterOf(o);
    return `<tr class="${o.print ? "has-print" : ""}"${o.print ? ` data-oferta="${esc(o.id)}"` : ""}>
      <td style="white-space:nowrap">${dateTime(o.lida_em)}${role !== "MASTER" ? "" : o.print ? `<br><button class="see-print">Ver print</button>` : `<br><span class="muted">Sem print gravado</span>`}</td>
      <td><b>${esc(o.categoria || "Não lida")}</b><br><span class="muted">${esc([PLATFORMS[o.plataforma] || o.plataforma, extras].filter(Boolean).join(" · "))}</span></td>
      <td class="n"><b>${optMoney(o.valor)}</b></td>
      <td class="n"><b class="${note[o.nota_km] || ""}">${optMoney(o.por_km)}</b>${limits(o.km_min, o.km_meta)}</td>
      <td class="n"><b class="${note[o.nota_hora] || ""}">${optMoney(o.por_hora)}</b>${limits(o.hora_min, o.hora_meta)}</td>
      <td class="n">${optMoney(o.custo)}</td>
      <td class="n"><b>${optMoney(o.lucro)}</b>${o.lucro_km != null ? `<br><span class="muted">${money(o.lucro_km)}/km · ${optMoney(o.lucro_hora)}/h</span>` : ""}</td>
      <td class="n">${leg(o.embarque_min, o.embarque_km)}</td>
      <td class="n">${leg(o.viagem_min, o.viagem_km)}</td>
      <td><span class="tag ${esc(o.acao)}">${esc(ACTIONS[o.acao] || o.acao)}</span>${after ? `<br><span class="muted">${esc(after)}</span>` : ""}</td></tr>`;
  };
  const offerCard = (o) => {
    const extras = extrasOf(o);
    const after = afterOf(o);
    return `<article class="card offer ${esc(o.acao)}${o.print ? " has-print" : ""}"${o.print ? ` data-oferta="${esc(o.id)}"` : ""}>
      <div class="row"><span class="muted" style="flex:1">${dateTime(o.lida_em)}</span><span class="tag ${esc(o.acao)}">${esc(ACTIONS[o.acao] || o.acao)}</span></div>
      <div><b>${esc(o.categoria || "Categoria não lida")}</b> <span class="muted">${esc(PLATFORMS[o.plataforma] || o.plataforma)}</span></div>
      <div class="price">${optMoney(o.valor)}</div>
      <div class="pair"><div><span class="muted">R$/km</span><br><b class="${note[o.nota_km] || ""}">${optMoney(o.por_km)}</b>${limits(o.km_min, o.km_meta)}</div>
        <div><span class="muted">R$/h</span><br><b class="${note[o.nota_hora] || ""}">${optMoney(o.por_hora)}</b>${limits(o.hora_min, o.hora_meta)}</div></div>
      <dl><dt>Até o passageiro</dt><dd>${leg(o.embarque_min, o.embarque_km)}</dd>
        <dt>Viagem</dt><dd>${leg(o.viagem_min, o.viagem_km)}</dd>
        <dt>Combustível</dt><dd>${optMoney(o.custo)}</dd>
        <dt>Lucro estimado</dt><dd>${optMoney(o.lucro)}</dd>
        ${o.lucro_km != null ? `<dt>Lucro por km e hora</dt><dd>${money(o.lucro_km)} · ${optMoney(o.lucro_hora)}</dd>` : ""}</dl>
      ${extras ? `<div class="muted">${esc(extras)}</div>` : ""}${after ? `<div class="muted">${esc(after)}</div>` : ""}
      ${role !== "MASTER" ? "" : o.print ? `<button class="see-print">Ver print</button>` : `<div class="muted">Sem print gravado</div>`}
    </article>`;
  };
  const cards = $("#of-cards");
  let total = 0;
  let loading = false;
  const step = () => (cards.children[1] ? cards.children[1].offsetLeft - cards.children[0].offsetLeft : cards.clientWidth) || 1;
  /** Mostra em que oferta está e busca as próximas perto do fim. */
  const position = () => {
    if (offersView !== "carrossel" || !$("#of-posicao")) return;
    const first = Math.min(rows.length, Math.round(cards.scrollLeft / step()) + 1);
    const last = Math.min(rows.length, first + Math.max(1, Math.floor((cards.clientWidth + 12) / step())) - 1);
    $("#of-posicao").textContent = rows.length ? `${first === last ? `Oferta ${num(first)}` : `Ofertas ${num(first)} a ${num(last)}`} de ${num(total)}` : "";
    $("#of-esq").disabled = cards.scrollLeft <= 1;
    $("#of-dir").disabled = last >= total;
    if (!loading && rows.length < total && last > rows.length - 15) load(true);
  };
  const move = (direction) => cards.scrollBy({ left: direction * Math.max(1, Math.floor((cards.clientWidth + 12) / step())) * step(), behavior: "smooth" });
  cards.onscroll = position;
  cards.onkeydown = (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    move(e.key === "ArrowLeft" ? -1 : 1);
  };
  cards.onclick = $("#of-linhas").onclick = (e) => {
    const card = e.target.closest("[data-oferta]");
    if (!card || String(getSelection())) return; // selecionando um texto do card
    const o = rows.find((r) => r.id === card.dataset.oferta);
    if (o) offerPrint(o);
  };
  $("#of-esq").onclick = () => move(-1);
  $("#of-dir").onclick = () => move(1);
  const view = () => {
    box.querySelectorAll("[data-m]").forEach((b) => b.classList.toggle("on", b.dataset.m === offersView));
    $("#of-carrossel").hidden = offersView !== "carrossel";
    $("#of-lista").hidden = offersView !== "lista";
    $("#of-mais").hidden = offersView !== "lista" || rows.length >= total;
    position();
  };
  box.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => { offersView = b.dataset.m; view(); }));
  const load = async (more) => {
    const mine = ++request;
    loading = true;
    const skip = more ? rows.length : 0;
    $("#of-erro").textContent = "";
    $("#of-mais").disabled = true;
    if (!more) {
      $("#of-linhas").innerHTML = `<tr><td colspan="10" class="muted">Carregando…</td></tr>`;
      cards.innerHTML = `<p class="muted">Carregando…</p>`;
      $("#of-posicao").textContent = "";
    }
    let d;
    try {
      d = await rpc("adm_ofertas", { p_usuario: u.id, p_de: from, p_ate: to, p_acao: action, p_limite: OFFER_PAGE, p_pular: skip });
    } catch (e) {
      if (mine !== request || !$("#of-linhas")) return;
      $("#of-erro").textContent = e.message;
      $("#of-mais").disabled = false;
      if (!more) { rows = []; total = 0; $("#of-linhas").innerHTML = ""; cards.innerHTML = ""; view(); }
      return; // loading segue ligado: não insiste sozinho; o botão ou outro filtro tenta de novo
    }
    if (mine !== request || !$("#of-linhas")) return; // já pediu outro filtro ou saiu da página
    loading = false;
    total = d.total;
    rows = more ? rows.concat(d.ofertas) : d.ofertas;
    const all = Object.values(d.por_acao).reduce((t, n) => t + n, 0);
    $("#of-acoes").innerHTML = [[null, `Todas (${num(all)})`], ...Object.keys(ACTIONS).filter((k) => d.por_acao[k] || k === action).map((k) => [k, `${ACTIONS[k]} (${num(d.por_acao[k])})`])]
      .map(([k, name]) => `<button class="chip ${k === action ? "on" : ""}" data-a="${k ?? ""}">${name}</button>`).join("");
    $("#of-acoes").querySelectorAll("button").forEach((b) => (b.onclick = () => { action = b.dataset.a || null; load(false); }));
    if (!$("#of-preferencias").innerHTML) $("#of-preferencias").innerHTML = `<details class="card" style="margin-bottom:10px"><summary><b>Preferências atuais do motorista</b></summary><dl>${preferenceRows(d.preferencias)}</dl></details>`;
    $("#of-categorias").innerHTML = d.por_categoria.length ? `<div class="card scroll"><b>Por categoria</b><table><tr><th>Categoria</th><th class="n">Ofertas</th><th class="n">Aceitas</th><th class="n">Aceitação</th><th class="n">Valor médio</th><th class="n">Média das aceitas</th><th class="n">R$/km médio</th><th class="n">R$/h médio</th><th class="n">Lucro médio</th></tr>
      ${d.por_categoria.map((c) => `<tr><td>${esc(c.categoria || "Não lida")} <span class="muted">${esc(PLATFORMS[c.plataforma] || c.plataforma)}</span></td><td class="n">${num(c.ofertas)}</td><td class="n">${num(c.aceitas)}</td><td class="n">${percent(c.aceitas, c.ofertas)}</td><td class="n">${optMoney(c.valor_medio)}</td><td class="n">${optMoney(c.valor_medio_aceitas)}</td><td class="n">${optMoney(c.por_km)}</td><td class="n">${optMoney(c.por_hora)}</td><td class="n">${optMoney(c.lucro_medio)}</td></tr>`).join("")}</table></div>` : "";
    $("#of-linhas").innerHTML = rows.map(line).join("") || `<tr><td colspan="10" class="muted">Nenhuma oferta neste período.</td></tr>`;
    if (more) cards.insertAdjacentHTML("beforeend", d.ofertas.map(offerCard).join(""));
    else {
      cards.innerHTML = rows.map(offerCard).join("") || `<p class="muted">Nenhuma oferta neste período.</p>`;
      cards.scrollLeft = 0;
    }
    $("#of-mais").disabled = false;
    $("#of-mais").textContent = `Mostrar mais (${num(rows.length)} de ${num(total)})`;
    view();
  };
  const period = () => {
    if (!$("#of-de").value || !$("#of-ate").value) return;
    [from, to] = [$("#of-de").value, $("#of-ate").value].sort();
    $("#of-de").value = from;
    $("#of-ate").value = to;
    summary();
    load(false);
  };
  let summaryRequest = 0;
  const summary = async () => {
    const mine = ++summaryRequest;
    let html;
    try {
      html = summaryHtml(PADRAO.read(await rpc("adm_ofertas_pontos", { p_usuario: u.id, p_de: from, p_ate: to })));
    } catch (e) {
      html = `<p class="erro">${esc(e.message)}</p>`;
    }
    if (mine === summaryRequest && box.contains(cards)) $("#of-resumo").innerHTML = html;
  };
  $("#of-de").onchange = period;
  $("#of-ate").onchange = period;
  $("#of-mais").onclick = () => load(true);
  window.scrollTo(0, 0);
  await Promise.all([summary(), load(false)]);
}

/** Print da oferta clicada no carrossel. Fecha no botão, no Esc ou clicando fora. */
async function offerPrint(o) {
  const dlg = $("#dialogo");
  let url = null;
  dlg.innerHTML = `
    <div class="row"><div style="flex:1"><b>${esc(o.categoria || "Categoria não lida")} · ${optMoney(o.valor)}</b><br><span class="muted">${dateTime(o.lida_em)} · leitura ${esc(o.id.slice(0, 8))}</span></div><button class="primary" id="fechar">Fechar</button></div>
    <div class="shot" id="print-oferta"><p class="muted center">Abrindo o print…</p></div>`;
  const shot = $("#print-oferta");
  $("#fechar").onclick = () => dlg.close();
  dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
  dlg.onclose = () => { dlg.onclick = dlg.onclose = null; if (url) URL.revokeObjectURL(url); };
  dlg.showModal();
  try {
    const blob = await fetchPrint(o.print);
    if (!dlg.open || !dlg.contains(shot)) return; // já fechou ou abriu outra
    url = URL.createObjectURL(blob);
    shot.innerHTML = `<img alt="Print da tela do motorista na hora da oferta" src="${url}">`;
  } catch (e) {
    shot.innerHTML = `<p class="erro center">${esc(e.message)}</p>`;
  }
}

// ---------------------------------------------------------------- Usuários

async function users(box) {
  const list = await rpc("adm_usuarios");
  let query = "";
  let filter = null;
  const versions = [...new Set(list.map((u) => u.versao).filter(Boolean))].sort((a, b) => b.localeCompare(a, BR, { numeric: true }));
  box.innerHTML = `
    <input id="busca" placeholder="Buscar nome, e-mail, telefone, código ou celular">
    <div class="chips" id="filtros"></div>
    <div class="card scroll"><table><thead><tr><th>Nome</th><th>Classificação · situação</th><th>Versão do app</th><th>Última atividade</th><th class="n">Ofertas 30 d</th><th class="n">Aceitas 30 d</th><th class="n">Viagens 30 d</th><th>Gravar prints</th><th>Indicado por</th><th class="n">Indicados</th></tr></thead><tbody id="linhas"></tbody></table></div>
    <p class="muted">A versão é a da última oferta lida pelo motorista. Quem ainda não leu nenhuma aparece sem versão.</p>
    <p class="muted">Gravar prints: o app do motorista envia ao Supabase os prints das ofertas novas. Só para Beta teste, a partir da versão 1.13, quando ele abrir o DMA. A conta Master sempre grava.</p>
    <p class="erro" id="erro-prints"></p>`;

  const chips = () => {
    const options = [[null, `Todos (${list.length})`]];
    for (const [k, label] of Object.entries(SITUATIONS)) {
      const n = list.filter((u) => u.situacao === k).length;
      if (n) options.push([k, `${label} (${n})`]);
    }
    for (const [k, label] of Object.entries(TYPES)) {
      const n = list.filter((u) => u.classificacao === k).length;
      if (n && k !== "COMUM") options.push([k, `${label} (${n})`]);
    }
    for (const v of versions) options.push([`v:${v}`, `Versão ${v} (${list.filter((u) => u.versao === v).length})`]);
    $("#filtros").innerHTML = options.map(([k, label]) => `<button class="chip ${k === filter ? "on" : ""}" data-k="${esc(k ?? "")}">${esc(label)}</button>`).join("");
    $("#filtros").querySelectorAll("button").forEach((b) => (b.onclick = () => { filter = b.dataset.k || null; render(); }));
  };
  const render = () => {
    chips();
    const q = query.trim().toLowerCase();
    const shown = list.filter((u) =>
      (!q || [u.nome, u.email, u.telefone, u.chave, u.indicador, u.celular].some((v) => (v || "").toLowerCase().includes(q))) &&
      (!filter || u.situacao === filter || u.classificacao === filter || `v:${u.versao}` === filter));
    $("#linhas").innerHTML = shown.map((u) => `
      <tr class="click" data-id="${u.id}">
        <td><b>${esc(u.nome)}</b><br><span class="muted">${esc(u.email || "sem e-mail")}</span></td>
        <td>${u.classificacao === "COMUM" ? "" : esc(TYPES[u.classificacao] || u.classificacao) + " · "}<span class="tag ${esc(u.situacao)}">${esc(SITUATIONS[u.situacao] || u.situacao)}</span></td>
        <td>${esc(u.versao || "—")}</td><td>${ago(u.ultima_atividade)}</td><td class="n">${num(u.ofertas_30)}</td><td class="n">${num(u.aceitas_30)}</td><td class="n">${num(u.viagens_30)}</td><td class="prints">${printsCell(u)}</td><td>${esc(u.indicador || "—")}</td><td class="n">${num(u.indicados)}</td>
      </tr>`).join("") || `<tr><td colspan="10" class="muted">Ninguém com esse filtro.</td></tr>`;
    $("#linhas").querySelectorAll("tr[data-id]").forEach((tr) => (tr.onclick = () => userDialog(shown.find((u) => String(u.id) === tr.dataset.id), shown)));
    $("#linhas").querySelectorAll("td.prints").forEach((td) => (td.onclick = (e) => e.stopPropagation()));
    $("#linhas").querySelectorAll("[data-prints]").forEach((input) => (input.onchange = async () => {
      const u = list.find((x) => String(x.id) === input.dataset.prints);
      const on = input.checked;
      input.disabled = true;
      $("#erro-prints").textContent = "";
      try {
        await rpc("adm_prints", { p_usuario: u.id, p_ativo: on });
        u.enviar_prints = on;
      } catch (e) {
        input.checked = !on;
        $("#erro-prints").textContent = `Não deu para mudar os prints de ${u.nome}: ${e.message}`;
      }
      input.disabled = false;
    }));
  };
  $("#busca").oninput = (e) => { query = e.target.value; render(); };
  render();
}

/** Chave de prints do motorista: só o Master muda e só Beta teste pode; a conta Master sempre grava. */
function printsCell(u) {
  const count = u.prints_30 ? `<br><span class="muted">${num(u.prints_30)} em 30 d</span>` : "";
  if (u.classificacao === "MASTER") return `<span class="muted">sempre</span>${count}`;
  if (u.classificacao !== "BETA") return `<span class="muted">só Beta</span>${count}`;
  return `<label class="switch" style="display:inline-block"><input type="checkbox" data-prints="${u.id}" aria-label="Gravar prints de ${esc(u.nome)}" ${u.enviar_prints ? "checked" : ""} ${role === "MASTER" ? "" : "disabled"}><span></span></label>${count}`;
}

function userDialog(u, drivers) {
  const dlg = $("#dialogo");
  const canEdit = role === "MASTER" && u.classificacao !== "MASTER";
  dlg.innerHTML = `
    <h2 style="margin-top:0">${esc(u.nome)}</h2>
    <dl>
      <dt>Classificação</dt><dd>${esc(TYPES[u.classificacao] || u.classificacao)}</dd>
      <dt>Situação</dt><dd>${esc(SITUATIONS[u.situacao] || u.situacao)}</dd>
      <dt>E-mail</dt><dd>${esc(u.email || "—")}</dd>
      <dt>Telefone</dt><dd>${esc(u.telefone || "—")}</dd>
      <dt>Código de indicação</dt><dd>${esc(u.chave || "—")}</dd>
      <dt>Cadastro</dt><dd>${dateTime(u.criado_em)}</dd>
      <dt>Teste até</dt><dd>${date(u.teste_ate)}</dd>
      <dt>Assinatura até</dt><dd>${date(u.assinatura_ate)}</dd>
      <dt>Liberado até</dt><dd>${date(u.liberado_ate)}</dd>
      <dt>Indicado por</dt><dd>${esc(u.indicador || "ninguém")}</dd>
      <dt>Indicados diretos</dt><dd>${num(u.indicados)}</dd>
      <dt>Última atividade</dt><dd>${dateTime(u.ultima_atividade)}</dd>
      <dt>Versão do app</dt><dd>${u.versao ? `${esc(u.versao)} <span class="muted">vista ${ago(u.versao_em)}</span>` : "—"}</dd>
      <dt>Celular</dt><dd>${esc(u.celular || "—")}</dd>
      <dt>Carro</dt><dd>${esc(u.carro || "—")}</dd>
      <dt>Ofertas em 30 dias</dt><dd>${num(u.ofertas_30)}, ${num(u.aceitas_30)} aceitas (${percent(u.aceitas_30, u.ofertas_30)})</dd>
      <dt>Viagens em 30 dias</dt><dd>${num(u.viagens_30)}, ${money(u.faturado_30)}</dd>
    </dl>
    <b>Preferências</b>
    <dl>${preferenceRows(u.preferencias)}</dl>
    ${canEdit ? `
      <b>Mudar classificação</b>
      <div class="chips">${ASSIGNABLE.map((t) => `<button class="chip ${t === u.classificacao ? "on" : ""}" data-t="${t}">${TYPES[t]}</button>`).join("")}</div>
      <p class="muted">Beta e Influencer só para indicados da conta principal. Quem não é Comum não paga assinatura.</p>
      <button class="ghost" id="bloquear">${u.ativo ? "Bloquear conta" : "Desbloquear conta"}</button>`
    : role !== "MASTER" ? `<p class="muted">Administrador só vê. Alterações só pelo Master.</p>` : ""}
    <p class="erro" id="erro-dlg"></p>
    <div class="row" style="justify-content:flex-end"><button class="ghost" id="ver-ofertas">Ver ofertas</button><button class="primary" id="fechar">Fechar</button></div>`;
  $("#fechar").onclick = () => dlg.close();
  $("#ver-ofertas").onclick = () => { dlg.close(); offersPage(u, dayAgo(29), dayAgo(0), "usuarios", drivers); };
  const act = async (question, fn) => {
    if (!confirm(question)) return;
    try {
      await fn();
      dlg.close();
      openTab("usuarios");
    } catch (e) {
      $("#erro-dlg").textContent = e.message;
    }
  };
  if (canEdit) {
    dlg.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => {
      if (b.dataset.t === u.classificacao) return;
      act(`Mudar ${u.nome} de ${TYPES[u.classificacao]} para ${TYPES[b.dataset.t]}?`,
        () => rpc("adm_mudar_classificacao", { p_usuario: u.id, p_classificacao: b.dataset.t }));
    }));
    $("#bloquear").onclick = () => act(u.ativo ? `Bloquear ${u.nome}? O app dele para de ler ofertas.` : `Desbloquear ${u.nome}?`,
      () => rpc("adm_bloquear", { p_usuario: u.id, p_ativo: !u.ativo }));
  }
  dlg.showModal();
}

// ---------------------------------------------------------------- Prints (só Master)

const READ_GROUPS = { INCOMPLETA: "Incompletas", SEM_OFERTA: "Sem oferta", CORRIGIDA: "Corrigidas ou com dúvida", COMPLETA: "Completas" };
const READ_NAMES = { INCOMPLETA: "Incompleta", SEM_OFERTA: "Sem oferta", CORRIGIDA: "Corrigida ou com dúvida", COMPLETA: "Completa" };
const MISSING = { PRICE: "valor", PICKUP: "tempo ou km até o passageiro", TRIP: "tempo ou km da viagem", ACTION: "botão Aceitar ou Selecionar", CONSISTENCY: "distâncias que não batem" };
const BUTTONS = { ACCEPT: "Aceitar", SELECT: "Selecionar", UNKNOWN: "não lido" };
const READ_PAGE = 100;
/** Parte de cima da tela que o app não lê na busca automática (EngineConfig.discoveryTopIgnoreRatio). */
const TOP_IGNORED = 0.25;

/** Correção gravada pelo app, em português. */
function correction(code) {
  const km = /^km_(embarque|viagem)_([\d.]+)_para_([\d.]+)$/.exec(code);
  const where = { embarque: "até o passageiro", viagem: "da viagem" };
  if (km) return `km ${where[km[1]]}: leu ${km[2].replace(".", ",")} e gravou ${km[3].replace(".", ",")}`;
  return { botao_deduzido: "botão deduzido", distancias_nao_batem_com_estimativa: "distâncias não batem com a estimativa da Uber",
    icone_no_tempo_embarque: "tirou um ícone lido como número no tempo até o passageiro", icone_no_tempo_viagem: "tirou um ícone lido como número no tempo da viagem",
    km_embarque_pela_estimativa: "km até o passageiro calculado pela estimativa", km_viagem_pela_estimativa: "km da viagem calculado pela estimativa",
    sem_valor_por_km: "sem R$/km na tela para conferir" }[code] || code.replace(/_/g, " ");
}

/** Baixa um print do bucket privado, com o login do Master. */
async function fetchPrint(path) {
  const res = await fetch(`${CFG.url}/storage/v1/object/authenticated/ofertas-prints/${path.split("/").map(encodeURIComponent).join("/")}`,
    { headers: { apikey: CFG.anonKey, Authorization: `Bearer ${await token()}` } });
  if (!res.ok) throw new Error(res.status >= 500 ? "O servidor não respondeu direito. Tente de novo." : "Print não encontrado. Ele pode ter sido apagado.");
  return res.blob();
}

/** Linhas do OCR com posição na tela: {t, b: [esquerda, topo, direita, base]}. */
const boxed = (r) => (r.linhas || []).filter((l) => Array.isArray(l.b));

/**
 * Largura da tela em que o app leu. O print é reduzido antes do envio, e a posição das linhas é a da tela original.
 * [rows] são as leituras do mesmo celular; [ratio] é altura ÷ largura do print.
 */
function screenWidth(rows, ratio) {
  const sizes = [720, 1080, 1440];
  const fits = rows.map((r) => sizes.find((w) => boxed(r).every((l) => l.b[2] <= w * 1.03 && l.b[3] <= w * ratio * 1.03))).filter(Boolean);
  // uma leitura solta (tela deitada) não decide pelo aparelho
  return sizes.slice().reverse().find((w) => fits.filter((f) => f >= w).length > fits.length * 0.1) || 1080;
}

let printsState = { user: null, from: null, to: null, filter: "INCOMPLETA", boxes: true };

async function prints(box) {
  const st = printsState;
  const drivers = (await rpc("adm_usuarios")).filter((u) => (u.classificacao === "BETA" || u.classificacao === "MASTER") && (u.prints_30 || u.enviar_prints))
    .sort((a, b) => (a.classificacao === "MASTER") - (b.classificacao === "MASTER") || b.prints_30 - a.prints_30);
  if (!drivers.length) {
    box.innerHTML = `<div class="card center">Nenhum motorista com prints. Ligue Gravar prints na aba Usuários.</div>`;
    return;
  }
  if (!drivers.some((u) => u.id === st.user)) st.user = drivers[0].id;
  st.from = st.from || dayAgo(1);
  st.to = st.to || dayAgo(0);
  let rows = [];
  let total = 0;
  let current = -1;
  let request = 0;
  const cache = new Map(); // caminho do print → Promise<Blob>, os últimos vistos
  let url = null;

  box.innerHTML = `
    <div class="row"><label class="date">Motorista <select id="pr-motorista">${drivers.map((u) => `<option value="${u.id}" ${u.id === st.user ? "selected" : ""}>${esc(u.nome)} (${num(u.prints_30)} em 30 dias)</option>`).join("")}</select></label>
      <label class="date">De <input type="date" id="pr-de" value="${st.from}"></label><label class="date">Até <input type="date" id="pr-ate" value="${st.to}"></label></div>
    <div class="chips" id="pr-filtros"></div>
    <p class="erro" id="pr-erro"></p>
    <div class="reader">
      <div class="card reads" id="pr-lista" tabindex="0" aria-label="Leituras, da mais recente para a mais antiga"></div>
      <div id="pr-tela"></div>
      <div id="pr-dados"></div>
    </div>
    <p class="muted">Só o Master vê esta página. O print mostra a tela inteira do motorista, com endereços e às vezes nomes ou avisos de outros aplicativos: antes de mandar para alguém, confira o que aparece nele.
      Setas ↑ e ↓ do teclado passam as leituras. Aqui cada leitura aparece separada, mesmo quando é do mesmo card.</p>`;

  const list = () => {
    $("#pr-lista").innerHTML = rows.map((r, i) => `<button class="read ${i === current ? "on" : ""}" data-i="${i}"><span class="row"><b style="flex:1">${r.valor != null ? money(r.valor) : "Sem valor"}</b><span class="tag g-${esc(r.grupo)}">${READ_NAMES[r.grupo] || ""}</span></span>
        <span class="muted">${new Date(r.lida_em).toLocaleString(BR, { timeZone: ZONE, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })} · ${esc([r.plataforma ? PLATFORMS[r.plataforma] || r.plataforma : "", r.categoria].filter(Boolean).join(" · ") || "app não identificado")}</span></button>`).join("")
      + (rows.length < total ? `<button class="ghost" id="pr-mais" style="width:100%;margin-top:8px">Mostrar mais (${num(rows.length)} de ${num(total)})</button>` : "")
      || `<p class="muted">Nenhuma leitura com print neste filtro.</p>`;
    $("#pr-lista").querySelectorAll("[data-i]").forEach((b) => (b.onclick = () => select(Number(b.dataset.i))));
    if ($("#pr-mais")) $("#pr-mais").onclick = () => load(true);
  };

  const details = (r) => {
    const missing = r.faltando || [];
    const row = (name, value, bad) => `<dt>${name}</dt><dd${bad ? ' class="falta"' : ""}>${value == null || value === "" ? "não lido" : esc(value)}</dd>`;
    const legOf = (min, km) => (min == null && km == null ? null : `${min == null ? "tempo não lido" : `${num(min)} min`} · ${km == null ? "km não lido" : `${decimal(km)} km`}`);
    const notes = (r.correcoes || []).map(correction);
    $("#pr-dados").innerHTML = `
      <div class="card"><div class="row"><b style="flex:1">O que o app gravou</b><span class="tag g-${esc(r.grupo)}">${READ_NAMES[r.grupo]}</span></div>
        ${missing.length ? `<p class="falta">Faltou: ${esc(missing.map((m) => MISSING[m] || m).join(", "))}.</p>` : ""}
        ${r.grupo === "SEM_OFERTA" ? `<p class="muted">O app entendeu que não havia oferta nesta tela.</p>` : `<dl>
          ${row("Aplicativo", r.plataforma ? PLATFORMS[r.plataforma] || r.plataforma : null)}
          ${row("Categoria", r.categoria, !r.categoria)}
          ${row("Valor", r.valor != null ? money(r.valor) : null, missing.includes("PRICE"))}
          ${r.dinamico ? row("Dinâmico", money(r.dinamico)) : ""}
          ${row("Até o passageiro", legOf(r.embarque_min, r.embarque_km), missing.includes("PICKUP"))}
          ${row("Endereço de embarque", r.endereco_embarque)}
          ${row("Viagem", legOf(r.viagem_min, r.viagem_km), missing.includes("TRIP"))}
          ${row("Endereço de destino", r.endereco_destino)}
          ${r.paradas ? row("Paradas", num(r.paradas)) : ""}
          ${r.destino_min != null ? row("Minutos do destino", num(r.destino_min)) : ""}
          ${row("Botão", BUTTONS[r.botao] || r.botao, missing.includes("ACTION"))}
          ${row("R$/km e R$/h", r.por_km != null ? `${money(r.por_km)} · ${optMoney(r.por_hora)}` : "não calculado")}
          ${r.est_por_km != null ? row("R$/km escrito na tela", money(r.est_por_km)) : ""}</dl>`}
        ${notes.length ? `<b>O que o app corrigiu ou estranhou</b><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
        <p class="muted">${r.manual ? "Leitura pelo botão" : "Leitura automática"}${r.duracao_ms != null ? ` em ${decimal(r.duracao_ms / 1000)} s` : ""} · versão ${esc(r.versao || "—")} · ${esc(r.celular || "—")} · código ${esc(r.id.slice(0, 8))}</p></div>
      <div class="card"><b>Texto lido na tela</b> <span class="muted">passe o mouse para achar no print</span>
        <div class="lines">${(r.linhas || []).map((l, i) => `<div data-l="${i}">${esc(l.t)}</div>`).join("") || `<span class="muted">Nada foi lido.</span>`}</div>
        ${r.texto ? `<details><summary>Texto do card usado na conta</summary><pre>${esc(r.texto)}</pre></details>` : ""}</div>`;
  };

  const drawBoxes = (r, img) => {
    const layer = $("#pr-caixas");
    const ratio = img.naturalHeight / img.naturalWidth;
    layer.innerHTML = "";
    if (ratio < 1) return; // tela deitada: a posição não é confiável
    const width = screenWidth(rows.filter((x) => x.celular === r.celular), ratio);
    const height = width * ratio;
    const pct = (v, of) => `${(v * 100) / of}%`;
    const lines = r.linhas || [];
    let html = "";
    // Se nada acima da linha foi lido, a leitura ficou só com os 75% de baixo.
    if (!r.manual && boxed(r).length && boxed(r).every((l) => l.b[1] >= height * (TOP_IGNORED - 0.02))) {
      html += `<div class="cut" style="height:${TOP_IGNORED * 100}%"><span>Parte que o app não leu</span></div>`;
    }
    lines.forEach((l, i) => {
      if (Array.isArray(l.b)) html += `<i data-b="${i}" title="${esc(l.t)}" style="left:${pct(l.b[0], width)};top:${pct(l.b[1], height)};width:${pct(l.b[2] - l.b[0], width)};height:${pct(l.b[3] - l.b[1], height)}"></i>`;
    });
    layer.innerHTML = html;
    const link = (i, on) => {
      layer.querySelector(`[data-b="${i}"]`)?.classList.toggle("on", on);
      box.querySelector(`[data-l="${i}"]`)?.classList.toggle("on", on);
    };
    box.querySelectorAll("[data-l], [data-b]").forEach((el) => {
      const i = el.dataset.l ?? el.dataset.b;
      el.onmouseenter = () => link(i, true);
      el.onmouseleave = () => link(i, false);
    });
  };

  const getPrint = (path) => {
    if (!cache.has(path)) {
      const p = fetchPrint(path);
      p.catch(() => cache.delete(path));
      cache.set(path, p);
      if (cache.size > 12) cache.delete(cache.keys().next().value);
    }
    return cache.get(path);
  };

  const select = async (i) => {
    if (!rows[i]) return;
    current = i;
    const r = rows[i];
    $("#pr-lista").querySelectorAll("[data-i]").forEach((b) => b.classList.toggle("on", Number(b.dataset.i) === i));
    $("#pr-lista").querySelector(".on")?.scrollIntoView({ block: "nearest" });
    details(r);
    const screen = $("#pr-tela");
    screen.innerHTML = `<div class="card center muted">Abrindo o print…</div>`;
    let blob;
    try {
      blob = await getPrint(r.print);
    } catch (e) {
      if (rows[current] === r && box.contains(screen)) screen.innerHTML = `<div class="card center"><p class="erro">${esc(e.message)}</p></div>`;
      return;
    }
    if (rows[current] !== r || !box.contains(screen)) return; // já abriu outra leitura ou saiu da aba
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    screen.innerHTML = `
      <div class="row"><button class="ghost" id="pr-ant" ${i ? "" : "disabled"}>‹ Mais nova</button><button class="ghost" id="pr-prox" ${i < rows.length - 1 ? "" : "disabled"}>Mais antiga ›</button>
        <label class="row date" style="flex:1"><input type="checkbox" id="pr-marcar" style="width:auto;margin:0" ${st.boxes ? "checked" : ""}>Marcar o que foi lido</label></div>
      <div class="shot"><img id="pr-img" alt="Print da tela do motorista"><div id="pr-caixas" ${st.boxes ? "" : "hidden"}></div></div>
      <div class="row"><button class="ghost" id="pr-copiar">Copiar imagem</button><a class="ghost" id="pr-baixar" download="print-${esc(r.id.slice(0, 8))}.jpg" href="${url}">Baixar</a><span class="muted" id="pr-aviso" role="status"></span></div>`;
    const img = $("#pr-img");
    img.onload = () => drawBoxes(r, img);
    img.src = url;
    $("#pr-ant").onclick = () => select(i - 1);
    $("#pr-prox").onclick = () => select(i + 1);
    $("#pr-marcar").onchange = (e) => { st.boxes = e.target.checked; $("#pr-caixas").hidden = !st.boxes; };
    $("#pr-copiar").onclick = async () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext("2d").drawImage(img, 0, 0);
        // a área de transferência só aceita PNG
        await navigator.clipboard.write([new ClipboardItem({ "image/png": new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("imagem vazia"))), "image/png")) })]);
        if ($("#pr-aviso")) $("#pr-aviso").textContent = `Copiada. Cole com Ctrl+V. Código da leitura: ${r.id.slice(0, 8)}`;
      } catch (e) {
        if ($("#pr-aviso")) $("#pr-aviso").textContent = "O navegador não deixou copiar. Use Baixar.";
      }
    };
    if (rows[i + 1]) getPrint(rows[i + 1].print).catch(() => {}); // a próxima abre na hora
  };

  const load = async (more) => {
    const mine = ++request;
    $("#pr-erro").textContent = "";
    if (!more) {
      rows = [];
      current = -1;
      $("#pr-lista").innerHTML = `<p class="muted">Carregando…</p>`;
      $("#pr-tela").innerHTML = "";
      $("#pr-dados").innerHTML = "";
    }
    let d;
    try {
      d = await rpc("adm_leituras", { p_usuario: st.user, p_de: st.from, p_ate: st.to, p_filtro: st.filter, p_limite: READ_PAGE, p_pular: rows.length });
    } catch (e) {
      if (mine !== request || !$("#pr-lista")) return;
      $("#pr-erro").textContent = e.message;
      if (!more) $("#pr-lista").innerHTML = "";
      return;
    }
    if (mine !== request || !$("#pr-lista")) return; // já pediu outro filtro ou saiu da aba
    total = d.total;
    rows = rows.concat(d.leituras);
    const all = Object.values(d.por_grupo).reduce((t, n) => t + n, 0);
    $("#pr-filtros").innerHTML = [...Object.keys(READ_GROUPS).map((k) => [k, `${READ_GROUPS[k]} (${num(d.por_grupo[k])})`]), [null, `Todas (${num(all)})`]]
      .map(([k, name]) => `<button class="chip ${k === st.filter ? "on" : ""}" data-g="${k ?? ""}">${name}</button>`).join("");
    $("#pr-filtros").querySelectorAll("button").forEach((b) => (b.onclick = () => { st.filter = b.dataset.g || null; load(false); }));
    list();
    if (!more && rows.length) await select(0);
  };
  $("#pr-lista").onkeydown = (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    select(current + (e.key === "ArrowDown" ? 1 : -1));
  };
  $("#pr-motorista").onchange = (e) => { st.user = Number(e.target.value); load(false); };
  const period = () => {
    if (!$("#pr-de").value || !$("#pr-ate").value) return;
    [st.from, st.to] = [$("#pr-de").value, $("#pr-ate").value].sort();
    $("#pr-de").value = st.from;
    $("#pr-ate").value = st.to;
    load(false);
  };
  $("#pr-de").onchange = period;
  $("#pr-ate").onchange = period;
  await load(false);
}

// ---------------------------------------------------------------- Indicações

async function tree(box) {
  const data = await rpc("adm_arvore");
  const nodes = data.usuarios || [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kids = new Map();
  for (const n of nodes) {
    const parent = n.pai_id != null && byId.has(n.pai_id) && n.pai_id !== n.id ? n.pai_id : null;
    if (!kids.has(parent)) kids.set(parent, []);
    kids.get(parent).push(n);
  }
  const children = (id) => kids.get(id) || [];
  const roots = children(null).sort((a, b) => (b.id === data.topo) - (a.id === data.topo));
  const total = (id, seen = new Set([id])) => children(id).reduce((sum, c) => (seen.has(c.id) ? sum : (seen.add(c.id), sum + 1 + total(c.id, seen))), 0);
  const paying = (id) => {
    const out = [];
    let level = children(id);
    for (let i = 0; i < 3; i++) {
      out.push(level.filter((n) => n.situacao === "EM_DIA").length);
      level = level.flatMap((n) => children(n.id));
    }
    return out.join(" / ");
  };
  const open = new Set(roots.map((r) => r.id));
  let query = "";

  const li = (n, seen) => {
    if (seen.has(n.id)) return "";
    seen.add(n.id);
    const c = children(n.id);
    const hit = query.length >= 2 && n.nome.toLowerCase().includes(query);
    return `<li><div class="node ${hit ? "hit" : ""}">
        <button class="tog" data-id="${n.id}" ${c.length ? "" : "disabled"}>${c.length ? (open.has(n.id) ? "▾" : "▸") : "•"}</button>
        <span><b>${esc(n.nome)}</b>${n.id === data.topo ? " (conta principal)" : ""}
        <span class="muted"> · ${n.classificacao === "COMUM" ? "" : esc(TYPES[n.classificacao] || n.classificacao) + " · "}<span class="tag ${esc(n.situacao)}">${esc(SITUATIONS[n.situacao] || n.situacao)}</span> · desde ${date(n.criado_em)}</span>
        ${c.length ? `<span class="muted"> · ${c.length} diretos · ${total(n.id)} no total · pagantes ${paying(n.id)}</span>` : ""}</span>
      </div>${c.length && open.has(n.id) ? `<ul>${c.map((k) => li(k, seen)).join("")}</ul>` : ""}</li>`;
  };
  const render = () => {
    $("#arvore").innerHTML = `<ul>${roots.map((r) => li(r, new Set())).join("")}</ul>`;
    $("#arvore").querySelectorAll(".tog[data-id]").forEach((b) => (b.onclick = () => {
      const id = Number(b.dataset.id);
      open.has(id) ? open.delete(id) : open.add(id);
      render();
    }));
  };
  box.innerHTML = `
    <div class="row"><input id="busca-arvore" placeholder="Encontrar pelo nome" style="flex:1">
      <button class="ghost" id="abrir">Abrir tudo</button><button class="ghost" id="fechar-tudo">Fechar tudo</button></div>
    <p class="muted">Pagantes por nível: filhos / netos / bisnetos (assinatura em dia).</p>
    <div class="card tree" id="arvore"></div>`;
  $("#abrir").onclick = () => { nodes.forEach((n) => open.add(n.id)); render(); };
  $("#fechar-tudo").onclick = () => { open.clear(); render(); };
  $("#busca-arvore").oninput = (e) => {
    query = e.target.value.trim().toLowerCase();
    if (query.length >= 2) {
      for (const n of nodes) {
        if (!n.nome.toLowerCase().includes(query)) continue;
        let p = byId.get(n.pai_id);
        const seen = new Set();
        while (p && !seen.has(p.id)) { seen.add(p.id); open.add(p.id); p = byId.get(p.pai_id); }
      }
    }
    render();
  };
  render();
}

// ---------------------------------------------------------------- Variáveis e códigos

const DESCRIPTIONS = {
  "app_config.exibir_indicacoes": "Mostra a página do programa de indicações (menu Indicações, explicação e comissões) para todos (o Master sempre vê).",
  "app_config.exibir_codigo_indicacao": "Mostra o código pessoal de indicação e o botão Compartilhar para todos (o Master sempre vê).",
  "app_config.mapa_url": "Endereço dos quadradinhos do mapa das viagens, com {z}, {x} e {y}.",
  "app_config.gravar_caminho": "Grava o caminho das viagens (um ponto a cada 10 s).",
  "assinatura_config.valor": "Valor da assinatura mensal, em reais.",
  "assinatura_config.dias_teste": "Dias de teste grátis para quem se cadastra.",
  "assinatura_config.dias_tolerancia": "Dias que o app continua liberado depois de vencer a assinatura.",
};
const TABLE_TITLES = { app_config: "App", assinatura_config: "Assinatura" };
const NUMBER_TYPES = ["integer", "bigint", "smallint", "numeric", "real", "double precision"];
const INTEGER_TYPES = ["integer", "bigint", "smallint"];
const label = (col) => col.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

async function settings(box) {
  const cfg = await rpc("adm_config");
  const canEdit = !!cfg.pode_alterar;
  let html = `<p class="muted">${canEdit ? "Mudanças valem para todos os celulares quando abrem o app ou voltam para ele, sem atualizar o app." : "Administrador só vê. Alterações só pelo Master."}</p>`;
  for (const table of ["app_config", "assinatura_config"]) {
    const row = cfg[table] || {};
    html += `<h2>${TABLE_TITLES[table]}</h2><div class="grid2">`;
    for (const col of Object.keys(row).filter((c) => c !== "id").sort()) {
      const key = `${table}.${col}`;
      const type = cfg.tipos?.[key] || "text";
      const value = row[col];
      html += `<div class="card"><div class="row"><div style="flex:1"><b>${esc(label(col))}</b>
        ${DESCRIPTIONS[key] ? `<div class="muted">${esc(DESCRIPTIONS[key])}</div>` : ""}
        ${type === "boolean" ? "" : `<div>${esc(value ?? "(vazio)")}</div>`}</div>
        ${type === "boolean"
          ? `<label class="switch"><input type="checkbox" data-key="${esc(key)}" data-type="boolean" ${value ? "checked" : ""} ${canEdit ? "" : "disabled"}><span></span></label>`
          : canEdit ? `<button class="ghost" data-key="${esc(key)}" data-type="${esc(type)}" data-value="${esc(value ?? "")}">Alterar</button>` : ""}
      </div></div>`;
    }
    html += `</div>`;
  }
  html += `<p class="muted">Coluna nova criada no Supabase (app_config ou assinatura_config) aparece aqui sozinha.</p>`;
  if (canEdit) html += `<div id="codigos"></div>`;
  html += `<p class="erro" id="erro-config"></p>`;
  box.innerHTML = html;

  const save = async (key, value) => {
    const [table, col] = key.split(".");
    try {
      await rpc("adm_salvar_config", { p_tabela: table, p_valores: { [col]: value } });
      openTab("variaveis");
    } catch (e) {
      $("#erro-config").textContent = e.message;
    }
  };
  box.querySelectorAll('input[data-type="boolean"]').forEach((i) => (i.onchange = () => save(i.dataset.key, i.checked)));
  box.querySelectorAll("button[data-key]").forEach((b) => (b.onclick = () => {
    const type = b.dataset.type;
    const text = prompt(`${label(b.dataset.key.split(".")[1])}:`, b.dataset.value);
    if (text === null) return;
    let value = text.trim() || null;
    if (value !== null && NUMBER_TYPES.includes(type)) {
      value = Number(value.replace(",", "."));
      if (Number.isNaN(value)) return alert("Digite um número.");
      if (INTEGER_TYPES.includes(type)) value = Math.round(value);
    }
    save(b.dataset.key, value);
  }));
  if (canEdit) await codes($("#codigos"));
}

const CODE_INFO = {
  ADM: "Entra como Administrador: acessa o DMA ADM só para ver. Não paga assinatura.",
  INFLUENCER: "Entra como Influencer, indicado por você. Não paga assinatura.",
  BETA: "Entra como Beta teste, indicado por você. Não paga assinatura.",
};

async function codes(box) {
  const data = await rpc("adm_codigos");
  const card = (title, what, code, extra = "", actions = "") => `
    <div class="card"><div class="row"><div style="flex:1"><b>${esc(title)}</b><div class="muted">${esc(what)}</div></div>
      <span class="code">${esc(code || "—")}</span></div>
      ${extra ? `<div class="muted">${extra}</div>` : ""}
      <div class="row" style="margin-top:6px">${code ? `<button class="link" data-copy="${esc(code)}">Copiar</button>` : ""}${actions}</div></div>`;
  let html = `<h2>Códigos de divulgação</h2>
    <p class="muted">Quem se cadastra com o código de uma categoria já entra nela, como indicado seu. A chave liga ou desliga o código sem trocá-lo. Só você vê estes códigos.</p>
    <div class="grid2">${card("Meu código (Master)", "Cadastra usuário comum, indicado por você, com teste grátis.", data.master)}`;
  for (const type of ["ADM", "INFLUENCER", "BETA"]) {
    const c = data.categorias?.[type];
    const actions = `<button class="link" data-new="${type}" data-has="${c ? 1 : 0}">${c ? "Trocar" : "Criar código"}</button>
      ${c ? `<span style="flex:1"></span><span class="muted">${c.ativo ? "Ligado" : "Desligado"}</span>
        <label class="switch"><input type="checkbox" data-active="${type}" ${c.ativo ? "checked" : ""}><span></span></label>` : ""}`;
    const extra = c ? `Criado em ${date(c.atualizado_em)} · ${num(c.cadastros)} na categoria indicados por você` : "";
    html += card(TYPES[type], CODE_INFO[type], c?.codigo, extra, actions);
  }
  box.innerHTML = html + `</div><p class="erro" id="erro-codigos"></p>`;

  const run = async (fn) => {
    try {
      await fn();
      await codes(box);
    } catch (e) {
      $("#erro-codigos").textContent = e.message;
    }
  };
  box.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = async () => {
    await navigator.clipboard?.writeText(`Cadastre-se no DMA – Diário de Motorista com o código ${b.dataset.copy}.`);
    b.textContent = "Copiado!";
  }));
  box.querySelectorAll("[data-new]").forEach((b) => (b.onclick = () => {
    const type = b.dataset.new;
    const question = b.dataset.has === "1" ? `Trocar o código ${TYPES[type]}? O código atual deixa de valer na hora.` : `Criar o código ${TYPES[type]}?`;
    if (confirm(question)) run(() => rpc("adm_gerar_codigo", { p_classificacao: type }));
  }));
  box.querySelectorAll("[data-active]").forEach((i) => (i.onchange = () =>
    run(() => rpc("adm_ativar_codigo", { p_classificacao: i.dataset.active, p_ativo: i.checked }))));
}

// ---------------------------------------------------------------- início

$("#form-login").onsubmit = async (e) => {
  e.preventDefault();
  const button = e.submitter;
  button.disabled = true;
  $("#erro-login").textContent = "";
  try {
    saveSession(await auth("token?grant_type=password", { email: $("#email").value.trim(), password: $("#senha").value }));
    $("#senha").value = "";
    await show();
  } catch (err) {
    $("#erro-login").textContent = err.message;
  } finally {
    button.disabled = false;
  }
};
$("#sair").onclick = logout;
document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => openTab(b.dataset.tab)));
show();
