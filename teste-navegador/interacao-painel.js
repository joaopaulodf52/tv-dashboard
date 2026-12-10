// Cenario do painel de verdade (server.js) com uma area apontando para um site que bloqueia iframe.
module.exports = async ({aba, dorme, confere, SITE, CENARIO_PAINEL, fundo, abaId}) => {
  const cfg = {layout: 2, mode: "display", tela: {resolucao: "auto", ajuste: "conter"},
               quadrants: [{links: [{url: SITE + "/bloqueado", duration: 600}]}, {links: [{url: SITE + "/bloqueado?b", duration: 600}]}, {links: []}, {links: []}]};
  async function abrirPainel(origem, marca) {
    const t = await aba(origem + "/?" + marca);
    await t.cmd("Page.enable");
    // escuta os avisos das paginas das areas (a CSP do painel nao vale para o script injetado pelo CDP)
    await t.cmd("Page.addScriptToEvaluateOnNewDocument", {source: `window.carregados = []; addEventListener("message", e => { if (e.data && e.data.carregou) carregados.push(e.data.carregou); });`});
    await t.ev(`localStorage.setItem("gti-uit-config", ${JSON.stringify(JSON.stringify(cfg))}); 1`);
    await t.cmd("Page.reload"); await dorme(3500);
    return t;
  }
  const estado = t => t.ev(`(() => { const b = document.querySelector("#b-interacao"); return b && {on: b.classList.contains("on"), pressed: b.getAttribute("aria-pressed"), carregados: carregados.length, modal: !document.querySelector("#m-interacao")?.classList.contains("hidden")}; })()`);
  const clicar = async t => { await t.ev(`carregados.length = 0; document.querySelector("#b-interacao").click(); 1`); await dorme(2500); return estado(t); };

  const p = await abrirPainel(CENARIO_PAINEL, "p");
  let e = await estado(p);
  confere(e && !e.on && e.pressed === "false", "painel: botão Interação na exibição, começa desligado");
  confere(e.carregados === 0, "painel: sem clicar, os sites que bloqueiam ficam em branco (como hoje)");
  e = await clicar(p);
  confere(e.on && e.pressed === "true", "painel: clicar liga o botão");
  confere(e.carregados === 2, "painel: ligado, as duas áreas recarregam e mostram o site");
  e = await clicar(p);
  confere(!e.on && e.carregados === 0, "painel: clicar de novo desliga e as áreas voltam ao padrão");

  // janela da extensao pelo topo da configuracao: privacidade e estado
  await p.ev(`document.querySelector("#b-extensao").click(); 1`); await dorme(300);
  const jan = await p.ev(`({aberta: !document.querySelector("#m-interacao").classList.contains("hidden"), texto: document.querySelector("#m-interacao").innerText})`);
  confere(jan.aberta && /Nenhum dado de login/.test(jan.texto) && /não passa pelo servidor|nem fica guardado/.test(jan.texto), "janela da extensão: diz que nenhum dado de login passa ou fica no servidor");
  confere(/instalada.*1\.1\.0/i.test(jan.texto) && !/desatualizada/i.test(jan.texto), "janela da extensão: mostra instalada e a versão");
  await p.ev(`fecharModais(); 1`);

  // recarga automatica (deploy, servidor de volta) mantem a escolha desta aba
  e = await clicar(p);
  await p.cmd("Page.reload"); await dorme(4500);
  e = await estado(p);
  // as areas podem carregar duas vezes (a exibicao sobe antes de a Interacao religar e recarrega): basta abrirem
  confere(e.on && e.carregados >= 2, "recarregar a aba mantém a Interação ligada e as áreas abertas");
  const nova = await abrirPainel(CENARIO_PAINEL, "n");
  e = await estado(nova);
  confere(!e.on && e.carregados === 0, "aba nova do painel começa desligada");

  // botao da extensao na barra do navegador: o painel acompanha
  const idNova = await abaId(CENARIO_PAINEL.replace(/^https?:\/\//, "") + "/?n");
  await nova.ev(`carregados.length = 0; 1`);
  await fundo.ev(`alternarAba(${idNova})`); await dorme(2500);
  e = await estado(nova);
  confere(e.on && e.carregados === 2, "ligar pelo botão da extensão liga o painel e recarrega as áreas");

  // rede de volta: a area em uso (foco dentro dela) nao recarrega; as outras sim
  await nova.ev(`document.querySelectorAll("#display .cell iframe").forEach(f => f.dataset.marca = "1"); document.querySelector("#display .cell iframe").focus(); dispatchEvent(new Event("online")); 1`);
  await dorme(800);
  const marcas = await nova.ev(`[...document.querySelectorAll("#display .cell")].slice(0, 2).map(c => c.querySelector("iframe.on, .slot.on iframe")?.dataset.marca || "")`);
  confere(marcas[0] === "1" && marcas[1] === "", "rede de volta: a área em uso não recarrega, as outras sim");

  const sem = await abrirPainel(CENARIO_PAINEL.replace("127.0.0.1", "localhost"), "s");   // origem fora das opcoes = sem complemento
  e = await clicar(sem);
  confere(!e.on && e.modal, "painel sem complemento: o botão abre a janela de instalação");
  confere(await sem.ev(`!!document.querySelector('#m-interacao a[href="complemento.zip"]')`), "painel sem complemento: link para baixar o complemento");
  confere(/não detectada/i.test(await sem.ev(`document.querySelector("#mi-estado").innerText`)), "painel sem complemento: a janela diz que a extensão não foi detectada");
};
