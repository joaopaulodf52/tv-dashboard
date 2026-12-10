// Ponte entre a pagina do painel e o complemento. Roda no quadro principal de toda pagina, mas so se apresenta e
// responde nas origens listadas nas opcoes. A pagina fala por eventos no document (texto JSON): um iframe de outro
// site nao alcanca o document do painel, e postMessage e ignorado.
(() => {
  // toda pagina nova nesta aba comeca desligada (recarregar, navegar para outro endereco)
  chrome.runtime.sendMessage({pedido: "reset"}).catch(() => {});
  chrome.storage.local.get("paineis").then(({paineis = []}) => {
    if (!paineis.includes(location.origin)) return;
    const enviar = (tipo, dados) => document.dispatchEvent(new CustomEvent(tipo, {detail: JSON.stringify(dados)}));
    document.addEventListener("gti-interacao", async e => {
      let d; try { d = JSON.parse(e.detail); } catch { return; }
      if (!d || !["ligar", "desligar", "estado"].includes(d.pedido)) return;
      let r; try { r = await chrome.runtime.sendMessage({pedido: d.pedido}); } catch (er) { r = {ok: false, erro: "complemento indisponível: recarregue a página"}; }
      enviar("gti-interacao-resposta", Object.assign({id: d.id}, r));
    });
    document.documentElement.dataset.gtiInteracao = chrome.runtime.getManifest().version;
    enviar("gti-interacao-pronto", {versao: chrome.runtime.getManifest().version});
  });
})();
