// Service worker do painel: guarda a pagina para a TV abrir mesmo com o servidor fora do ar
// (TV que liga antes da rede, servidor reiniciando). Rede primeiro: com servidor no ar, sempre a versao nova;
// a copia so e usada se a rede falhar ou demorar mais de 4 s. API (contas, info) nunca vai para o cache.
const CACHE = "painel-v4";   // trocar o nome descarta as copias da versao anterior
const BASICO = ["./", "midia/codevasf-logo.svg"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASICO)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

function comPrazo(p, ms) {
  return new Promise((ok, erro) => { const t = setTimeout(() => erro(new Error("prazo")), ms); p.then(r => { clearTimeout(t); ok(r); }, e => { clearTimeout(t); erro(e); }); });
}

self.addEventListener("fetch", e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== "GET" || u.origin !== location.origin || u.pathname.includes("/api/") || u.pathname.endsWith("/health") || u.pathname.endsWith(".zip")) return;   // extensao: sempre do servidor
  // cada pagina com a sua copia: "/" e "/tv" sao o mesmo painel; o manual tem a dele (nao pode sobrescrever o painel)
  const pagina = req.mode === "navigate";
  const chave = !pagina ? req : /\/(tv\/?)?$/.test(u.pathname) ? "./" : u.pathname;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const r = await comPrazo(fetch(req), 4000);
      if (r.ok) cache.put(chave, r.clone()).then(() => {
        // .js versionado (?v=<hash>): a copia da versao anterior sai, senao cada deploy deixava mais uma na TV
        if (pagina || !u.searchParams.has("v")) return;
        return cache.keys().then(ks => Promise.all(ks.filter(k => { const x = new URL(k.url); return x.pathname === u.pathname && x.search !== u.search; }).map(k => cache.delete(k))));
      }).catch(() => {});
      return r;
    } catch {
      const guardado = await cache.match(chave, {ignoreSearch: !pagina && u.pathname.endsWith(".js")});
      if (guardado) return guardado;
      return new Response("Painel indisponível e sem cópia local. Verifique a rede.", {status: 503, headers: {"Content-Type": "text/plain; charset=utf-8"}});
    }
  })());
});
