const campo = document.getElementById("paineis"), msg = document.getElementById("msg");
document.getElementById("versao").textContent = "versão " + chrome.runtime.getManifest().version;
chrome.storage.local.get("paineis").then(({paineis = []}) => { campo.value = paineis.join("\n"); });
document.getElementById("salvar").onclick = async () => {
  const lista = [], ruins = [];
  for (const l of campo.value.split(/\s+/).filter(Boolean)) {
    try { const u = new URL(l); if (!/^https?:$/.test(u.protocol)) throw 0; if (!lista.includes(u.origin)) lista.push(u.origin); }
    catch { ruins.push(l); }
  }
  if (ruins.length) { msg.className = "erro"; msg.textContent = "Endereço inválido: " + ruins.join(", "); return; }
  await chrome.storage.local.set({paineis: lista});
  campo.value = lista.join("\n");
  msg.className = "ok"; msg.textContent = lista.length ? "Salvo. Recarregue a página do painel." : "Salvo (nenhum endereço: a extensão não age).";
};
