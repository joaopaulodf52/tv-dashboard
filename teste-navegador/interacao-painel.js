// Cenario do painel de verdade (server.js) com uma area apontando para um site que bloqueia iframe.
module.exports = async ({aba, dorme, confere, SITE, CENARIO_PAINEL}) => {
  const cfg = {layout: 2, mode: "display", tela: {resolucao: "auto", ajuste: "conter"},
               quadrants: [{links: [{url: SITE + "/bloqueado", duration: 600}]}, {links: [{url: SITE + "/bloqueado?b", duration: 600}]}, {links: []}, {links: []}]};
  async function abrirPainel(origem) {
    const t = await aba(origem + "/");
    await t.cmd("Page.enable");
    // escuta os avisos das paginas das areas (a CSP do painel nao vale para o script injetado pelo CDP)
    await t.cmd("Page.addScriptToEvaluateOnNewDocument", {source: `window.carregados = []; addEventListener("message", e => { if (e.data && e.data.carregou) carregados.push(e.data.carregou); });`});
    await t.ev(`localStorage.setItem("gti-uit-config", ${JSON.stringify(JSON.stringify(cfg))}); 1`);
    await t.cmd("Page.reload"); await dorme(3500);
    return t;
  }
  const estado = t => t.ev(`(() => { const b = document.querySelector("#b-interacao"); return b && {on: b.classList.contains("on"), pressed: b.getAttribute("aria-pressed"), carregados: carregados.length, modal: !document.querySelector("#m-interacao")?.classList.contains("hidden")}; })()`);
  const clicar = async t => { await t.ev(`carregados.length = 0; document.querySelector("#b-interacao").click(); 1`); await dorme(2500); return estado(t); };

  const p = await abrirPainel(CENARIO_PAINEL);
  let e = await estado(p);
  confere(e && !e.on && e.pressed === "false", "painel: botão Interação na exibição, começa desligado");
  confere(e.carregados === 0, "painel: sem clicar, os sites que bloqueiam ficam em branco (como hoje)");
  e = await clicar(p);
  confere(e.on && e.pressed === "true", "painel: clicar liga o botão");
  confere(e.carregados === 2, "painel: ligado, as duas áreas recarregam e mostram o site");
  e = await clicar(p);
  confere(!e.on && e.carregados === 0, "painel: clicar de novo desliga e as áreas voltam ao padrão");

  const sem = await abrirPainel(CENARIO_PAINEL.replace("127.0.0.1", "localhost"));   // origem fora das opcoes = sem complemento
  e = await clicar(sem);
  confere(!e.on && e.modal, "painel sem complemento: o botão abre a janela de instalação");
  confere(await sem.ev(`!!document.querySelector('#m-interacao a[href="complemento.zip"]')`), "painel sem complemento: link para baixar o complemento");
};
