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
  function viaProxy(url, proxies, loc) {
    if (!proxies || !proxies.length) return url;
    let u;
    try { u = new URL(url); } catch { return url; }
    const p = proxies.find(x => x.destino === u.origin || (x.enderecos || []).includes(u.origin));
    if (!p) return url;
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

  // Link valido: http(s) ou arquivo enviado para a biblioteca ("midia/123-logo.png")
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

  // ---------- YAML (so o necessario para a configuracao: mapas, listas, textos, numeros) ----------
  const textoYaml = v => typeof v === "string" ? JSON.stringify(v) : v === null || v === undefined ? "null" : String(v);  // "..." do JSON e valido em YAML
  function paraYaml(v, ind = "") {
    if (Array.isArray(v)) {
      if (!v.length) return "[]";
      return v.map(x => {
        if (x && typeof x === "object" && !Array.isArray(x) && Object.keys(x).length) {
          const linhas = paraYaml(x, ind + "  ").split("\n");
          return `${ind}- ${linhas[0].trimStart()}` + (linhas.length > 1 ? "\n" + linhas.slice(1).join("\n") : "");
        }
        return `${ind}- ${typeof x === "object" && x !== null ? paraYaml(x, ind + "  ").trimStart() : textoYaml(x)}`;
      }).join("\n");
    }
    if (v && typeof v === "object") {
      const ks = Object.keys(v);
      if (!ks.length) return "{}";
      return ks.map(k => {
        const x = v[k], chave = /^[\w-]+$/.test(k) ? k : JSON.stringify(k);
        if (x && typeof x === "object" && (Array.isArray(x) ? x.length : Object.keys(x).length))
          return `${ind}${chave}:\n` + paraYaml(x, ind + "  ");
        return `${ind}${chave}: ${x && typeof x === "object" ? paraYaml(x) : textoYaml(x)}`;
      }).join("\n");
    }
    return textoYaml(v);
  }

  function escalarYaml(t) {
    t = t.trim();
    if (t === "" || t === "~" || t === "null") return null;
    if (t === "true") return true;
    if (t === "false") return false;
    if (t === "[]") return [];
    if (t === "{}") return {};
    if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
    if (t[0] === '"' || t[0] === "[" || t[0] === "{") {
      try { return JSON.parse(t); } catch { throw new Error("valor invalido: " + t); }
    }
    if (t[0] === "'") {
      if (!/'$/.test(t) || t.length < 2) throw new Error("aspas simples sem fechar: " + t);
      return t.slice(1, -1).replace(/''/g, "'");
    }
    return t;
  }

  // tira comentario "# ..." fora de aspas
  function semComentario(l) {
    let q = null;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) { if (c === "\\" && q === '"') i++; else if (c === q) q = null; }
      else if (c === '"' || c === "'") q = c;
      else if (c === "#" && (i === 0 || /\s/.test(l[i - 1]))) return l.slice(0, i);
    }
    return l;
  }

  // separa "chave: valor" (o ":" precisa de espaco ou fim de linha depois, entao "http://x" nao quebra)
  function chaveValor(t) {
    const q = t[0] === '"' || t[0] === "'" ? t[0] : null;
    let i = 0;
    if (q) { i = 1; while (i < t.length && t[i] !== q) i += t[i] === "\\" && q === '"' ? 2 : 1; i++; }
    const m = /:(\s|$)/.exec(t.slice(i));
    if (!m) return null;
    const k = t.slice(0, i + m.index).trim();
    return [q ? escalarYaml(k) : k, t.slice(i + m.index + 1)];
  }

  function lerYaml(txt) {
    const L = String(txt).replace(/\r/g, "").replace(/\t/g, "  ").split("\n").map(semComentario)
      .map(l => ({ind: l.length - l.trimStart().length, t: l.trim()})).filter(l => l.t && l.t !== "---" && l.t !== "...");
    let i = 0;
    function bloco(ind) {
      if (i >= L.length || L[i].ind < ind) return null;
      ind = L[i].ind;
      if (L[i].t === "-" || L[i].t.startsWith("- ")) {
        const lista = [];
        while (i < L.length && L[i].ind === ind && (L[i].t === "-" || L[i].t.startsWith("- "))) {
          const resto = L[i].t.slice(1).trim();
          if (!resto) { i++; lista.push(i < L.length && L[i].ind > ind ? bloco(ind + 1) : null); continue; }
          if (chaveValor(resto) && !/^["'[{]/.test(resto) || /^["'][^"']*["']\s*:/.test(resto)) {
            const col = ind + L[i].t.length - resto.length;  // "- chave: v": o mapa comeca na coluna da chave
            L[i] = {ind: col, t: resto};
            lista.push(bloco(col));
          } else { lista.push(escalarYaml(resto)); i++; }
        }
        return lista;
      }
      const obj = {};
      while (i < L.length && L[i].ind === ind && !L[i].t.startsWith("- ") && L[i].t !== "-") {
        const kv = chaveValor(L[i].t);
        if (!kv) throw new Error(`linha ${i + 1}: esperado "chave: valor" em "${L[i].t}"`);
        const [k, v] = kv;
        i++;
        if (v.trim()) obj[k] = escalarYaml(v);
        else if (i < L.length && (L[i].ind > ind || L[i].ind === ind && (L[i].t.startsWith("- ") || L[i].t === "-"))) obj[k] = bloco(L[i].ind);
        else obj[k] = null;
      }
      return obj;
    }
    const v = bloco(0);
    if (i < L.length) throw new Error(`indentacao inesperada perto de "${L[i].t}"`);
    return v;
  }

  // Importar: aceita JSON ou YAML (todo JSON tambem e YAML, mas o JSON.parse da mensagens de erro melhores)
  function lerConfigTexto(txt) {
    const t = String(txt).trim();
    if (t[0] === "{") return JSON.parse(t);
    return lerYaml(t);
  }

  // Configuracao: aceita so o formato esperado; o que vier a mais e descartado, o que faltar volta ao padrao.
  // Vale para o que esta guardado no navegador e para o que e importado (YAML/JSON).
  const RESOLUCOES = ["auto", "1280x720", "1920x1080", "2560x1440", "3840x2160"];
  const padrao = () => ({layout: 4, mode: "settings", tela: {resolucao: "auto", ajuste: "conter"}, quadrants: [0, 1, 2, 3].map(() => ({links: []}))});
  function normalizar(c) {
    if (!c || typeof c !== "object" || Array.isArray(c)) throw new Error("a configuracao precisa ser um objeto");
    const layout = [1, 2, 3, 4].includes(Number(c.layout)) ? Number(c.layout) : 4;
    const mode = c.mode === "display" ? "display" : "settings";
    const t = c.tela && typeof c.tela === "object" ? c.tela : {};
    const tela = {resolucao: RESOLUCOES.includes(String(t.resolucao)) ? String(t.resolucao) : "auto",
                  ajuste: t.ajuste === "esticar" ? "esticar" : "conter"};
    // divisorias arrastadas na exibicao: fracao da largura (divX) e da altura (divY); sem valor = padrao do layout
    for (const k of ["divX", "divY"]) { const v = Number(t[k]); if (v >= 0.1 && v <= 0.9) tela[k] = Math.round(v * 1000) / 1000; }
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

  // ---------- sala de sincronizacao: tudo cifrado aqui (AES-256-GCM); o servidor so ve e repassa blobs opacos ----------
  function b64(u8) { let s = ""; for (const x of u8) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  const deB64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const aleatorio = n => crypto.getRandomValues(new Uint8Array(n));
  // sala = "<id>.<chave>": o id (16 bytes) e o endereco no servidor; a chave (32 bytes) nunca sai do navegador
  // (no link da TV ela vai depois do #, que o navegador nao envia ao servidor)
  const SALA = /^[\w-]{22}\.[\w-]{43}$/;
  const novaSala = () => b64(aleatorio(16)) + "." + b64(aleatorio(32));
  // Web Crypto (crypto.subtle) so existe em pagina segura (https ou localhost). Painel aberto em http pelo IP:
  // usa cripto.js (AES-256-GCM e PBKDF2-SHA256 da biblioteca auditada noble), carregado so nesse caso. O formato e
  // o mesmo (iv + cifra + tag de 16 bytes; mesmos bytes do PBKDF2): TV em http e navegador em https usam a mesma sala.
  const temNativo = () => !!(globalThis.crypto && globalThis.crypto.subtle) && !globalThis.FORCAR_CRIPTO_JS;
  let carregando = null;
  function alternativa() {
    if (globalThis.CriptoAlternativa) return Promise.resolve(globalThis.CriptoAlternativa);
    if (typeof document === "undefined") { require("./cripto.js"); return Promise.resolve(globalThis.CriptoAlternativa); }   // testes (Node)
    return carregando || (carregando = new Promise((ok, erro) => {
      const s = document.createElement("script"); s.src = "cripto.js";
      s.onload = () => ok(globalThis.CriptoAlternativa);
      s.onerror = () => { carregando = null; erro(new Error("não carregou a criptografia do painel (cripto.js)")); };
      document.head.appendChild(s);
    }));
  }
  const chaveAes = (k, uso) => crypto.subtle.importKey("raw", deB64(k), "AES-GCM", false, [uso]);
  async function cifrar(chave, obj) {
    const iv = aleatorio(12), dados = new TextEncoder().encode(JSON.stringify(obj));
    const c = temNativo() ? new Uint8Array(await crypto.subtle.encrypt({name: "AES-GCM", iv}, await chaveAes(chave, "encrypt"), dados))
                          : (await alternativa()).gcm(deB64(chave), iv).encrypt(dados);
    return b64(iv) + "." + b64(c);
  }
  async function decifrar(chave, blob) {  // chave errada ou blob adulterado: rejeita (GCM autentica)
    const [iv, c] = String(blob).split(".");
    const p = temNativo() ? await crypto.subtle.decrypt({name: "AES-GCM", iv: deB64(iv)}, await chaveAes(chave, "decrypt"), deB64(c))
                          : (await alternativa()).gcm(deB64(chave), deB64(iv)).decrypt(deB64(c));
    return JSON.parse(new TextDecoder().decode(p));
  }
  // PIN de 6 digitos: so para parear (o convite vale 5 min). PBKDF2 gera 48 bytes: 16 = endereco do convite, 32 = chave dele.
  // O salt e fixo porque quem entra so conhece o PIN.
  const novoPin = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, "0");
  const SAL_PIN = "gti-uit/pin/v1", RODADAS_PIN = 600000;
  async function chavesDoPin(pin) {
    const senha = new TextEncoder().encode(String(pin)), sal = new TextEncoder().encode(SAL_PIN);
    let b;
    if (temNativo()) {
      const base = await crypto.subtle.importKey("raw", senha, "PBKDF2", false, ["deriveBits"]);
      b = new Uint8Array(await crypto.subtle.deriveBits({name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: RODADAS_PIN}, base, 384));
    } else {   // em JavaScript leva alguns segundos (de proposito: torna caro adivinhar o PIN); Async nao trava a tela
      const a = await alternativa();
      b = await a.pbkdf2Async(a.sha256, senha, sal, {c: RODADAS_PIN, dkLen: 48});
    }
    return {id: b64(b.slice(0, 16)), chave: b64(b.slice(16))};
  }

  const api = {viaProxy, SALA, novaSala, cifrar, decifrar, novoPin, chavesDoPin, normalizar, padrao, nomeMidia, paraEmbed, lerTempo, mostrarTempo, urlOk, tipoMidia, encaixe, paraYaml, lerYaml, lerConfigTexto};
  if (typeof module !== "undefined") module.exports = api;
  else Object.assign(raiz, api);
})(this);
