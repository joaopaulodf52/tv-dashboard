// Ponte entre a pagina do painel e a extensao. Injetada so nos enderecos do painel (opcoes) e, mesmo assim, so se
// apresenta se a origem inteira (com a porta) estiver na lista. A pagina fala por eventos no document (texto JSON):
// um iframe de outro site nao alcanca o document do painel, e postMessage e ignorado de proposito.
(() => {
  // toda pagina nova nesta aba comeca desligada (recarregar o painel)
  chrome.runtime.sendMessage({pedido: "reset"}).catch(() => {});
  chrome.storage.local.get("paineis").then(({paineis = []}) => {
    if (!paineis.includes(location.origin)) return;
    const versao = chrome.runtime.getManifest().version;
    const enviar = (tipo, dados) => document.dispatchEvent(new CustomEvent(tipo, {detail: JSON.stringify(dados)}));
    document.addEventListener("gti-interacao", async e => {
      let d; try { d = JSON.parse(e.detail); } catch { return; }
      if (!d || !["ligar", "desligar", "estado"].includes(d.pedido)) return;   // os pedidos "aba-*" sao so da extensao
      let r; try { r = await chrome.runtime.sendMessage({pedido: d.pedido}); } catch { r = {ok: false, erro: "extensão indisponível: recarregue a página"}; }
      enviar("gti-interacao-resposta", Object.assign({id: d.id, versao}, r));
    });
    // ligou/desligou pelo botao da extensao na barra do navegador
    chrome.runtime.onMessage.addListener(m => { if (m && m.mudou) enviar("gti-interacao-mudou", {ligado: !!m.ligado}); });
    document.documentElement.dataset.gtiInteracao = versao;
    enviar("gti-interacao-pronto", {versao});
  });
})();
