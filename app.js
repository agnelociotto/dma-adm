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
  $("#who").textContent = `${session.email || ""} · ${role === "MASTER" ? "Master (pode alterar)" : "Administrador (só leitura)"}`;
  openTab(location.hash.slice(1) || "painel");
}

function message(html, withExit) {
  $("#conteudo").innerHTML = `<div class="card narrow center"><p>${html}</p>${withExit ? `<button class="ghost" onclick="logout()">Sair</button>` : ""}</div>`;
}

const TABS = { painel: dashboard, atividade: activity, usuarios: users, arvore: tree, variaveis: settings };

async function openTab(name) {
  if (!TABS[name]) name = "painel";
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
const COLUMNS = [["recebidas", "Chamadas"], ["aceitas", "Aceitas"], ["taxa", "Aceitação"], ["recusadas", "Recusadas"], ["interesse", "Só interesse"],
  ["sem_resposta", "Sem resposta"], ["finalizadas", "Viagens feitas"], ["canceladas", "Canceladas"], ["minutos", "Jornada"]];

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
    <p class="muted">Chamadas são as que o DMA leu na tela do motorista. As que tocaram com o DMA desligado não aparecem, então o número real pode ser maior.
      Aceitas e recusadas vêm do botão tocado no card do DMA. Só interesse é quem tocou em Tenho interesse e ficou sem a viagem.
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
    $("#linhas-atividade").querySelectorAll("tr[data-id]").forEach((tr) => (tr.onclick = () => activityDialog(list.find((u) => String(u.id) === tr.dataset.id), from, to)));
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
    $("#totais").innerHTML = tiles([["Motoristas com atividade", `${num(active)} de ${num(list.length)}`], ["Chamadas recebidas", num(sum("recebidas"))],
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

async function activityDialog(u, from, to) {
  const dlg = $("#dialogo");
  const other = u.canceladas - u.canceladas_passageiro - u.canceladas_motorista;
  dlg.innerHTML = `
    <h2 style="margin-top:0">${esc(u.nome)}</h2>
    <p class="muted">${from === to ? plainDate(from) : `${plainDate(from)} a ${plainDate(to)}`}</p>
    <dl>
      <dt>Chamadas recebidas</dt><dd>${num(u.recebidas)}</dd>
      <dt>Aceitas</dt><dd>${num(u.aceitas)} (${percent(u.aceitas, u.recebidas)})</dd>
      <dt>Recusadas</dt><dd>${num(u.recusadas)} (${percent(u.recusadas, u.recebidas)})</dd>
      <dt>Interesse sem a viagem</dt><dd>${num(u.interesse)}</dd>
      <dt>Sem resposta</dt><dd>${num(u.sem_resposta)}</dd>
      <dt>Viagens feitas</dt><dd>${num(u.finalizadas)}</dd>
      <dt>Canceladas pelo passageiro</dt><dd>${num(u.canceladas_passageiro)}</dd>
      <dt>Canceladas pelo motorista</dt><dd>${num(u.canceladas_motorista)}</dd>
      ${other ? `<dt>Canceladas sem informar por quem</dt><dd>${num(other)}</dd>` : ""}
      <dt>Jornadas</dt><dd>${num(u.jornadas)} (${hours(u.minutos)})</dd>
    </dl>
    <div id="detalhe"><p class="muted">Carregando…</p></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="primary" id="fechar">Fechar</button></div>`;
  $("#fechar").onclick = () => dlg.close();
  dlg.showModal();
  const detail = $("#detalhe");
  const table = (title, first, rows, name) => `<b>${title}</b><div class="scroll"><table><tr><th>${first}</th><th class="n">Chamadas</th><th class="n">Aceitas</th><th class="n">Feitas</th><th class="n">Canceladas</th></tr>
    ${rows.map((r) => `<tr><td>${esc(name(r))}</td><td class="n">${num(r.recebidas)}</td><td class="n">${num(r.aceitas)}</td><td class="n">${num(r.finalizadas)}</td><td class="n">${num(r.canceladas)}</td></tr>`).join("")}</table></div>`;
  try {
    const d = await rpc("adm_atividade_motorista", { p_usuario: u.id, p_de: from, p_ate: to });
    detail.innerHTML = d.por_dia.length
      ? table("Por aplicativo", "Aplicativo", d.por_plataforma, (r) => PLATFORMS[r.plataforma] || r.plataforma) + "<br>" + table("Por dia", "Dia", d.por_dia, (r) => plainDate(r.dia))
      : `<p class="muted">Nenhuma chamada ou viagem neste período.</p>`;
  } catch (e) {
    detail.innerHTML = `<p class="erro">${esc(e.message)}</p>`;
  }
}

// ---------------------------------------------------------------- Usuários

async function users(box) {
  const list = await rpc("adm_usuarios");
  let query = "";
  let filter = null;
  box.innerHTML = `
    <input id="busca" placeholder="Buscar nome, e-mail, telefone ou código">
    <div class="chips" id="filtros"></div>
    <div class="card"><table><thead><tr><th>Nome</th><th>Classificação · situação</th><th>Indicado por</th><th>Indicados</th><th>Última atividade</th><th>Viagens 30 d</th></tr></thead><tbody id="linhas"></tbody></table></div>`;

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
    $("#filtros").innerHTML = options.map(([k, label]) => `<button class="chip ${k === filter ? "on" : ""}" data-k="${k ?? ""}">${esc(label)}</button>`).join("");
    $("#filtros").querySelectorAll("button").forEach((b) => (b.onclick = () => { filter = b.dataset.k || null; render(); }));
  };
  const render = () => {
    chips();
    const q = query.trim().toLowerCase();
    const shown = list.filter((u) =>
      (!q || [u.nome, u.email, u.telefone, u.chave, u.indicador].some((v) => (v || "").toLowerCase().includes(q))) &&
      (!filter || u.situacao === filter || u.classificacao === filter));
    $("#linhas").innerHTML = shown.map((u) => `
      <tr class="click" data-id="${u.id}">
        <td><b>${esc(u.nome)}</b><br><span class="muted">${esc(u.email || "sem e-mail")}</span></td>
        <td>${u.classificacao === "COMUM" ? "" : esc(TYPES[u.classificacao] || u.classificacao) + " · "}<span class="tag ${esc(u.situacao)}">${esc(SITUATIONS[u.situacao] || u.situacao)}</span></td>
        <td>${esc(u.indicador || "—")}</td><td>${num(u.indicados)}</td><td>${ago(u.ultima_atividade)}</td><td>${num(u.viagens_30)}</td>
      </tr>`).join("") || `<tr><td colspan="6" class="muted">Ninguém com esse filtro.</td></tr>`;
    $("#linhas").querySelectorAll("tr[data-id]").forEach((tr) => (tr.onclick = () => userDialog(list.find((u) => String(u.id) === tr.dataset.id))));
  };
  $("#busca").oninput = (e) => { query = e.target.value; render(); };
  render();
}

function userDialog(u) {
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
      <dt>Viagens em 30 dias</dt><dd>${num(u.viagens_30)}</dd>
    </dl>
    ${canEdit ? `
      <b>Mudar classificação</b>
      <div class="chips">${ASSIGNABLE.map((t) => `<button class="chip ${t === u.classificacao ? "on" : ""}" data-t="${t}">${TYPES[t]}</button>`).join("")}</div>
      <p class="muted">Beta e Influencer só para indicados da conta principal. Quem não é Comum não paga assinatura.</p>
      <button class="ghost" id="bloquear">${u.ativo ? "Bloquear conta" : "Desbloquear conta"}</button>`
    : role !== "MASTER" ? `<p class="muted">Administrador só vê. Alterações só pelo Master.</p>` : ""}
    <p class="erro" id="erro-dlg"></p>
    <div class="row" style="justify-content:flex-end"><button class="primary" id="fechar">Fechar</button></div>`;
  $("#fechar").onclick = () => dlg.close();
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
