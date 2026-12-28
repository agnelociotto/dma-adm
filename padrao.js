// Padrão de aceite de um motorista, a partir das ofertas dele (adm_ofertas_pontos).
// Só contas, sem tela: app.js desenha o resultado.
"use strict";

const PADRAO = (() => {
  const real = (v) => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const inteiro = (v) => Number(v).toLocaleString("pt-BR");
  const money = (v) => `R$ ${real(v)}`;
  const km = (v) => `${inteiro(v)} km`;

  /** Transforma a lista enxuta do banco em objetos. */
  const read = (rows) => rows.map(([dia, hora, quis, aceitou, plataforma, categoria, valor, porKm, porHora, embarqueKm, viagemKm, notaKm, notaHora, lucro]) =>
    ({ dia, hora, quis: !!quis, aceitou: !!aceitou, plataforma, categoria, valor, porKm, porHora, embarqueKm, viagemKm, notaKm, notaHora, lucro }));

  // Faixas iguais para todos os motoristas, para dar para comparar um com o outro.
  const NUMERIC = [
    { key: "porKm", title: "R$ por km", cuts: [1.5, 2, 2.5, 3], fmt: money, what: "o R$/km" },
    { key: "porHora", title: "R$ por hora", cuts: [30, 40, 50, 60], fmt: money, what: "o R$/h" },
    { key: "valor", title: "Valor da oferta", cuts: [8, 12, 20, 30], fmt: money, what: "o valor" },
    { key: "embarqueKm", title: "Distância até o passageiro", cuts: [1, 2, 3, 5], fmt: km, what: "a distância até o passageiro" },
    { key: "viagemKm", title: "Distância da viagem", cuts: [3, 6, 10, 20], fmt: km, what: "a distância da viagem" },
  ];
  const HOURS = [[0, 6], [6, 10], [10, 14], [14, 18], [18, 22], [22, 24]];

  /** Como a oferta fica diante dos mínimos e metas que o motorista tinha na hora. */
  function preference(o) {
    if (!o.notaKm || !o.notaHora) return null;
    const bad = [o.notaKm, o.notaHora].filter((n) => n === "BAD").length;
    if (bad === 2) return "R$/km e R$/h abaixo do mínimo";
    if (bad === 1) return o.notaKm === "BAD" ? "Só R$/km abaixo do mínimo" : "Só R$/h abaixo do mínimo";
    return o.notaKm === "GOOD" && o.notaHora === "GOOD" ? "R$/km e R$/h na meta" : "Os dois acima do mínimo";
  }
  const PREFERENCES = ["R$/km e R$/h na meta", "Os dois acima do mínimo", "Só R$/km abaixo do mínimo", "Só R$/h abaixo do mínimo", "R$/km e R$/h abaixo do mínimo"];

  const count = (list) => ({ total: list.length, wanted: list.filter((o) => o.quis).length });
  const group = (label, list) => ({ label, ...count(list) });

  function bands(offers, f) {
    const known = offers.filter((o) => o[f.key] != null);
    return [...f.cuts, null].map((cut, i) => {
      const low = i ? f.cuts[i - 1] : null;
      const label = low == null ? `menos de ${f.fmt(cut)}` : cut == null ? `${f.fmt(low)} ou mais` : `${f.fmt(low)} a ${f.fmt(cut)}`;
      return group(label, known.filter((o) => (low == null || o[f.key] >= low) && (cut == null || o[f.key] < cut)));
    });
  }

  /** Todos os agrupamentos para os gráficos. */
  function groups(offers) {
    const names = [...new Set(offers.map((o) => o.categoria || "Não lida"))];
    return [
      { title: "Diante das preferências dele", rows: PREFERENCES.map((p) => group(p, offers.filter((o) => preference(o) === p))) },
      ...NUMERIC.map((f) => ({ title: f.title, rows: bands(offers, f) })),
      { title: "Categoria", rows: names.map((n) => group(n, offers.filter((o) => (o.categoria || "Não lida") === n))).sort((a, b) => b.total - a.total) },
      { title: "Horário", rows: HOURS.map(([a, b]) => group(`${a}h às ${b}h`, offers.filter((o) => o.hora >= a && o.hora < b))) },
    ].map((g) => ({ ...g, rows: g.rows.filter((r) => r.total) })).filter((g) => g.rows.length > 1);
  }

  const MIN_OFFERS = 30; // menos que isso não dá para falar em padrão
  const MIN_EACH = 8; // aceitas e recusadas, no mínimo
  const MIN_SIDE = 10; // ofertas de cada lado de uma comparação
  const MIN_Z = 3.3; // difícil de ser acaso, mesmo testando várias medidas

  /** Compara o aceite de [a] com o de [b] (teste de duas proporções). */
  function compare(a, b) {
    const x = count(a);
    const y = count(b);
    if (x.total < MIN_SIDE || y.total < MIN_SIDE) return null;
    const p = (x.wanted + y.wanted) / (x.total + y.total);
    const error = Math.sqrt(p * (1 - p) * (1 / x.total + 1 / y.total));
    return error ? { inside: x, outside: y, z: (x.wanted / x.total - y.wanted / y.total) / error } : null;
  }

  /** O melhor corte de cada assunto, do que mais separa aceitas de recusadas para o que menos separa. */
  function search(offers) {
    const found = [];
    for (const f of NUMERIC) {
      const known = offers.filter((o) => o[f.key] != null);
      let best = null;
      for (const cut of f.cuts) {
        const above = known.filter((o) => o[f.key] >= cut);
        const below = known.filter((o) => o[f.key] < cut);
        const c = compare(above, below);
        if (!c || (best && Math.abs(c.z) <= Math.abs(best.z))) continue;
        best = c.z > 0
          ? { ...c, key: f.key, text: `${f.what} é de ${f.fmt(cut)} ou mais`, list: above }
          : { key: f.key, text: `${f.what} é menor que ${f.fmt(cut)}`, list: below, inside: c.outside, outside: c.inside, z: -c.z };
      }
      if (best) found.push(best);
    }
    const option = (key, text, test, known = offers) => {
      const list = known.filter(test);
      const c = compare(list, known.filter((o) => !test(o)));
      return c && c.z > 0 ? { ...c, key, text, list } : null;
    };
    const top = (options) => options.filter(Boolean).sort((a, b) => b.z - a.z)[0];
    found.push(top([...new Set(offers.map((o) => o.categoria).filter(Boolean))].map((n) => option("categoria", `a categoria é ${n}`, (o) => o.categoria === n))));
    found.push(top(HOURS.map(([a, b]) => option("hora", `a oferta toca das ${a}h às ${b}h`, (o) => o.hora >= a && o.hora < b))));
    return found.filter((c) => c && c.z >= MIN_Z).sort((a, b) => b.z - a.z);
  }

  /**
   * O padrão do motorista: { enough, total, wanted, findings, combo }.
   * findings = o que mais separa aceitas de recusadas; combo = as duas melhores condições juntas.
   */
  function pattern(offers) {
    const all = count(offers);
    const enough = all.total >= MIN_OFFERS && all.wanted >= MIN_EACH && all.total - all.wanted >= MIN_EACH;
    if (!enough) return { enough, ...all, findings: [], combo: null };
    const findings = search(offers);
    let combo = null;
    if (findings.length) {
      const second = search(findings[0].list).find((c) => c.key !== findings[0].key);
      if (second) combo = { texts: [findings[0].text, second.text], ...count(second.list) };
    }
    return { enough, ...all, findings: findings.slice(0, 4), combo };
  }

  /** Ofertas por dia, com os dias vazios do meio. */
  function perDay(offers) {
    if (!offers.length) return [];
    const map = new Map();
    for (const o of offers) (map.get(o.dia) || map.set(o.dia, []).get(o.dia)).push(o);
    const out = [];
    const last = offers[offers.length - 1].dia;
    for (let d = new Date(`${offers[0].dia}T12:00:00Z`); ; d.setUTCDate(d.getUTCDate() + 1)) {
      const day = d.toISOString().slice(0, 10);
      if (day > last) return out;
      out.push({ dia: day, ...count(map.get(day) || []) });
    }
  }

  return { read, groups, pattern, perDay, count };
})();
if (typeof module !== "undefined") module.exports = PADRAO;
