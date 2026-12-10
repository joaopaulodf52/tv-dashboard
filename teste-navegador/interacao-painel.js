// Cenario do painel de verdade (server.js) com uma area apontando para um site que bloqueia iframe.
module.exports = async ({aba, dorme, confere, SITE, CENARIO_PAINEL, fundo, abaId, conectar}) => {
  const cfg = {layout: 2, mode: "display", tela: {resolucao: "auto", ajuste: "conter"},
               quadrants: [{links: [{url: SITE + "/bloqueado", duration: 600}]}, {links: [{url: SITE + "/bloqueado?b", duration: 600}]}, {links: []}, {links: []}]};
  async function abrirPainel(origem, marca, config = cfg) {
    const t = await aba(origem + "/?" + marca);
    await t.cmd("Page.enable");
    // escuta os avisos das paginas das areas (a CSP do painel nao vale para o script injetado pelo CDP)
    await t.cmd("Page.addScriptToEvaluateOnNewDocument", {source: `window.carregados = []; addEventListener("message", e => { if (e.data && e.data.carregou) carregados.push(e.data.carregou); });`});
    await t.ev(`localStorage.setItem("gti-uit-config", ${JSON.stringify(JSON.stringify(config))}); 1`);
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
  confere(new RegExp("instalada.*" + require("../complemento/manifest.json").version.replace(/\./g, "\\."), "i").test(jan.texto) && !/desatualizada/i.test(jan.texto), "janela da extensão: mostra instalada e a versão");
  await p.ev(`fecharModais(); 1`);

  // recarga automatica (deploy, servidor de volta) mantem a escolha desta aba
  // (antes: ligar com a extensao instalada mais velha que a do servidor avisa para atualizar)
  const servida = require("../complemento/manifest.json").version;
  await p.ev(`VERSAO_EXTENSAO = "99.0.0"; 1`);
  e = await clicar(p);
  confere(e.on && /desatualizada/i.test(await p.ev(`document.querySelector("#toast").textContent`)), "ligar com a extensão desatualizada avisa para atualizar");
  await p.ev(`VERSAO_EXTENSAO = ${JSON.stringify(servida)}; 1`);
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
  confere(await sem.ev(`!!document.querySelector('#m-interacao a[href^="complemento.zip"]')`), "painel sem complemento: link para baixar o complemento");
  confere(/não detectada/i.test(await sem.ev(`document.querySelector("#mi-estado").innerText`)), "painel sem complemento: a janela diz que a extensão não foi detectada");
  confere(/painel=/.test(await sem.ev(`document.querySelector("#mi-baixar").getAttribute("href")`)), "o download leva o endereço do painel");

  // configuracao: link de site que so abre com a Interacao ganha a etiqueta; iniciar a exibicao avisa
  const cfgW = {layout: 1, mode: "settings", tela: {resolucao: "auto", ajuste: "conter"},
                quadrants: [{links: [{url: "https://web.whatsapp.com/", duration: 600}]}, {links: []}, {links: []}, {links: []}]};
  const w = await abrirPainel(CENARIO_PAINEL, "w", cfgW);
  confere(await w.ev(`!!document.querySelector('#areas .tag.interacao')`), "configuração: WhatsApp Web ganha a etiqueta da Interação");
  await w.ev(`document.querySelector("#b-start").click(); 1`); await dorme(400);
  confere(/Interação/.test(await w.ev(`document.querySelector("#toast").textContent`)), "iniciar com WhatsApp Web e a Interação desligada avisa do botão ✋");

  // area com rotacao em uso (foco dentro dela): ligar a Interacao recarrega tambem essa area
  const cfgR = {layout: 2, mode: "display", tela: {resolucao: "auto", ajuste: "conter"},
                quadrants: [{links: [{url: SITE + "/bloqueado?r1", duration: 600}, {url: SITE + "/bloqueado?r2", duration: 600}]}, {links: [{url: SITE + "/bloqueado?r3", duration: 600}]}, {links: []}, {links: []}]};
  const r = await abrirPainel(CENARIO_PAINEL, "r", cfgR);
  const focar = () => r.ev(`document.querySelector("#display .cell .slot.on iframe").focus(); 1`);
  await focar(); await dorme(800);
  confere(await r.ev(`document.querySelector("#display .cell").classList.contains("pausado")`), "área com rotação em uso fica pausada");
  e = await clicar(r);
  confere(e.on && e.carregados === 2, "ligar a Interação recarrega também a área em uso");
  await focar(); await dorme(800);
  const sobre = await r.ev(`(() => { const a = document.querySelector(".cell.pausado .pausa").getBoundingClientRect(), b = document.querySelector("#selo-interacao").getBoundingClientRect();
    return {ambos: a.width > 0 && b.width > 0, cruza: !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)}; })()`);
  confere(sobre.ambos && !sobre.cruza, "o selo \"Interação ligada\" não cobre o aviso da área em uso");

  // area em uso com a Interacao ligada (WhatsApp, Outlook): o prazo de 5 min da pausa nao tira a pessoa do site;
  // so o prazo maior (TV esquecida com o foco na area) devolve a rotacao
  const pausada = () => r.ev(`document.querySelector("#display .cell").classList.contains("pausado")`);
  await r.ev(`PAUSA_MAX = 1000; 1`); await dorme(2500);
  confere(await pausada(), "com a Interação ligada, a área em uso não volta a girar no prazo normal da pausa");
  await r.ev(`PAUSA_INTERACAO = 1000; 1`); await dorme(1500);
  confere(!(await pausada()), "passado o prazo maior, a área em uso volta a girar sozinha");
  await r.ev(`PAUSA_MAX = 5 * 60e3; PAUSA_INTERACAO = 30 * 60e3; 1`);
  await focar(); await dorme(800);

  // versao nova no servidor com alguem usando uma area: a recarga espera a area ser solta
  await r.ev(`window.marca = 1; versaoAtual = "versao-velha"; conferirVersao().then(() => 1)`); await dorme(1200);
  confere(await r.ev(`window.marca === 1`), "versão nova não recarrega a tela enquanto uma área está em uso");
  await r.ev(`document.activeElement.blur(); 1`); await dorme(4000);
  e = await estado(r);
  confere(await r.ev(`window.marca === undefined`) && e.on && e.carregados >= 2, "soltou a área: recarrega e volta com a Interação ligada");

  // extensao atualizada (↻ em chrome://extensions): as abas do painel recarregam sozinhas e a Interacao volta
  await r.ev(`window.marca = 2; 1`);
  await fundo.cmd("Runtime.evaluate", {expression: "setTimeout(() => chrome.runtime.reload(), 100); 1"});
  await dorme(5000);
  e = await estado(r);
  confere(await r.ev(`window.marca === undefined`) && e.on && e.carregados >= 2, "extensão atualizada: o painel recarrega sozinho com a Interação ligada");
};
