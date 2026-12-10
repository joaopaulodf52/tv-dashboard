// Funcoes puras do painel, usadas pelo index.html e testadas pelo test.js.
// paraEmbed: links do YouTube viram o player de embed (o "watch?v=" bloqueia iframe).
// Autoplay so funciona mudo nos navegadores; o video fica em loop ate a area trocar de link.
(function (raiz) {
  const ID = /^[\w-]{11}$/;

  function paraEmbed(url) {
    let u;
    try { u = new URL(url); } catch { return url; }
    const host = u.hostname.replace(/^(www|m|music)\./, "");
    if (!["youtube.com", "youtu.be", "youtube-nocookie.com"].includes(host)) return url;
    const partes = u.pathname.split("/").filter(Boolean);
    let lista = u.searchParams.get("list");
    if (lista && /^(RD|UL|LL|WL)/.test(lista)) lista = null;  // Mix/radio, curtidas, ver depois: o embed nao toca essas listas
    let id = null;
    if (host === "youtu.be") id = partes[0];
    else if (u.pathname === "/watch") id = u.searchParams.get("v");
    else if (["shorts", "live", "embed", "v"].includes(partes[0])) id = partes[1];
    const p = new URLSearchParams({autoplay: "1", mute: "1", controls: "0", rel: "0", playsinline: "1", modestbranding: "1", loop: "1"});
    const t = u.searchParams.get("t") || u.searchParams.get("start");
    if (t) p.set("start", String(parseInt(t, 10) || 0));
    if (partes[0] === "embed" && partes[1] === "videoseries" && lista || u.pathname === "/playlist" && lista) {
      p.set("list", lista);
      return "https://www.youtube.com/embed/videoseries?" + p;
    }
    if (partes[0] === "embed" && partes[1] === "live_stream" && u.searchParams.get("channel")) {
      p.set("channel", u.searchParams.get("channel")); p.delete("loop");
      return "https://www.youtube.com/embed/live_stream?" + p;
    }
    if (partes[0] === "channel" && partes[2] === "live") {  // ao vivo de um canal: /channel/UC.../live
      p.set("channel", partes[1]); p.delete("loop");
      return "https://www.youtube.com/embed/live_stream?" + p;
    }
    if (!id || !ID.test(id)) return url;  // @canal, /results etc.: deixa como esta
    if (lista) p.set("list", lista); else p.set("playlist", id);  // loop de um video so exige playlist=<id>
    return `https://www.youtube.com/embed/${id}?` + p;
  }

  // Proxy de dashboards: um link do sistema configurado (ex.: https://grafana2.../d/abc?kiosk) passa a abrir
  // pela porta do proxy no mesmo servidor do painel, mantendo caminho, busca e #. Outros links nao mudam.
  // proxies: [{destino, porta, host, publico}] (de /api/info): publico > nome na porta compartilhada > porta propria
  // proxy de usuario ({publico, chave}, da conta): entra por /__gti/entrar, que poe a chave em cookie e volta ao caminho
  function viaProxy(url, proxies, loc) {
    if (!proxies || !proxies.length) return url;
    let u;
    try { u = new URL(url); } catch { return url; }
    const p = proxies.find(x => x.destino === u.origin || (x.enderecos || []).includes(u.origin));
    if (!p) return url;
    if (p.chave && p.publico) return `${p.publico}/__gti/entrar?k=${encodeURIComponent(p.chave)}&volta=${encodeURIComponent(u.pathname + u.search + u.hash)}`;
    // painel aberto pelo IP (sem DNS/NPM): com porta propria configurada, vai por ela mesmo havendo HOST
    const porIp = /^(\d+\.){3}\d+$|^\[|^localhost$/.test(loc.hostname) && p.porta;
    const base = p.publico || (p.host && !porIp ? `${loc.protocol}//${p.host}` : `${loc.protocol}//${loc.hostname}:${p.porta}`);
    return base + u.pathname + u.search + u.hash;
  }

  // Tempo de exibicao: "90", "90s", "5m", "5 min", "2h", "1h30m", "1:30" (m:ss), "1:02:03" -> segundos (null se invalido)
  function lerTempo(txt) {
    const t = String(txt ?? "").trim().toLowerCase().replace(",", ".");
    if (!t) return null;
    if (/^\d+(:\d{1,2}){1,2}$/.test(t)) return t.split(":").reduce((acc, n) => acc * 60 + Number(n), 0);
    const m = t.match(/^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in)?)?\s*(?:(\d+(?:\.\d+)?)\s*s?)?$/);
    if (!m || !(m[1] || m[2] || m[3])) return null;
    return Math.round((Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0));
  }

  // segundos -> "45s", "1m 30s", "2h 5m"
  function mostrarTempo(s) {
    const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), seg = s % 60;
    return [h && h + "h", m && m + "m", seg && seg + "s"].filter(Boolean).join(" ") || "0s";
  }

  // link http(s), midia deste navegador ou fixa (midia/<nome>) ou midia da conta no servidor (api/midia/<nome>)
  const urlOk = u => /^https?:\/\/\S+$/i.test(u) || /^(api\/)?midia\/[\w.-]+$/.test(u);

  // "imagem" | "video" | "pagina" pela extensao (arquivo enviado ou link direto para o arquivo)
  function tipoMidia(url) {
    const p = String(url).split(/[?#]/)[0].toLowerCase();
    if (/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/.test(p)) return "imagem";
    if (/\.(mp4|m4v|webm|ogv|mov)$/.test(p)) return "video";
    return "pagina";
  }

  // Enquadramento: a pagina e desenhada numa "tela virtual" (vw x vh, ex.: 1920x1080) e reduzida para a area (aw x ah).
  // conter: mantem a proporcao e centraliza (pode sobrar faixa). esticar: preenche a area toda (pode distorcer um pouco).
  function encaixe(aw, ah, vw, vh, ajuste) {
    let sx = aw / vw, sy = ah / vh;
    if (ajuste !== "esticar") sx = sy = Math.min(sx, sy);
    return {sx, sy, ox: (aw - vw * sx) / 2, oy: (ah - vh * sy) / 2};
  }

  // Configuracao: aceita so o formato esperado; o que vier a mais e descartado, o que faltar volta ao padrao.
  // Vale para o que esta guardado no navegador e para o que vem do servidor (painel da conta).
  const RESOLUCOES = ["auto", "1280x720", "1920x1080", "2560x1440", "3840x2160", "1080x1920", "2160x3840"];   // os dois ultimos: TV em pe
  const padrao = () => ({layout: 4, mode: "settings", tela: {resolucao: "auto", ajuste: "conter"}, quadrants: [0, 1, 2, 3].map(() => ({links: []}))});
  function normalizar(c) {
    if (!c || typeof c !== "object" || Array.isArray(c)) throw new Error("a configuracao precisa ser um objeto");
    const layout = [1, 2, 3, 4].includes(Number(c.layout)) ? Number(c.layout) : 4;
    const mode = c.mode === "display" ? "display" : "settings";
    const t = c.tela && typeof c.tela === "object" ? c.tela : {};
    const tela = {resolucao: RESOLUCOES.includes(String(t.resolucao)) ? String(t.resolucao) : "auto",
                  ajuste: t.ajuste === "esticar" ? "esticar" : "conter"};
    // vertical: TV ou monitor em pe, areas uma sobre a outra (1, 2 ou 3)
    if (t.vertical === true && layout <= 3) tela.vertical = true;
    // divisorias arrastadas na exibicao: fracao da largura (divX) e da altura (divY; divY2 = 2a divisoria das 3 empilhadas)
    for (const k of ["divX", "divY", "divY2"]) { const v = Number(t[k]); if (v >= 0.1 && v <= 0.9) tela[k] = Math.round(v * 1000) / 1000; }
    if (!(tela.vertical && layout === 3)) delete tela.divY2;
    else if (tela.divY2 !== undefined && tela.divY2 - (tela.divY ?? 1 / 3) < 0.095) delete tela.divY2;   // 0.095: arredondamento de 0.1
    const qs = Array.isArray(c.quadrants) ? c.quadrants : [];
    const quadrants = [0, 1, 2, 3].map(i => ({
      links: (Array.isArray(qs[i] && qs[i].links) ? qs[i].links : []).slice(0, 100).map(l => ({
        title: String((l && l.title) || "").slice(0, 120),
        // um segundo "?" no link (erro comum ao colar parametros) vira "&": senao o parametro vira parte do anterior
        url: String((l && l.url) || "").trim().slice(0, 2000).replace(/^([^?#]*\?[^#]*?)\?/, "$1&").replace(/^([^?#]*\?[^#]*?)\?/, "$1&"),
        duration: Math.min(86400, Math.max(5, Math.round(Number(l && l.duration) || 15))),
        zoom: Math.min(400, Math.max(25, Math.round(Number(l && l.zoom) || 100))),
      })),
    }));
    return {layout, mode, tela, quadrants};
  }

  // Nome seguro e unico para a midia guardada no navegador: "Logo da Empresa.PNG" -> "1795467000123-logo-da-empresa.png" (null = tipo nao aceito)
  function nomeMidia(original, agora = Date.now()) {
    const s = String(original || ""), m = /\.[^.]+$/.exec(s), ext = m ? m[0].toLowerCase() : "";
    if (!ext || tipoMidia("x" + ext) === "pagina") return null;
    const base = s.slice(0, s.length - ext.length).normalize("NFD").replace(/[̀-ͯ]/g, "")
      .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "arquivo";
    return `${agora}-${base}${ext}`;
  }

  // Sites conhecidos que recusam abrir dentro de outra pagina (X-Frame-Options/CSP): so aparecem com a Interacao
  // ligada. Lista conservadora: o que tem versao de embed (Google Maps embed, calendario publicado) fica de fora.
  const BLOQUEIAM = ["web.whatsapp.com", "outlook.office.com", "outlook.office365.com", "outlook.live.com", "mail.google.com",
                     "google.com", "www.google.com", "teams.microsoft.com", "teams.live.com"];
  function precisaInteracao(url) {
    let u; try { u = new URL(url); } catch { return false; }
    if (!/^https?:$/.test(u.protocol) || !BLOQUEIAM.includes(u.hostname.toLowerCase())) return false;
    return !/^\/maps\/embed|\/calendar\.html$/i.test(u.pathname);
  }

  const api = {viaProxy, normalizar, padrao, nomeMidia, paraEmbed, lerTempo, mostrarTempo, urlOk, tipoMidia, encaixe, precisaInteracao};
  if (typeof module !== "undefined") module.exports = api;
  else Object.assign(raiz, api);
})(this);
