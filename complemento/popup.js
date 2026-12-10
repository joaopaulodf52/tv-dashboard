const $ = s => document.querySelector(s);
const pedir = m => chrome.runtime.sendMessage(m);
$("#versao").textContent = "versão " + chrome.runtime.getManifest().version;
$("#opcoes").onclick = e => { e.preventDefault(); chrome.runtime.openOptionsPage(); window.close(); };
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));

async function desenhar() {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  const est = $("#estado"), acoes = $("#acoes"); acoes.replaceChildren();
  if (!tab) { est.textContent = "Nenhuma aba ativa."; return; }
  const r = await pedir({pedido: "aba-estado", aba: tab.id});
  if (!r.ok || !r.origem) { est.innerHTML = `<h2>Esta aba não é um site</h2><span class="mut">Abra o painel GTI-UIT nesta aba para usar a Interação.</span>`; return; }
  if (r.painel) {
    est.innerHTML = `<div class="linha"><h2>Painel</h2><span class="pill ${r.ligado ? "on" : ""}">${r.ligado ? "Interação ligada" : "Desligada"}</span></div>
      <code>${esc(r.origem)}</code><p class="mut" style="margin:8px 0 0">${r.ligado ? "Os sites das áreas podem ser usados nesta aba." : "Modo padrão: sites que bloqueiam ficam em branco."} Também pelo botão ✋ na exibição.</p>`;
    const b = document.createElement("button"); b.className = "btn " + (r.ligado ? "perigo" : "primary");
    b.textContent = r.ligado ? "Desligar a Interação" : "Ligar a Interação";
    b.onclick = async () => { b.disabled = true; const x = await pedir({pedido: "aba-alternar", aba: tab.id}); if (!x.ok) est.textContent = x.erro; desenhar(); };
    acoes.append(b);
    return;
  }
  est.innerHTML = `<h2>Esta aba não é um painel configurado</h2><code>${esc(r.origem)}</code>
    <p class="mut" style="margin:8px 0 0">Se este é o endereço do painel GTI-UIT, cadastre-o e recarregue a página.</p>`;
  const b = document.createElement("button"); b.className = "btn"; b.textContent = "Usar este endereço como painel";
  b.onclick = async () => {
    const x = await pedir({pedido: "usar-endereco", url: tab.url});
    if (!x.ok) { est.textContent = x.erro; return; }
    await chrome.tabs.reload(tab.id); window.close();
  };
  acoes.append(b);
}
desenhar();
