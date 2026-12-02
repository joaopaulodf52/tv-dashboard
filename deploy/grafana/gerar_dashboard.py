"""Gera grafana/dashboards/b3.json (dashboard "Monitor B3") — rode depois de editar:  python3 gerar_dashboard.py
Paineis: Business Text (marcusolsson-dynamictext-panel) e Business Charts (volkovlabs-echarts-panel)."""
import json
import os

DS = {"type": "grafana-postgresql-datasource", "uid": "mercado"}
AQUI = os.path.dirname(os.path.abspath(__file__))

# ---------------------------------------------------------------- estilo comum (Business Text)
CSS = r"""
:root{}
.b3{font-family:Inter,"Segoe UI",Roboto,system-ui,sans-serif;color:#e6edf3;height:100%}
.up{color:#22c55e}.down{color:#f43f5e}.flat{color:#94a3b8}
.pill{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;font-weight:700;font-size:12px;font-variant-numeric:tabular-nums}
.pill.up{background:rgba(34,197,94,.14)}.pill.down{background:rgba(244,63,94,.14)}.pill.flat{background:rgba(148,163,184,.14)}
.mut{color:#8b98a9}
.num{font-variant-numeric:tabular-nums}
/* cabecalho */
.topo{display:flex;align-items:center;gap:22px;height:100%;padding:4px 10px}
.marca{display:flex;align-items:center;gap:12px;margin-right:auto}
.logo-b3{width:42px;height:42px;border-radius:12px;display:grid;place-items:center;font-weight:900;font-size:17px;
  background:linear-gradient(135deg,#0ea5e9,#22c55e);color:#04121f;box-shadow:0 6px 20px rgba(14,165,233,.35)}
.marca h1{margin:0;font-size:21px;font-weight:800;letter-spacing:-.02em}
.marca small{display:block;color:#8b98a9;font-size:12px;margin-top:2px}
.idx{display:flex;flex-direction:column;padding:8px 16px;border-radius:14px;background:rgba(148,163,184,.07);border:1px solid rgba(148,163,184,.14);min-width:170px}
.idx span{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#8b98a9}
.idx b{font-size:20px;font-weight:800}
.status{display:flex;flex-direction:column;align-items:flex-end;gap:4px}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:middle}
.aberto .dot{background:#22c55e;box-shadow:0 0 0 4px rgba(34,197,94,.18);animation:pulso 2s infinite}
.fechado .dot{background:#f59e0b}
@keyframes pulso{50%{box-shadow:0 0 0 7px rgba(34,197,94,0)}}
/* resumo */
.kpis{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;height:100%;padding:2px}
.kpi{border-radius:14px;padding:12px 16px;background:rgba(148,163,184,.06);border:1px solid rgba(148,163,184,.12);display:flex;flex-direction:column;justify-content:center}
.kpi span{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#8b98a9}
.kpi b{font-size:24px;font-weight:800;margin-top:4px}
.kpi small{color:#8b98a9;margin-top:2px}
.barra-amplitude{display:flex;height:8px;border-radius:99px;overflow:hidden;margin-top:8px;background:#334155}
.barra-amplitude i{display:block;height:100%}
/* cartoes */
.grade{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;padding:2px}
.card{position:relative;border-radius:14px;padding:12px 14px;background:linear-gradient(180deg,rgba(148,163,184,.08),rgba(148,163,184,.03));
  border:1px solid rgba(148,163,184,.13);overflow:hidden}
.card:before{content:"";position:absolute;inset:0 auto 0 0;width:3px}
.card.up:before{background:#22c55e}.card.down:before{background:#f43f5e}.card.flat:before{background:#64748b}
.card .l1{display:flex;align-items:center;gap:10px}
.card img,.mono{width:30px;height:30px;border-radius:9px;background:#fff;object-fit:contain;padding:3px;flex:none}
.mono{display:grid;place-items:center;font-weight:800;font-size:11px;color:#04121f;background:linear-gradient(135deg,#38bdf8,#a78bfa);padding:0}
.card .tk{font-weight:800;font-size:15px;color:#e6edf3}
.card .nm{font-size:11px;color:#8b98a9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.card .id{min-width:0;flex:1}
.card .l2{display:flex;align-items:baseline;justify-content:space-between;margin-top:10px}
.card .px{font-size:19px;font-weight:800;color:#e6edf3}
.card .l3{display:flex;justify-content:space-between;font-size:11px;color:#8b98a9;margin-top:6px}
.faixa{position:relative;height:5px;border-radius:99px;margin-top:9px;background:linear-gradient(90deg,#f43f5e,#f59e0b,#22c55e);opacity:.85}
.faixa i{position:absolute;top:-3px;width:3px;height:11px;border-radius:2px;background:#fff;box-shadow:0 0 0 2px rgba(0,0,0,.35)}
""" + "".join(f".faixa i.p{n}{{left:calc({n * 5}% - 1px)}}" for n in range(21)) + r"""
.rodape{display:flex;gap:18px;flex-wrap:wrap;align-items:center;font-size:12px;color:#8b98a9;padding:6px 10px}
.rodape b{color:#c9d1d9}
"""

# helpers Handlebars (Business Text: context.handlebars)
HELPERS = r"""
const H = context.handlebars;
const n = v => (v === null || v === undefined || v === '' || isNaN(+v)) ? null : +v;
H.registerHelper('brl', v => n(v) === null ? '—' : (+v).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'}));
H.registerHelper('pct', v => n(v) === null ? '—' : ((+v > 0 ? '+' : '') + (+v).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + '%'));
H.registerHelper('cls', v => n(v) === null || +v === 0 ? 'flat' : (+v > 0 ? 'up' : 'down'));
H.registerHelper('seta', v => n(v) === null || +v === 0 ? '•' : (+v > 0 ? '▲' : '▼'));
H.registerHelper('bi', v => n(v) === null ? '—' : 'R$ ' + (v / 1e9).toLocaleString('pt-BR', {maximumFractionDigits: v >= 1e11 ? 0 : 1}) + ' bi');
H.registerHelper('mi', v => n(v) === null ? '—' : (v >= 1e9 ? 'R$ ' + (v / 1e9).toLocaleString('pt-BR', {maximumFractionDigits: 2}) + ' bi'
                                                       : 'R$ ' + (v / 1e6).toLocaleString('pt-BR', {maximumFractionDigits: 1}) + ' mi'));
H.registerHelper('pos52', (p, mn, mx) => (n(p) === null || n(mn) === null || n(mx) === null || +mx <= +mn) ? 10
                          : Math.max(0, Math.min(20, Math.round(20 * (p - mn) / (mx - mn)))));
H.registerHelper('ini', t => String(t || '').slice(0, 4));
H.registerHelper('hora', t => t ? new Date(t).toLocaleString('pt-BR', {timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'}) : '—');
H.registerHelper('data', t => t ? new Date(t + 'T12:00:00').toLocaleDateString('pt-BR') : '—');
H.registerHelper('pregao', () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: 'America/Sao_Paulo', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false})
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  const m = (+p.hour % 24) * 60 + +p.minute;
  return !['Sat', 'Sun'].includes(p.weekday) && m >= 600 && m < 1075;
});
H.registerHelper('pct_de', (a, b) => (b ? (100 * a / b).toFixed(1) : 0));
"""


def texto(pid, titulo, grid, sql, content, transparente=True, render="allRows"):
    return {"id": pid, "type": "marcusolsson-dynamictext-panel", "title": titulo, "gridPos": grid,
            "datasource": DS, "transparent": transparente,
            "targets": [{"refId": "A", "datasource": DS, "editorMode": "code", "format": "table", "rawQuery": True, "rawSql": sql}],
            "options": {"renderMode": render, "content": content, "defaultContent": "<div class='b3 mut'>Sem dados ainda: o coletor está carregando.</div>",
                        "helpers": HELPERS, "styles": CSS, "afterRender": "", "editors": ["helpers", "styles"],
                        "editor": {"format": "auto", "language": "html"}, "externalStyles": [], "contentPartials": [], "wrap": False, "status": ""}}


def grafico(pid, titulo, grid, sql, codigo, transparente=False):
    return {"id": pid, "type": "volkovlabs-echarts-panel", "title": titulo, "gridPos": grid, "datasource": DS,
            "transparent": transparente,
            "targets": [{"refId": "A", "datasource": DS, "editorMode": "code", "format": "table", "rawQuery": True, "rawSql": sql}],
            "options": {"renderer": "canvas", "editorMode": "code", "getOption": COMUM_JS + codigo, "map": "none",
                        "editor": {"format": "auto"}, "themeEditor": {"name": "default", "config": "{}"},
                        "baidu": {"key": "", "callback": "bmapReady"}, "gaode": {"key": "", "plugin": "AMap.Scale,AMap.ToolBar"},
                        "google": {"key": "", "callback": "gmapReady"}}}


# JS comum dos graficos: le as colunas da 1a serie e define a paleta
COMUM_JS = r"""
const S = context.panel.data.series[0];
const col = nome => { const f = S && S.fields.find(x => x.name === nome); return f ? Array.from(f.values) : []; };
const VERDE = '#22c55e', VERMELHO = '#f43f5e', CINZA = '#64748b', TXT = '#c9d1d9', GRADE = 'rgba(148,163,184,.12)';
const PALETA = ['#38bdf8','#22c55e','#f59e0b','#a78bfa','#f43f5e','#14b8a6','#eab308','#ec4899','#60a5fa','#84cc16'];
const pct = v => (v > 0 ? '+' : '') + Number(v).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + '%';
const brl = v => Number(v).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});
const base = {backgroundColor: 'transparent', textStyle: {color: TXT, fontFamily: 'Inter, Segoe UI, Roboto, sans-serif'}, animationDuration: 600};
"""

# ---------------------------------------------------------------- consultas
Q_TOPO = """SELECT a.ticker, a.nome, a.preco, a.var_dia, (SELECT max(ultima) FROM coleta WHERE fonte='brapi') AS atualizado,
       (SELECT max(data)::text FROM diario) AS ult_hist
FROM v_ativo a WHERE a.grupo = 'indice' ORDER BY a.posicao"""
Q_RESUMO = """SELECT count(*) FILTER (WHERE var_dia > 0) AS altas, count(*) FILTER (WHERE var_dia < 0) AS baixas,
       count(*) FILTER (WHERE var_dia = 0 OR var_dia IS NULL) AS estaveis, count(*) AS total,
       (array_agg(ticker ORDER BY var_dia DESC NULLS LAST))[1] AS maior_alta_tk, max(var_dia) AS maior_alta,
       (array_agg(ticker ORDER BY var_dia ASC NULLS LAST))[1] AS maior_baixa_tk, min(var_dia) AS maior_baixa,
       sum(market_cap) FILTER (WHERE grupo = 'acao') AS cap_total,
       sum(liq30) AS liq_total
FROM v_ativo WHERE grupo IN ('acao', 'fii')"""
Q_ACOES = """SELECT ticker, nome, setor, logo, preco, var_dia, market_cap, max52, min52, ret12m
FROM v_ativo WHERE grupo = 'acao' ORDER BY posicao"""
Q_FIIS = """SELECT ticker, nome, preco, var_dia, liq30, max52, min52, ret30, ret12m
FROM v_ativo WHERE grupo = 'fii' ORDER BY posicao"""
Q_TREEMAP = """SELECT ticker, nome, COALESCE(setor, 'Outros') AS setor, market_cap, var_dia FROM v_ativo WHERE grupo = 'acao' AND market_cap > 0"""
Q_VAR = """SELECT ticker, var_dia FROM v_ativo WHERE grupo = '$grupo' ORDER BY var_dia"""
Q_BASE100 = """SELECT b.data::timestamp AS data, b.ticker, b.base100 FROM v_base100 b
WHERE b.grupo = 'acao' AND b.posicao <= 8 ORDER BY b.data"""
Q_CANDLE = """SELECT data::timestamp AS data, abertura, fechamento, minima, maxima, volume_fin FROM v_diario
WHERE ticker = '$ativo' AND data >= (SELECT max(data) FROM diario) - 180 ORDER BY data"""
Q_FII_BOLHA = """SELECT ticker, nome, ret12m, ret30, liq30 FROM v_ativo WHERE grupo = 'fii' AND ret12m IS NOT NULL"""
Q_FII_RET = """SELECT ticker, ret12m FROM v_ativo WHERE grupo = 'fii' AND ret12m IS NOT NULL ORDER BY ret12m"""
Q_RODAPE = """SELECT (SELECT max(ultima) FROM coleta WHERE fonte='brapi') AS brapi, (SELECT max(data)::text FROM diario) AS b3,
       (SELECT string_agg(ticker || ' ' || to_char(data, 'DD/MM/YY') || ' (x' || trim(to_char(CASE WHEN fator >= 1 THEN fator ELSE 1/fator END, 'FM999')) ||
                          CASE WHEN fator >= 1 THEN ' desdobr.)' ELSE ' grup.)' END, ', ') FROM evento) AS eventos"""

# ---------------------------------------------------------------- conteudos (Business Text)
TOPO = r"""
<div class="b3 topo">
  <div class="marca"><div class="logo-b3">B3</div><div><h1>Monitor de Mercado</h1><small>Maiores empresas e maiores FIIs listados na B3</small></div></div>
  {{#each data}}
  <div class="idx"><span>{{nome}}</span><b class="num">{{brl preco}}</b><span class="pill {{cls var_dia}}">{{seta var_dia}} {{pct var_dia}}</span></div>
  {{/each}}
  <div class="status {{#if (pregao)}}aberto{{else}}fechado{{/if}}">
    <span class="pill flat"><i class="dot"></i>{{#if (pregao)}}Pregão aberto{{else}}Pregão fechado{{/if}}</span>
    <small class="mut">Cotações de {{hora data.0.atualizado}} · histórico B3 até {{data data.0.ult_hist}}</small>
  </div>
</div>"""

RESUMO = r"""
{{#each data}}
<div class="b3 kpis">
  <div class="kpi"><span>Amplitude do dia</span><b class="num"><span class="up">{{altas}}</span> <span class="mut">/</span> <span class="down">{{baixas}}</span></b>
    <div class="barra-amplitude"><i style="width:{{pct_de altas total}}%;background:#22c55e"></i><i style="width:{{pct_de estaveis total}}%;background:#64748b"></i><i style="width:{{pct_de baixas total}}%;background:#f43f5e"></i></div>
    <small>altas / baixas entre {{total}} ativos acompanhados</small></div>
  <div class="kpi"><span>Maior alta</span><b class="up num">{{pct maior_alta}}</b><small>{{maior_alta_tk}}</small></div>
  <div class="kpi"><span>Maior baixa</span><b class="down num">{{pct maior_baixa}}</b><small>{{maior_baixa_tk}}</small></div>
  <div class="kpi"><span>Valor de mercado · top 20</span><b class="num">{{bi cap_total}}</b><small>soma das 20 maiores empresas</small></div>
  <div class="kpi"><span>Liquidez média diária</span><b class="num">{{mi liq_total}}</b><small>soma dos 40 ativos, últimos 30 dias</small></div>
</div>
{{/each}}"""

CARDS_ACOES = r"""
<div class="b3 grade">
{{#each data}}
  <div class="card {{cls var_dia}}">
    <div class="l1">{{#if logo}}<img src="{{logo}}" alt="">{{else}}<div class="mono">{{ini ticker}}</div>{{/if}}
      <div class="id"><div class="tk">{{ticker}}</div><div class="nm" title="{{nome}}">{{nome}}</div></div></div>
    <div class="l2"><span class="px num">{{brl preco}}</span><span class="pill {{cls var_dia}}">{{seta var_dia}} {{pct var_dia}}</span></div>
    <div class="faixa" title="Mínima e máxima de 52 semanas"><i class="p{{pos52 preco min52 max52}}"></i></div>
    <div class="l3"><span>{{bi market_cap}}</span><span>12m <b class="{{cls ret12m}}">{{pct ret12m}}</b></span></div>
  </div>
{{/each}}
</div>"""

CARDS_FIIS = r"""
<div class="b3 grade">
{{#each data}}
  <div class="card {{cls var_dia}}">
    <div class="l1"><div class="mono">{{ini ticker}}</div>
      <div class="id"><div class="tk">{{ticker}}</div><div class="nm" title="{{nome}}">{{nome}}</div></div></div>
    <div class="l2"><span class="px num">{{brl preco}}</span><span class="pill {{cls var_dia}}">{{seta var_dia}} {{pct var_dia}}</span></div>
    <div class="faixa" title="Mínima e máxima de 52 semanas"><i class="p{{pos52 preco min52 max52}}"></i></div>
    <div class="l3"><span>Liq. {{mi liq30}}/dia</span><span>12m <b class="{{cls ret12m}}">{{pct ret12m}}</b></span></div>
  </div>
{{/each}}
</div>"""

RODAPE = r"""
{{#each data}}
<div class="b3 rodape">
  <span>Fontes: <b>brapi.dev</b> (cotação do dia, atualizada a cada 5 min no pregão; {{hora brapi}}) e <b>B3 · COTAHIST</b> (histórico oficial diário, até {{data b3}}).</span>
  <span>Maiores empresas por valor de mercado; maiores FIIs por liquidez mediana diária (30 dias). Ibovespa e IFIX pelos ETFs BOVA11 e XFIX11.</span>
  <span>Preços históricos ajustados por desdobramento/grupamento, não por proventos{{#if eventos}} ({{eventos}}){{/if}}. Não é recomendação de investimento.</span>
</div>
{{/each}}"""

# ---------------------------------------------------------------- graficos (Business Charts)
JS_TREEMAP = r"""
const tk = col('ticker'), nm = col('nome'), st = col('setor'), cap = col('market_cap'), vr = col('var_dia');
const PT = {'Finance': 'Financeiro', 'Energy Minerals': 'Petróleo e mineração', 'Non-Energy Minerals': 'Mineração e siderurgia',
  'Consumer Non-Durables': 'Consumo não cíclico', 'Consumer Durables': 'Consumo durável', 'Consumer Services': 'Serviços ao consumidor',
  'Producer Manufacturing': 'Bens industriais', 'Utilities': 'Utilidade pública', 'Communications': 'Comunicações',
  'Health Services': 'Saúde', 'Health Technology': 'Saúde', 'Process Industries': 'Indústria de base', 'Electronic Technology': 'Tecnologia e aeroespacial',
  'Retail Trade': 'Varejo', 'Transportation': 'Transporte', 'Technology Services': 'Tecnologia', 'Commercial Services': 'Serviços comerciais',
  'Industrial Services': 'Serviços industriais', 'Distribution Services': 'Distribuição', 'Miscellaneous': 'Outros', 'Outros': 'Outros'};
const setores = {};
tk.forEach((t, i) => { const s = PT[st[i]] || st[i]; (setores[s] = setores[s] || []).push({name: t, value: [cap[i], vr[i]], nome: nm[i]}); });
const data = Object.entries(setores).map(([s, ch]) => ({name: s, children: ch}));
return {...base,
  tooltip: {formatter: p => p.data && p.data.nome ? `<b>${p.name}</b> · ${p.data.nome}<br/>Valor de mercado: R$ ${(p.value[0] / 1e9).toFixed(0)} bi<br/>Dia: ${pct(p.value[1])}` : `<b>${p.name}</b>`},
  visualMap: {show: false, dimension: 1, min: -4, max: 4, inRange: {color: ['#be123c', '#f43f5e', '#334155', '#16a34a', '#22c55e']}},
  series: [{type: 'treemap', roam: false, nodeClick: false, breadcrumb: {show: false}, width: '100%', height: '100%', top: 0, left: 0,
    visualDimension: 1, data,
    levels: [{itemStyle: {borderWidth: 0, gapWidth: 4}, upperLabel: {show: false}},
             {itemStyle: {borderColor: '#111827', borderWidth: 2, gapWidth: 2, borderRadius: 8},
              upperLabel: {show: true, height: 22, color: '#cbd5e1', fontSize: 12, fontWeight: 700, formatter: p => p.name}},
             {itemStyle: {borderColor: 'rgba(17,24,39,.7)', borderWidth: 1, gapWidth: 1, borderRadius: 6}}],
    label: {show: true, formatter: p => `{t|${p.name}}\n{v|${pct(p.value[1])}}`, rich: {t: {fontSize: 13, fontWeight: 800, color: '#fff'}, v: {fontSize: 11, color: 'rgba(255,255,255,.85)'}}},
    }]};
"""

JS_VAR = r"""
const tk = col('ticker'), vr = col('var_dia').map(Number);
return {...base,
  grid: {left: 64, right: 46, top: 6, bottom: 6},
  tooltip: {trigger: 'axis', axisPointer: {type: 'shadow'}, valueFormatter: pct},
  xAxis: {type: 'value', axisLabel: {color: '#8b98a9', formatter: v => v + '%'}, splitLine: {lineStyle: {color: GRADE}}},
  yAxis: {type: 'category', data: tk, axisLabel: {color: TXT, fontWeight: 600}, axisTick: {show: false}, axisLine: {show: false}},
  series: [{type: 'bar', data: vr.map(v => ({value: v, itemStyle: {color: v >= 0 ? VERDE : VERMELHO, borderRadius: v >= 0 ? [0, 6, 6, 0] : [6, 0, 0, 6]}})),
    barWidth: '62%', label: {show: true, position: 'right', color: '#8b98a9', fontSize: 10, formatter: p => pct(p.value)}}]};
"""

JS_BASE100 = r"""
const dt = col('data'), tk = col('ticker'), v = col('base100').map(Number);
const por = {};
dt.forEach((d, i) => { (por[tk[i]] = por[tk[i]] || []).push([d, v[i]]); });
const nomes = Object.keys(por);
return {...base, color: PALETA,
  legend: {top: 0, textStyle: {color: TXT}, icon: 'roundRect', itemWidth: 12, itemHeight: 4},
  grid: {left: 44, right: 18, top: 34, bottom: 46},
  tooltip: {trigger: 'axis', order: 'valueDesc', valueFormatter: x => Number(x).toFixed(1)},
  xAxis: {type: 'time', axisLabel: {color: '#8b98a9'}, axisLine: {lineStyle: {color: GRADE}}},
  yAxis: {type: 'value', scale: true, axisLabel: {color: '#8b98a9'}, splitLine: {lineStyle: {color: GRADE}}},
  dataZoom: [{type: 'inside'}, {type: 'slider', height: 16, bottom: 8, borderColor: 'transparent', backgroundColor: 'rgba(148,163,184,.08)',
              fillerColor: 'rgba(56,189,248,.18)', handleStyle: {color: '#38bdf8'}, textStyle: {color: '#8b98a9'}}],
  series: nomes.map(n => ({name: n, type: 'line', showSymbol: false, smooth: 0.2, lineStyle: {width: 2}, data: por[n], emphasis: {focus: 'series'},
    endLabel: {show: true, formatter: p => p.seriesName, color: 'inherit', fontSize: 10}})),
  markLine: undefined};
"""

JS_CANDLE = r"""
const dt = col('data'), ab = col('abertura').map(Number), fe = col('fechamento').map(Number), mi = col('minima').map(Number), ma = col('maxima').map(Number), vol = col('volume_fin').map(Number);
const mm = (n) => fe.map((_, i) => i < n - 1 ? null : +(fe.slice(i - n + 1, i + 1).reduce((a, b) => a + b, 0) / n).toFixed(2));
const cats = dt.map(d => new Date(d).toLocaleDateString('pt-BR', {day: '2-digit', month: '2-digit'}));
return {...base,
  grid: [{left: 50, right: 14, top: 14, height: '62%'}, {left: 50, right: 14, top: '80%', height: '14%'}],
  tooltip: {trigger: 'axis', axisPointer: {type: 'cross'}},
  axisPointer: {link: [{xAxisIndex: 'all'}]},
  xAxis: [{type: 'category', data: cats, axisLabel: {color: '#8b98a9'}, axisLine: {lineStyle: {color: GRADE}}, boundaryGap: true},
          {type: 'category', data: cats, gridIndex: 1, axisLabel: {show: false}, axisTick: {show: false}, axisLine: {show: false}}],
  yAxis: [{scale: true, axisLabel: {color: '#8b98a9'}, splitLine: {lineStyle: {color: GRADE}}},
          {gridIndex: 1, axisLabel: {show: false}, splitLine: {show: false}}],
  dataZoom: [{type: 'inside', xAxisIndex: [0, 1], start: 45, end: 100}],
  series: [
    {name: '$ativo', type: 'candlestick', data: dt.map((_, i) => [ab[i], fe[i], mi[i], ma[i]]),
     itemStyle: {color: VERDE, color0: VERMELHO, borderColor: VERDE, borderColor0: VERMELHO}},
    {name: 'MM20', type: 'line', data: mm(20), showSymbol: false, lineStyle: {width: 1.5, color: '#f59e0b'}},
    {name: 'Volume (R$)', type: 'bar', xAxisIndex: 1, yAxisIndex: 1, data: vol.map((v, i) => ({value: v, itemStyle: {color: fe[i] >= ab[i] ? 'rgba(34,197,94,.45)' : 'rgba(244,63,94,.45)'}}))}]};
"""

JS_BOLHA = r"""
const tk = col('ticker'), nm = col('nome'), r12 = col('ret12m').map(Number), r30 = col('ret30').map(Number), liq = col('liq30').map(Number);
const maxL = Math.max(...liq.filter(x => x > 0), 1);
return {...base,
  grid: {left: 54, right: 30, top: 34, bottom: 44},
  tooltip: {formatter: p => `<b>${p.data[3]}</b> · ${p.data[4]}<br/>12 meses: ${pct(p.data[0])}<br/>30 dias: ${pct(p.data[1])}<br/>Liquidez: R$ ${(p.data[2] / 1e6).toFixed(1)} mi/dia`},
  xAxis: {name: 'Retorno 12 meses', nameLocation: 'middle', nameGap: 26, nameTextStyle: {color: '#8b98a9'}, axisLabel: {color: '#8b98a9', formatter: v => v + '%'}, splitLine: {lineStyle: {color: GRADE}}},
  yAxis: {name: 'Retorno 30 dias', nameLocation: 'end', nameGap: 12, nameTextStyle: {color: '#8b98a9', align: 'left'}, axisLabel: {color: '#8b98a9', formatter: v => v + '%'}, splitLine: {lineStyle: {color: GRADE}}},
  series: [{type: 'scatter', data: tk.map((t, i) => [r12[i], r30[i], liq[i], t, nm[i]]),
    symbolSize: d => 10 + 34 * Math.sqrt((d[2] || 0) / maxL),
    itemStyle: {color: p => p.data[0] >= 0 ? 'rgba(34,197,94,.75)' : 'rgba(244,63,94,.75)', borderColor: 'rgba(255,255,255,.35)'},
    label: {show: true, formatter: p => p.data[3], position: 'top', color: TXT, fontSize: 10},
    markLine: {silent: true, symbol: 'none', lineStyle: {color: 'rgba(148,163,184,.4)', type: 'dashed'}, data: [{xAxis: 0}, {yAxis: 0}]}}]};
"""

JS_FII_RET = r"""
const tk = col('ticker'), r = col('ret12m').map(Number);
return {...base,
  grid: {left: 62, right: 50, top: 6, bottom: 6},
  tooltip: {trigger: 'axis', axisPointer: {type: 'shadow'}, valueFormatter: pct},
  xAxis: {type: 'value', axisLabel: {color: '#8b98a9', formatter: v => v + '%'}, splitLine: {lineStyle: {color: GRADE}}},
  yAxis: {type: 'category', data: tk, axisLabel: {color: TXT, fontWeight: 600}, axisTick: {show: false}, axisLine: {show: false}},
  series: [{type: 'bar', data: r.map(v => ({value: v, itemStyle: {color: v >= 0 ? {type: 'linear', x: 0, y: 0, x2: 1, y2: 0, colorStops: [{offset: 0, color: 'rgba(34,197,94,.35)'}, {offset: 1, color: VERDE}]}
                                                                           : {type: 'linear', x: 1, y: 0, x2: 0, y2: 0, colorStops: [{offset: 0, color: 'rgba(244,63,94,.35)'}, {offset: 1, color: VERMELHO}]},
                                                     borderRadius: v >= 0 ? [0, 6, 6, 0] : [6, 0, 0, 6]}})),
    barWidth: '62%', label: {show: true, position: 'right', color: '#8b98a9', fontSize: 10, formatter: p => pct(p.value)}}]};
"""


def linha(pid, titulo, y):
    return {"id": pid, "type": "row", "title": titulo, "collapsed": False, "gridPos": {"h": 1, "w": 24, "x": 0, "y": y}, "panels": []}


paineis = [
    texto(1, "", {"h": 4, "w": 24, "x": 0, "y": 0}, Q_TOPO, TOPO),
    texto(2, "", {"h": 4, "w": 24, "x": 0, "y": 4}, Q_RESUMO, RESUMO),
    linha(3, "Maiores empresas da B3 · por valor de mercado", 8),
    texto(4, "", {"h": 17, "w": 24, "x": 0, "y": 9}, Q_ACOES, CARDS_ACOES),
    grafico(5, "Valor de mercado por setor · cor = variação do dia", {"h": 13, "w": 14, "x": 0, "y": 26}, Q_TREEMAP, JS_TREEMAP),
    grafico(6, "Variação do dia", {"h": 13, "w": 10, "x": 14, "y": 26}, Q_VAR.replace("$grupo", "acao"), JS_VAR),
    grafico(7, "Desempenho em 12 meses · base 100 (8 maiores)", {"h": 12, "w": 15, "x": 0, "y": 39}, Q_BASE100, JS_BASE100),
    grafico(8, "$ativo · últimos 6 meses (candles, MM20 e volume)", {"h": 12, "w": 9, "x": 15, "y": 39}, Q_CANDLE, JS_CANDLE),
    linha(9, "Maiores FIIs · por liquidez mediana diária (30 dias)", 51),
    texto(10, "", {"h": 17, "w": 24, "x": 0, "y": 52}, Q_FIIS, CARDS_FIIS),
    grafico(11, "FIIs · retorno 12 meses x 30 dias (tamanho = liquidez)", {"h": 13, "w": 14, "x": 0, "y": 69}, Q_FII_BOLHA, JS_BOLHA),
    grafico(12, "FIIs · retorno em 12 meses", {"h": 13, "w": 10, "x": 14, "y": 69}, Q_FII_RET, JS_FII_RET),
    texto(13, "", {"h": 3, "w": 24, "x": 0, "y": 82}, Q_RODAPE, RODAPE),
]

dash = {
    "uid": "monitor-b3", "title": "Monitor B3 · Ações e FIIs", "tags": ["b3", "mercado"], "timezone": "browser",
    "editable": False, "graphTooltip": 1, "refresh": "1m", "schemaVersion": 39, "version": 1,
    "time": {"from": "now-1y", "to": "now"}, "timepicker": {"hidden": True},
    "fiscalYearStartMonth": 0, "liveNow": False, "links": [],
    "templating": {"list": [{
        "name": "ativo", "label": "Ativo (candles)", "type": "query", "datasource": DS,
        "query": "SELECT ticker FROM universo WHERE grupo IN ('acao','fii') ORDER BY grupo, posicao",
        "definition": "SELECT ticker FROM universo WHERE grupo IN ('acao','fii') ORDER BY grupo, posicao",
        "refresh": 1, "current": {"text": "PETR4", "value": "PETR4"}, "includeAll": False, "multi": False, "sort": 0}]},
    "panels": paineis,
}
with open(os.path.join(AQUI, "dashboards", "b3.json"), "w", encoding="utf-8") as f:
    json.dump(dash, f, ensure_ascii=False, indent=1)
print("ok:", len(paineis), "paineis")
