// Proxy de dashboards (Grafana e outros sistemas) para as TVs do GTI-UIT.
//
// Para que serve: sistemas que nao abrem dentro de outra pagina (X-Frame-Options / CSP frame-ancestors)
// ou cujo login nao se mantem no iframe (cookie SameSite) passam a abrir no painel como se fossem do
// mesmo site. Repassa a raiz inteira do sistema (e nao um subcaminho /grafana/): Grafana, Zabbix etc. usam
// caminhos absolutos (/public/..., /api/...) e nada precisa ser reescrito no HTML.
//
// Cada sistema e alcancado por uma PORTA propria e/ou por um NOME (Host) na porta compartilhada PROXY_PORTA.
//
// Configuracao (variaveis de ambiente, N = 1..9):
//   PROXY_N_DESTINO        https://grafana.interno.exemplo   (obrigatorio; so este destino e alcancavel)
//   PROXY_N_PORTA          3001                  porta propria (opcional se houver PROXY_N_HOST)
//   PROXY_N_HOST           grafana-tv.exemplo    nome atendido na porta compartilhada (proxy reverso -> PROXY_PORTA)
//   PROXY_N_PUBLICO        https://grafana-tv.exemplo   endereco visto pelo navegador (padrao: o do HOST)
//   PROXY_N_ENDERECOS      https://grafana.exemplo      enderecos que as pessoas cadastram no painel para este
//                                               sistema (alem do DESTINO): o painel troca pelo proxy
//   PROXY_N_TIPO           grafana | generico    (padrao: grafana se o destino tiver "grafana" no nome)
//   PROXY_N_TOKEN_ARQUIVO  /run/secrets/grafana-tv   token (service account Viewer) injetado como Bearer:
//   PROXY_N_TOKEN          glsa_...              TV sem login. Arquivo e preferivel (nao aparece no "docker inspect")
//   PROXY_N_DASHBOARDS     uid1,uid2             so estes dashboards abrem por este proxy (vazio = todos)
//   PROXY_N_KIOSK          1                     Grafana: modo TV nos dashboards (padrao 1): acrescenta kiosk e
//                                               esconde seletor de tempo/atualizacao, variaveis e links
//   PROXY_N_OCULTAR        _dash.hideTimePicker,...  o que esconder no modo TV ("nada" = so kiosk)
//   PROXY_N_AUTOFIT        0                     1 = todos os paineis cabem na tela (autofitpanels)
//   PROXY_N_SEM_LOGO       1                     esconde o "Powered by Grafana" do kiosk (CSS injetado na pagina)
//   PROXY_PORTA            3100                  porta compartilhada dos sites com HOST
//   PROXY_PERMITIR         10.0.0.0/8,...        quem pode usar (padrao: redes privadas). IP real do cliente,
//   PROXY_CONFIAR          10.0.0.0/8,...        lido do X-Forwarded-For enviado pelos proxies reversos confiaveis
//   PROXY_CA               /certs/ca.pem         CA extra para o https do destino (interna, ICP-Brasil)
//   PROXY_INSEGURO         1                     NAO confere o certificado do destino (so para teste)
//   PROXY_CACHE_MB         32                    cache em memoria dos arquivos estaticos (/public/...)
const http = require("http");
const https = require("https");
const fs = require("fs");
const net = require("net");
const tls = require("tls");

const REDES_PRIVADAS = "127.0.0.0/8,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,::1/128,fc00::/7,fe80::/10";

function lerConfig(env = process.env) {
  const sites = [];
  for (let n = 1; n <= 9; n++) {
    const destino = (env[`PROXY_${n}_DESTINO`] || "").trim();
    if (!destino) continue;
    let u;
    try { u = new URL(destino); } catch { throw new Error(`PROXY_${n}_DESTINO invalido: ${destino}`); }
    if (!/^https?:$/.test(u.protocol)) throw new Error(`PROXY_${n}_DESTINO precisa ser http(s)`);
    const host = (env[`PROXY_${n}_HOST`] || "").trim().toLowerCase();
    if (host && !/^[a-z0-9.-]+$/.test(host)) throw new Error(`PROXY_${n}_HOST invalido: ${host}`);
    const portaTxt = env[`PROXY_${n}_PORTA`] || (host ? "" : String(3000 + n));
    const porta = portaTxt ? parseInt(portaTxt, 10) : null;
    if (portaTxt && !(porta > 0 && porta < 65536)) throw new Error(`PROXY_${n}_PORTA invalida`);
    let publico = (env[`PROXY_${n}_PUBLICO`] || "").trim().replace(/\/+$/, "");
    if (publico && !/^https?:\/\/[^/]+$/.test(publico)) throw new Error(`PROXY_${n}_PUBLICO deve ser so origem (https://host[:porta])`);
    const tipo = (env[`PROXY_${n}_TIPO`] || (/grafana/i.test(u.hostname) ? "grafana" : "generico")).trim();
    if (!["grafana", "generico"].includes(tipo)) throw new Error(`PROXY_${n}_TIPO deve ser grafana ou generico`);
    const arqToken = (env[`PROXY_${n}_TOKEN_ARQUIVO`] || "").trim();
    const enderecos = [u.origin];
    for (const e of (env[`PROXY_${n}_ENDERECOS`] || "").split(",").map(x => x.trim()).filter(Boolean)) {
      try { enderecos.push(new URL(e).origin); } catch { throw new Error(`PROXY_${n}_ENDERECOS invalido: ${e}`); }
    }
    sites.push({n, destino: u.origin, alvo: u, porta, host, publico, tipo, arqToken, enderecos,
                tokenFixo: (env[`PROXY_${n}_TOKEN`] || "").trim(),
                dashboards: (env[`PROXY_${n}_DASHBOARDS`] || "").split(",").map(s => s.trim()).filter(Boolean),
                kiosk: tipo === "grafana" && env[`PROXY_${n}_KIOSK`] !== "0",
                ocultar: env[`PROXY_${n}_OCULTAR`] === "nada" ? [] : (env[`PROXY_${n}_OCULTAR`] || "_dash.hideTimePicker,_dash.hideVariables,_dash.hideLinks")
                  .split(",").map(x => x.trim()).filter(x => /^[\w.]+$/.test(x)),
                autofit: env[`PROXY_${n}_AUTOFIT`] === "1",
                semLogo: tipo === "grafana" && env[`PROXY_${n}_SEM_LOGO`] !== "0"});
  }
  const lista = txt => txt.split(",").map(s => s.trim()).filter(Boolean).map(cidr);
  return {sites, redes: lista(env.PROXY_PERMITIR || REDES_PRIVADAS), confiar: lista(env.PROXY_CONFIAR || REDES_PRIVADAS),
          ca: env.PROXY_CA ? fs.readFileSync(env.PROXY_CA) : undefined, inseguro: env.PROXY_INSEGURO === "1",
          portaComum: parseInt(env.PROXY_PORTA || "3100", 10), cacheMb: Math.max(0, parseInt(env.PROXY_CACHE_MB || "32", 10) || 0)};
}

// token: do arquivo (relido quando muda: troca do token sem reiniciar) ou da variavel
function token(site) {
  if (!site.arqToken) return site.tokenFixo;
  try {
    const st = fs.statSync(site.arqToken);
    if (st.mtimeMs !== site._mt) { site._tk = fs.readFileSync(site.arqToken, "utf8").trim(); site._mt = st.mtimeMs; }
  } catch { site._tk = ""; site._mt = 0; }
  return site._tk || "";
}

// ---------- rede: quem pode usar (o proxy alcanca sistemas internos) ----------
function cidr(txt) {
  const [ip, bits] = txt.split("/");
  const v6 = net.isIPv6(ip);
  if (!net.isIP(ip)) throw new Error("rede invalida: " + txt);
  return {bytes: ipBytes(ip), bits: bits === undefined ? (v6 ? 128 : 32) : parseInt(bits, 10), v6};
}
function ipBytes(ip) {
  if (net.isIPv4(ip)) return ip.split(".").map(Number);
  const [a, b = ""] = ip.split("::");
  const pa = a ? a.split(":") : [], pb = b ? b.split(":") : [];
  const meio = Array(8 - pa.length - pb.length).fill("0");
  return [...pa, ...meio, ...pb].flatMap(h => { const v = parseInt(h || "0", 16); return [v >> 8, v & 255]; });
}
const semPrefixo = ip => String(ip || "").trim().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");
function permitido(ip, redes) {
  ip = semPrefixo(ip);
  if (!net.isIP(ip)) return false;
  const b = ipBytes(ip), v6 = net.isIPv6(ip);
  return redes.some(r => {
    if (r.v6 !== v6) return false;
    for (let i = 0, resto = r.bits; resto > 0; i++, resto -= 8) {
      const m = resto >= 8 ? 255 : (0xff << (8 - resto)) & 255;
      if ((b[i] & m) !== (r.bytes[i] & m)) return false;
    }
    return true;
  });
}
// IP real do cliente: anda o X-Forwarded-For da direita para a esquerda pulando os proxies confiaveis.
// (O cliente pode escrever o que quiser no inicio do cabecalho; so vale o que um proxy confiavel acrescentou.)
function ipCliente(req, confiar) {
  let ip = semPrefixo(req.socket.remoteAddress);
  const cadeia = String(req.headers["x-forwarded-for"] || "").split(",").map(semPrefixo).filter(Boolean);
  while (permitido(ip, confiar) && cadeia.length) ip = cadeia.pop();
  return ip;
}

// ---------- Grafana para TV: so o que um dashboard em kiosk usa (medido no Grafana 12) ----------
// Com token, quem alcanca o proxy age como a service account: fora desta lista, nada passa.
const UID = "([\\w-]+)";
const LEITURA = [
  new RegExp(`^/(d|d-solo)/${UID}(/[^/]*)?$`),                         // pagina do dashboard (e painel avulso)
  new RegExp(`^/apis/dashboard\\.grafana\\.app/[^/]+/namespaces/[^/]+/dashboards/${UID}(/dto)?$`),
  new RegExp(`^/api/dashboards/uid/${UID}$`),
  /^\/public\//, /^\/avatar\//, /^\/favicon\.ico$/,
  /^\/api\/(health|login\/ping|annotations|frontend\/settings|user|user\/preferences|search)$/,
  /^\/api\/folders\/[\w-]+$/, /^\/api\/plugins\/[\w-]+\/settings$/, /^\/api\/prometheus\/grafana\/api\/v1\/rules$/,
  /^\/api\/datasources\/uid\/[\w-]+$/, /^\/api\/live\/ws$/,
  // fontes de dados de plugin (Zabbix, Infinity...) buscam pelos "resources" do plugin: o mesmo que um Viewer faz no Grafana
  /^\/api\/datasources\/uid\/[\w-]+\/resources(\/[\w./-]*)?$/, /^\/api\/datasources\/proxy\/uid\/[\w-]+(\/.*)?$/,
  // dashboard publico (Compartilhar -> externamente): publico por natureza, so leitura pelo token dele
  /^\/public-dashboards\/[\w-]+$/, /^\/api\/public\/dashboards\/[\w-]+(\/annotations)?$/,
];
// POST que so leem: consulta dos paineis, metricas do navegador e avaliacao de feature flags (Grafana 12, OpenFeature)
const ESCRITA_OK = [/^\/api\/ds\/query$/, /^\/api\/frontend-metrics$/, /^\/api\/public\/dashboards\/[\w-]+\/panels\/[\w-]+\/query$/,
                    /^\/api\/datasources\/uid\/[\w-]+\/resources(\/[\w./-]*)?$/,   // consulta via plugin (ex.: Zabbix: POST .../resources/zabbix-api)
                    /^\/apis\/features\.grafana\.app\/[^/]+\/namespaces\/[^/]+\/ofrep\/v1\/evaluate\/flags(\/[\w.-]+)?$/];
function liberadoGrafana(metodo, caminho, dashboards) {
  const lista = ["GET", "HEAD"].includes(metodo) ? LEITURA : metodo === "POST" ? ESCRITA_OK : [];
  const m = lista.map(r => caminho.match(r)).find(Boolean);
  if (!m) return false;
  // lista de dashboards: so os uids dela (nas rotas que tem uid)
  const uid = m.slice(1).find(x => x && !/^(d|d-solo|\/dto|\/.*)$/.test(x));
  return !(dashboards.length && /dashboards|^\/d/.test(caminho) && uid && !dashboards.includes(uid));
}

// ---------- cabecalhos ----------
const SALTO = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "te", "trailer", "upgrade", "proxy-authorization"]);

function cabecalhosIda(req, site, origemProxy, tk) {
  const h = {};
  for (const [k, v] of Object.entries(req.headers)) if (!SALTO.has(k)) h[k] = v;
  h.host = site.alvo.host;
  // o destino confere Origin/Referer contra o proprio endereco (CSRF do Grafana: "origin not allowed")
  if (h.origin) h.origin = site.destino;
  if (h.referer) h.referer = h.referer.replace(origemProxy, site.destino);
  h["x-forwarded-for"] = [req.headers["x-forwarded-for"], req.socket.remoteAddress].filter(Boolean).join(", ");
  h["x-forwarded-proto"] = req.headers["x-forwarded-proto"] || (req.socket.encrypted ? "https" : "http");
  h["x-forwarded-host"] = req.headers.host || "";
  if (tk) { h.authorization = "Bearer " + tk; delete h.cookie; }  // a TV usa o token, nunca uma sessao
  return h;
}

function cabecalhosVolta(headers, site, origemProxy, seguro) {
  const h = {};
  for (const [k, v] of Object.entries(headers)) {
    if (SALTO.has(k) || k === "x-frame-options") continue;
    if (k === "content-security-policy" || k === "content-security-policy-report-only") {
      const sem = String(v).split(";").map(s => s.trim()).filter(s => s && !/^frame-ancestors\b/i.test(s)).join("; ");
      if (sem) h[k] = sem;
      continue;
    }
    if (k === "location") {   // redirecionamento para o proprio sistema (destino ou endereco publico, ex. root_url do Grafana) volta ao proxy
      const base = [site.destino, ...(site.enderecos || [])].find(e => String(v) === e || String(v).startsWith(e + "/"));
      h[k] = base ? origemProxy + String(v).slice(base.length) : v; continue;
    }
    if (k === "set-cookie") { h[k] = [].concat(v).map(c => cookie(c, seguro)); continue; }
    if (k === "strict-transport-security" && !seguro) continue;
    h[k] = v;
  }
  return h;
}

// cookie do destino passa a ser do proxy: sem Domain; em http, sem Secure (senao o navegador descarta)
// e SameSite=None vira Lax (None exige Secure). Em https fica como veio.
function cookie(c, seguro) {
  let partes = c.split(";").map(s => s.trim()).filter(s => !/^domain=/i.test(s));
  if (!seguro) partes = partes.filter(s => !/^secure$/i.test(s)).map(s => /^samesite=none$/i.test(s) ? "SameSite=Lax" : s);
  return partes.join("; ");
}

function origemDoPedido(req, site) {
  if (site.publico) return site.publico;
  const proto = String(req.headers["x-forwarded-proto"] || (req.socket.encrypted ? "https" : "http")).split(",")[0].trim();
  return `${proto}://${req.headers["x-forwarded-host"] || req.headers.host}`;
}

// CSS do modo TV: o rodape "Powered by Grafana" do kiosk (no Grafana livre nao ha opcao para tira-lo)
const CSS_TV = '<style id="gti-uit-tv">[data-testid="public-dashboard-footer"],a[href*="src=grafananet"]{display:none!important}</style>';

// ---------- pagina de espera: o sistema caiu, a TV tenta de novo sozinha ----------
function paginaEspera(site, motivo) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="refresh" content="30">
<title>Aguardando ${site.tipo === "grafana" ? "o Grafana" : "o sistema"}</title>
<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#0b1220;color:#cbd5e1;font:16px/1.5 Inter,"Segoe UI",system-ui,sans-serif}
.c{text-align:center;max-width:520px;padding:24px}.p{width:42px;height:42px;margin:0 auto 18px;border-radius:50%;border:3px solid #1e293b;border-top-color:#38bdf8;animation:g 1.1s linear infinite}
@keyframes g{to{transform:rotate(360deg)}}h1{font-size:20px;color:#e2e8f0;margin:0 0 8px}small{color:#64748b}</style></head>
<body><div class="c"><div class="p"></div><h1>${site.tipo === "grafana" ? "Grafana" : "Sistema"} indisponível no momento</h1>
<p>A tela volta sozinha assim que ele responder. Nova tentativa a cada 30 segundos.</p><small>${motivo}</small></div></body></html>`;
}

// ---------- cache dos arquivos estaticos (/public/...: nomes com hash, iguais para todas as TVs) ----------
function novoCache(limite) {
  const mapa = new Map(); let total = 0;
  return {
    pegar(k) { const v = mapa.get(k); if (v) { mapa.delete(k); mapa.set(k, v); } return v; },
    por(k, v) {
      if (!limite || v.corpo.length > limite / 8) return;
      if (mapa.has(k)) total -= mapa.get(k).corpo.length;
      mapa.set(k, v); total += v.corpo.length;
      for (const [kk, vv] of mapa) { if (total <= limite) break; mapa.delete(kk); total -= vv.corpo.length; }
    },
    get tamanho() { return total; }, get itens() { return mapa.size; }, maxItem: limite / 8,
  };
}
const CACHEAVEL = /^\/public\//;
const codificacao = req => (/\bbr\b/.test(req.headers["accept-encoding"] || "") ? "br" : /\bgzip\b/.test(req.headers["accept-encoding"] || "") ? "gzip" : "id");

// ---------- servidores ----------
function iniciar(cfg = lerConfig(), log = console.log) {
  const cache = novoCache(cfg.cacheMb * 1024 * 1024);
  const opTls = s => s.alvo.protocol === "https:" ? {ca: cfg.ca ? [...tls.rootCertificates, cfg.ca] : undefined, rejectUnauthorized: !cfg.inseguro, servername: s.alvo.hostname} : {};
  for (const s of cfg.sites) {
    s.mod = s.alvo.protocol === "https:" ? https : http;
    s.agente = new s.mod.Agent({keepAlive: true, maxSockets: 64, ...opTls(s)});
    s.estado = {online: null, latencia_ms: null, verificado: null, ultimo_erro: null, requisicoes: 0, erros: 0, bloqueados: 0, cache_hits: 0};
  }

  const negar = (req, res, s, motivo, status = 403) => {
    s.estado.bloqueados++;
    log(`proxy ${s.host || s.porta}: ${status} ${req.method} ${req.url.split("?")[0].slice(0, 80)} (${motivo}) de ${ipCliente(req, cfg.confiar)}`);
    if (!res.writeHead) return res.destroy();
    res.writeHead(status, {"Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store"});
    res.end(status === 403 ? `Acesso negado pelo proxy: ${motivo}.` : motivo);
  };

  function atender(s, req, res) {
    s.estado.requisicoes++;
    if (!permitido(ipCliente(req, cfg.confiar), cfg.redes)) return negar(req, res, s, "rede fora de PROXY_PERMITIR");
    const u = new URL(req.url, "http://x"), origem = origemDoPedido(req, s), seguro = origem.startsWith("https:");
    // dashboard publico e anonimo por natureza: vai sem o token (o Grafana trata como visitante, como em acesso direto)
    const publico = s.tipo === "grafana" && /^\/(public-dashboards|api\/public)\//.test(u.pathname);
    const tk = publico ? "" : token(s);
    const pagina = req.method === "GET" && /text\/html/.test(req.headers.accept || "");
    if (s.tipo === "grafana") {
      // TV: a raiz vai direto para o (primeiro) dashboard liberado
      if (u.pathname === "/" && pagina && s.dashboards.length) {
        res.writeHead(302, {Location: `/d/${s.dashboards[0]}${s.kiosk ? "?kiosk" : ""}`}); return res.end();   // o resto do modo TV vem no proximo passo
      }
      if ((tk || (publico && token(s))) && !liberadoGrafana(req.method, u.pathname, s.dashboards)) return negar(req, res, s, "fora do que a TV usa (somente leitura)");
      // modo TV: acrescenta ao FIM do link o que faltar (sem reescrever o resto: variaveis e codificacao ficam como estao)
      if (pagina && /^\/d\//.test(u.pathname)) {
        const faltam = [...(s.kiosk ? ["kiosk", ...s.ocultar] : []), ...(s.autofit ? ["autofitpanels"] : [])].filter(p => !u.searchParams.has(p));
        if (faltam.length) {
          const busca = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
          res.writeHead(302, {Location: u.pathname + (busca && busca !== "?" ? busca + "&" : "?") + faltam.join("&")}); return res.end();
        }
      }
    }
    const chave = req.method === "GET" && CACHEAVEL.test(u.pathname) ? `${s.n}|${req.url}|${codificacao(req)}` : null;
    const hit = chave && cache.pegar(chave);
    if (hit) { s.estado.cache_hits++; res.writeHead(200, {...hit.h, "x-proxy-cache": "hit"}); return res.end(hit.corpo); }
    const cab = cabecalhosIda(req, s, origem, tk);
    if (s.semLogo && pagina) cab["accept-encoding"] = "identity";   // a pagina (HTML, pequena) vem sem compressao para receber o CSS
    const ida = s.mod.request({protocol: s.alvo.protocol, hostname: s.alvo.hostname, port: s.alvo.port || undefined,
      method: req.method, path: req.url, headers: cab, agent: s.agente}, r => {
      if (pagina && r.statusCode >= 502 && r.statusCode <= 504) {
        r.resume(); s.estado.erros++;
        res.writeHead(503, {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "30"});
        return res.end(paginaEspera(s, `O sistema respondeu ${r.statusCode}.`));
      }
      const h = cabecalhosVolta(r.headers, s, origem, seguro);
      // pagina do Grafana: injeta o CSS que esconde o "Powered by Grafana" (o pedido foi sem compressao)
      if (s.semLogo && pagina && /text\/html/.test(r.headers["content-type"] || "") && !r.headers["content-encoding"]) {
        const partes = [];
        r.on("data", c => partes.push(c));
        r.on("end", () => {
          const html = Buffer.concat(partes).toString("utf8").replace(/<\/head>/i, CSS_TV + "</head>");
          delete h["content-length"]; h["content-length"] = Buffer.byteLength(html);
          res.writeHead(r.statusCode, r.statusMessage, h); res.end(html);
        });
        return;
      }
      res.writeHead(r.statusCode, r.statusMessage, h);
      if (chave && r.statusCode === 200 && !/no-store|private/.test(r.headers["cache-control"] || "")) {
        // guarda so o que cabe no cache (ate 1/8 dele): resposta maior para de ser copiada na hora, em vez de ficar
        // inteira na memoria para depois ser descartada
        const partes = [], max = cache.maxItem; let n = 0;
        const juntar = c => { n += c.length; if (n > max) { partes.length = 0; r.off("data", juntar); } else partes.push(c); };
        r.on("data", juntar);
        r.on("end", () => { if (n <= max) cache.por(chave, {h, corpo: Buffer.concat(partes)}); });
      }
      r.pipe(res);
    });
    ida.setTimeout(120e3, () => ida.destroy(new Error("tempo esgotado")));
    ida.on("error", e => {
      s.estado.erros++; s.estado.ultimo_erro = `${new Date().toISOString()} ${e.code || e.message}`;
      log(`proxy ${s.host || s.porta} -> ${s.destino}: ${e.code || e.message}`);
      if (res.headersSent) return res.destroy();
      if (pagina) { res.writeHead(503, {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "30"}); return res.end(paginaEspera(s, `Sem resposta (${e.code || e.message}).`)); }
      res.writeHead(502, {"Content-Type": "application/json", "Cache-Control": "no-store"});
      res.end(JSON.stringify({erro: `sem resposta de ${s.destino}`, codigo: e.code || e.message}));
    });
    req.pipe(ida);
  }

  // WebSocket (Grafana Live): mesmas regras de rede, guarda e cabecalhos
  function upgrade(s, req, sock, cabeca) {
    if (!permitido(ipCliente(req, cfg.confiar), cfg.redes)) return negar(req, sock, s, "rede fora de PROXY_PERMITIR");
    const tk = token(s);
    if (s.tipo === "grafana" && tk && !liberadoGrafana("GET", new URL(req.url, "http://x").pathname, s.dashboards)) return negar(req, sock, s, "WebSocket fora do que a TV usa");
    const h = cabecalhosIda(req, s, origemDoPedido(req, s), tk);
    h.connection = "Upgrade"; h.upgrade = req.headers.upgrade;
    const ida = s.mod.request({protocol: s.alvo.protocol, hostname: s.alvo.hostname, port: s.alvo.port || undefined,
      method: req.method, path: req.url, headers: h, agent: false, ...opTls(s)});
    ida.on("upgrade", (r, s2, cabeca2) => {
      const linhas = [`HTTP/1.1 ${r.statusCode} ${r.statusMessage}`];
      for (const [k, v] of Object.entries(r.headers)) for (const x of [].concat(v)) linhas.push(`${k}: ${x}`);
      sock.write(linhas.join("\r\n") + "\r\n\r\n");
      if (cabeca2 && cabeca2.length) sock.write(cabeca2);
      if (cabeca && cabeca.length) s2.write(cabeca);
      s2.pipe(sock).pipe(s2);
      s2.on("error", () => sock.destroy()); sock.on("error", () => s2.destroy());
    });
    ida.on("response", r => sock.end(`HTTP/1.1 ${r.statusCode} ${r.statusMessage}\r\n\r\n`));
    ida.on("error", () => sock.destroy());
    ida.end();
  }

  const servidores = [];
  const ouvir = (porta, achar, rotulo) => {
    const srv = http.createServer((req, res) => {
      const s = achar(req);
      if (!s) { res.writeHead(421, {"Content-Type": "text/plain; charset=utf-8"}); return res.end("Nenhum sistema configurado para este endereço."); }
      atender(s, req, res);
    });
    srv.on("upgrade", (req, sock, cabeca) => { const s = achar(req); s ? upgrade(s, req, sock, cabeca) : sock.destroy(); });
    srv.keepAliveTimeout = 65e3;
    srv.listen(porta, () => log(`proxy :${porta} ${rotulo}`));
    servidores.push(srv);
  };
  for (const s of cfg.sites.filter(x => x.porta)) ouvir(s.porta, () => s, `-> ${s.destino} (${s.tipo}${token(s) ? ", token" : ""}${s.dashboards.length ? ", " + s.dashboards.length + " dashboard(s)" : ""})`);
  const porHost = cfg.sites.filter(x => x.host);
  if (porHost.length) {
    const nome = req => String(req.headers.host || "").toLowerCase().replace(/:\d+$/, "");
    ouvir(cfg.portaComum, req => porHost.find(s => s.host === nome(req)), porHost.map(s => `${s.host} -> ${s.destino}`).join(", "));
  }

  // saude dos destinos a cada 30 s: o painel mostra se cada proxy esta alcancando o sistema
  const verificar = () => cfg.sites.forEach(s => {
    const t0 = Date.now();
    const r = s.mod.request({protocol: s.alvo.protocol, hostname: s.alvo.hostname, port: s.alvo.port || undefined, method: "GET",
      path: s.tipo === "grafana" ? "/api/health" : "/", agent: s.agente, headers: {host: s.alvo.host}}, resp => {
      resp.resume();
      Object.assign(s.estado, {online: resp.statusCode < 500, latencia_ms: Date.now() - t0, verificado: new Date().toISOString()});
      if (resp.statusCode >= 500) s.estado.ultimo_erro = `${s.estado.verificado} HTTP ${resp.statusCode}`;
    });
    r.setTimeout(10e3, () => r.destroy(new Error("tempo esgotado")));
    r.on("error", e => Object.assign(s.estado, {online: false, latencia_ms: null, verificado: new Date().toISOString(), ultimo_erro: `${new Date().toISOString()} ${e.code || e.message}`}));
    r.end();
  });
  if (cfg.sites.length) { verificar(); servidores.timer = setInterval(verificar, 30e3); servidores.timer.unref(); }
  servidores.cache = cache;
  return servidores;
}

// o que o navegador pode saber (nunca o token): destino, como chegar, tipo e saude
function publicos(cfg) {
  return cfg.sites.map(s => ({destino: s.destino, enderecos: s.enderecos, porta: s.porta, host: s.host || null, publico: s.publico || null, tipo: s.tipo,
                              login: (s.arqToken || s.tokenFixo) ? "token" : "proprio", dashboards: s.dashboards}));
}
function estados(cfg, servidores) {
  return {sites: cfg.sites.map(s => ({destino: s.destino, host: s.host || null, porta: s.porta, ...(s.estado || {})})),
          cache: servidores && servidores.cache ? {itens: servidores.cache.itens, bytes: servidores.cache.tamanho} : null};
}

module.exports = {lerConfig, iniciar, publicos, estados, permitido, cidr, cookie, ipCliente, liberadoGrafana};
