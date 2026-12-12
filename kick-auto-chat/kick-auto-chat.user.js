// ==UserScript==
// @name         Kick auto-chat Gabepeixe
// @namespace    gzinho
// @version      4.9.4
// @description  Manda uma mensagem a cada 6-10 min (regra de pontos de cada canal) nos canais da Kick que você ativar, só com a live no ar
// @match        https://kick.com/*
// @noframes
// @grant        GM_xmlhttpRequest
// @connect      aamcell.com.br
// @connect      www.aamcell.com.br
// @run-at       document-idle
// @updateURL    https://github.com/Gzinnn0709/gzinho/raw/claude/gabepeixe-pontos-automatico-d2ra5w/kick-auto-chat/kick-auto-chat.user.js
// @downloadURL  https://github.com/Gzinnn0709/gzinho/raw/claude/gabepeixe-pontos-automatico-d2ra5w/kick-auto-chat/kick-auto-chat.user.js
// ==/UserScript==

// Kick auto-chat 4.4 — manda uma mensagem de 6 a 10 min (conforme a regra de pontos de cada canal), só com a live no ar.
// Conta como enviada quando a Kick aceita (o campo de digitar esvazia); a conferência no chat é só um rótulo extra.
// Instale pelo Tampermonkey (arquivo kick-auto-chat.user.js). Também funciona colado no Console (F12).
// No painel: pausar, mandar agora, idioma das frases, minimizar e desativar o canal.
// 4.3: SÓ UMA aba/cópia conta minutos e manda mensagens (eleição de líder por localStorage) — antes cada aba
// somava 1 min por minuto no mesmo contador do dia e os minutos multiplicavam (2 abas = 2x; ~4 cópias numa
// live de 12h = ~50h). Minutos só valem até 15 min depois da última mensagem (a pausa não conta) e nunca
// mais que o tempo real do dia. O relato agora traz a data do dia.
// 4.4: tentarLider() grava o pulso e RELÊ na hora — se outra aba gravou
// por cima no mesmo instante, o id lido não é o meu e eu não conto neste
// tick (antes as duas contavam 1 min quando o pulso vencia junto).
(() => {
  "use strict";
  const VERSAO = "4.9.4";
  // "há 961 min" vira "há 16h01"; acima de 2 dias, "há 3 dias"
  const haTempo = (ms) => { const m = Math.max(0, Math.floor(ms / 60000)); if (m < 60) return `${m} min`; if (m < 2880) return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`; return `${Math.floor(m / 1440)} dias`; };
  // com @grant o Tampermonkey roda isolado: W é a janela da página (para achar cópias antigas e os testes)
  const W = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
  const T = W.__autoChatTeste || {};            // só para os testes automáticos (acelera os tempos)
  const tempo = (padrao, chave) => (T[chave] ?? padrao);

  // ======================= CONFIGURAÇÃO =======================
  const CANAIS_PADRAO = ["gabepeixe", "brabox", "orenatovicente"];
  // Regra de pontos de cada canal: X pontos a cada N minutos escrevendo no chat durante a live.
  // Uma pausa maior que N minutos não conta, então o intervalo entre mensagens fica sempre abaixo de N
  // (com folga para o modo lento do chat e tentativas que falham). O painel avisa antes de chegar no limite.
  const REGRAS = {
    gabepeixe: { pontos: 1, janela: 15, unidade: "🐟", intervalo: [7, 5] },   // 1 Peixe a cada 15 min: mensagem a cada 7–12 min (4.9.2: mais variado, menos cara de bot)
    brabox: { pontos: 5, janela: 10, unidade: "pts", intervalo: [6, 2] }        // 5 pontos a cada 10 min: mensagem a cada 6–8 min
  };
  const REGRA_PADRAO = { pontos: 1, janela: 15, unidade: "pts", intervalo: [8, 2] };
  // Emotes da Kick: SÓ emotes que são SEUS. Não dá para pegar do chat porque lá aparecem emotes de inscrito que você
  // não tem — e usar um que você não tem trava o envio. Então liste aqui os seus, no formato "id:nome"
  // (o id é o número no endereço da imagem do emote: files.kick.com/emotes/ID/...). Também pode salvar sem editar o
  // arquivo, pelo console: localStorage.setItem("autochat:emotesMeus", JSON.stringify(["37226:EZ","1730752:gabepeixeLOVE"]))
  // Seus emotes. Formatos aceitos: ":nome:" (atalho de coleção da Kick, ex. :collectiblesGoldenCLAP:) ou "id:nome".
  const EMOTES_MANUAIS = [":collectiblesGoldenCLAP:", ":collectiblesMoney:"];
  const regraDe = (canal) => REGRAS[canal] || REGRA_PADRAO;
  // Frases com 5+ palavras. O script lê o clima do chat: rindo -> risada, triste -> triste, resto -> neutro
  const FRASES = {
    pt: {
      risada: [
        "kkkkk", "rachei demais kkkk", "chorei de rir kkkk", "morri kkkk", "parei tudo kkkk",
        "kkkk brabo demais", "chorando de rir aqui", "kkkk sensacional", "rindo até agora kkkk",
        "kkkk demais da conta", "kkkk que coisa linda", "não guento mais kkkk"
      ],
      neutro: [
        "kishow", "kishow demais", "muito brabo isso", "brabo demais", "insano demais",
        "top demais", "sensacional demais", "lendário demais", "surreal isso", "que jogada brava",
        "jogou muito", "aula de jogo", "monstro demais", "nível absurdo", "é isso aí",
        "vamo que vamo", "bora demais", "show de bola", "espetáculo isso", "simplesmente sensacional",
        "demais da conta", "que craque", "jogando muito hoje", "fechou demais"
      ],
      triste: [
        "muita força", "força demais", "tamo junto", "respeito demais", "meus sentimentos", "momento forte demais"
      ]
    },
    es: {
      risada: [
        "jajaja", "me morí jajaja", "no aguanto jajaja", "llorando de risa jaja", "jajaja brutal",
        "me mató jajaja", "jajaja increíble", "jajaja qué crack", "sigo riendo jajaja", "jajaja demasiado"
      ],
      neutro: [
        "qué crack", "muy crack", "tremendo eso", "brutal demasiado", "increíble eso", "qué jugada",
        "jugó muchísimo", "nivel brutal", "tremenda clase", "vamos que vamos", "espectacular eso",
        "sos un crack", "de otro nivel", "qué show", "show total", "una locura", "jugando muchísimo", "es asi"
      ],
      triste: [
        "mucha fuerza", "fuerza total", "estamos con vos", "respeto total", "mis condolencias", "momento difícil"
      ]
    }
  };
  const EMOJIS = { risada: ["😂", "🤣"], neutro: ["🔥", "👏", "👊"], triste: ["🙏", "💙"] };
  const TODAS_FRASES = new Set(Object.values(FRASES).flatMap(l => Object.values(l).flat()));

  // ======================= ARMAZENAMENTO (no navegador) =======================
  const ler = (k, padrao) => { try { const v = localStorage.getItem("autochat:" + k); return v == null ? padrao : JSON.parse(v); } catch (e) { return padrao; } };
  const gravar = (k, v) => { try { localStorage.setItem("autochat:" + k, JSON.stringify(v)); } catch (e) {} };
  const canaisAtivos = () => ler("canais", CANAIS_PADRAO);
  const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const estatHoje = (canal) => ler(`dia:${canal}:${hoje()}`, { msgs: 0, minutos: 0 });
  const somarHoje = (canal, campo, n = 1) => { const e = estatHoje(canal); e[campo] = (e[campo] || 0) + n; gravar(`dia:${canal}:${hoje()}`, e); };
  // AUTOCHAT-4-3-TESTAVEL-INICIO
  // ---------- líder entre abas/cópias (4.3) ----------
  // O localStorage é o MESMO em todas as abas do navegador e em todas as
  // cópias do script: sem líder, cada aba/cópia soma 1 min por minuto no
  // mesmo contador do dia e os minutos multiplicam (2 abas = 2x; ~4 cópias
  // numa live de 12h14 = ~50h). Só o líder conta minutos, registra "parado"
  // e manda mensagens. O líder renova o pulso a cada 5 s; se ele fechar, a
  // próxima aba assume em até 15 s. (A proteção W.__autoChat só vale dentro
  // da MESMA janela — por isso não bastava.)
  const MEU_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const PULSO_LIDER_MS = 15000;
  const liderAtual = (canal) => ler(`lider:${canal}`, null);
  const euSouLider = (canal) => { const l = liderAtual(canal); return !!l && l.id === MEU_ID && Date.now() - (l.ate || 0) <= PULSO_LIDER_MS; };
  const tentarLider = (canal) => {
    const agora = Date.now();
    const l = liderAtual(canal);
    if (!l || !l.id || agora - (l.ate || 0) > PULSO_LIDER_MS) {
      gravar(`lider:${canal}`, { id: MEU_ID, ate: agora });
      // 4.4: relê na hora — se outra aba gravou por cima no mesmo instante,
      // o id lido não é o meu e eu NÃO conto neste tick. O perdedor tenta
      // de novo no próximo tick (e assume em até 15 s se o líder fechar).
      const l2 = liderAtual(canal);
      return !!l2 && l2.id === MEU_ID;
    }
    if (l.id === MEU_ID) { gravar(`lider:${canal}`, { id: MEU_ID, ate: agora }); return true; }   // renova o meu pulso
    return false;
  };
  // Minutos reais desde a meia-noite local: teto do que o dia pode ter.
  const minutosDiaAteAgora = () => { const a = new Date(); return a.getHours() * 60 + a.getMinutes(); };
  // Minutos que valem de verdade hoje: nunca mais que o tempo real do dia,
  // nem mais que a janela depois da última mensagem (a pausa não conta).
  // Sem mensagem hoje, nenhum minuto vale. O contador é por dia (a chave
  // muda à 00:00) — não existe contador total; as "50h" eram multiplicação.
  // 4.5: os minutos que valem saem dos HORÁRIOS das mensagens de hoje, e não de um contador
  // que soma 1 por minuto (cópias duplicadas e abas congeladas inflavam o contador).
  // Cada mensagem cobre até a próxima, no máximo a janela (15 min): é a regra do app.
  // "base" = o que o dia já tinha quando a 4.5 começou a anotar (não perde o que veio antes).
  const enviosHoje = (canal) => { const v = ler(`envios:${canal}:${hoje()}`, null); return v && Array.isArray(v.t) ? v : null; };
  const coberturaMin = (lista, agora, janelaMin) => {
    const t = [...lista].sort((a, b) => a - b); let ms = 0;
    for (let i = 0; i < t.length; i++) { const fim = i + 1 < t.length ? t[i + 1] : agora; ms += Math.max(0, Math.min(janelaMin * 60000, fim - t[i])); }
    return Math.floor(ms / 60000);
  };
  const anotarEnvio = (canal, quando) => {
    let env = enviosHoje(canal);
    if (!env) env = { base: minutosValidosHoje(canal, estatHoje(canal)), t: [] };
    if (env.t.some(x => Math.abs(x - quando) < 5000)) return env;   // já anotado
    env.t.push(quando); env.t.sort((a, b) => a - b);
    while (env.t.length > 600) env.t.shift();
    gravar(`envios:${canal}:${hoje()}`, env);
    return env;
  };
  const minutosValidosHoje = (canal, e) => {
    const regra = regraDe(canal);
    const env = enviosHoje(canal);
    if (env) return Math.max(0, Math.min((env.base || 0) + coberturaMin(env.t, Date.now(), regra.janela), minutosDiaAteAgora()));
    let m = Math.min(e.minutos || 0, minutosDiaAteAgora());
    const ult = ler(`ultimo:${canal}`, 0);
    if (ult) {
      const inicio = new Date(); inicio.setHours(0, 0, 0, 0);
      if (ult < inicio.getTime()) return 0;   // última mensagem foi ontem: hoje ainda não vale nada
      m = Math.min(m, Math.floor((ult - inicio.getTime()) / 60000) + regra.janela);
    } else if (!(e.msgs || 0)) m = 0;
    return Math.max(0, m);
  };
  // 4.6: "Esta live" — a live não acaba à 00:00. Junta as mensagens de ontem e de hoje;
  // a live termina quando passa 1h sem mensagem (live offline). Cada mensagem cobre até a
  // próxima, no máximo a janela (15 min), igual à conta do dia.
  const isoDia = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const FIM_LIVE_MS = 60 * 60000;
  const sessaoLive = (canal, agora = Date.now()) => {
    const regra = regraDe(canal);
    const dia = (iso) => { const v = ler(`envios:${canal}:${iso}`, null); return v && Array.isArray(v.t) ? v.t : []; };
    // 4.7: "Zerar" grava um corte — a live passa a contar só o que veio depois dele
    const corte = ler(`corte:${canal}`, 0) || 0;
    const t = [...new Set([...dia(isoDia(agora - 86400000)), ...dia(isoDia(agora))])].filter(x => Number.isFinite(x) && x <= agora && x > corte).sort((a, b) => a - b);
    if (!t.length) return corte && agora - corte < 36 * 3600000 ? { inicio: corte, fim: corte, msgs: 0, minutos: 0, pts: 0, possiveis: 0, acabou: false, zerada: true, buracos: [] } : null;
    let i = t.length - 1;
    while (i > 0 && t[i] - t[i - 1] <= FIM_LIVE_MS) i--;
    const s = t.slice(i), fim = s[s.length - 1];
    const minutos = coberturaMin(s, agora, regra.janela);
    // onde perdeu peixes: intervalos maiores que a janela entre duas mensagens (o que passa da janela não vale)
    const J = regra.janela * 60000, buracos = [];
    for (let k = 1; k < s.length; k++) if (s[k] - s[k - 1] > J + 60000) buracos.push({ de: s[k - 1], ate: s[k], min: Math.round((s[k] - s[k - 1]) / 60000) });
    const fimConta = Math.min(agora, fim + J);
    const possiveis = Math.floor((fimConta - s[0]) / J) * regra.pontos;
    return { inicio: s[0], fim, msgs: s.length, minutos, pts: Math.floor(minutos / regra.janela) * regra.pontos, possiveis, acabou: agora - fim > FIM_LIVE_MS,
      buracos: buracos.sort((x, y) => y.min - x.min).slice(0, 8).sort((x, y) => x.de - y.de) };
  };
  // AUTOCHAT-4-3-TESTAVEL-FIM
  const hhmm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  // Ocorrências do dia: o que fez perder (ou quase perder) pontos, para mostrar no painel
  const ocorrHoje = (canal) => ler(`ocorr:${canal}:${hoje()}`, []);
  // 4.5: mais de uma cópia do auto-chat rodando (mensagens em dobro no chat): avisa no máximo a cada 30 min
  let avisarCopia = () => {};
  const registrar = (canal, texto) => {
    const l = ocorrHoje(canal);
    l.push({ h: hhmm(Date.now()), t: texto });
    while (l.length > 30) l.shift();
    gravar(`ocorr:${canal}:${hoje()}`, l);
    console.warn(`[auto-chat ${canal}] ${texto}`);
  };

  // ======================= PÁGINA DA KICK =======================
  // 4.9.1: também funciona no chat sem vídeo (kick.com/popout/<canal>/chat) — esquenta bem menos o notebook
  const slugAtual = () => { const p = location.pathname.split("/"); return ((p[1] || "").toLowerCase() === "popout" ? p[2] : p[1] || "").toLowerCase(); };
  const acharInput = () =>
    document.querySelector('[data-testid="chat-input"]') ||
    document.querySelector('#chat-input-wrapper [contenteditable="true"]') ||
    document.querySelector('div[contenteditable="true"][data-lexical-editor="true"]') ||
    document.querySelector('div[contenteditable="true"]');
  const acharBotao = () =>
    document.querySelector("#send-message-button") ||
    document.querySelector('button[aria-label*="send" i], button[aria-label*="enviar" i]') ||
    document.querySelector('[data-testid="send-message-button"]') ||
    [...document.querySelectorAll("button")].find(b => /^(chat|enviar|send|bate-papo)$/i.test(b.textContent.trim()) && b.offsetParent);
  // texto das últimas mensagens do chat (sobe a partir do campo de digitar até achar a lista)
  const subirAteOChat = () => {
    let el = acharInput();
    for (let i = 0; el && i < 15 && el.parentElement; i++) { el = el.parentElement; if ((el.innerText || "").length > 800) break; }
    return el === acharInput() ? null : el;
  };
  const textoDoChat = () => { const el = subirAteOChat(); return el ? el.innerText || "" : ""; };
  // Para conferir se a mensagem saiu: a lista de mensagens (ids conhecidos da Kick ou subindo a partir do campo),
  // sem o painel do auto-chat (ele mostra a frase enviada) e sem o campo de digitar
  const containerDoChat = () =>
    document.querySelector('#chatroom-messages, #chat-messages, [data-testid="chat-messages"], [data-testid="chatroom-messages"]') || subirAteOChat();
  const textoSemPainel = (raiz) => {
    if (!raiz) return "";
    const pular = (el) => !el || !!el.closest("head, #autochat, #autochat-pilula, [contenteditable='true'], script, style");
    const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (pular(n.parentElement) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const partes = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) partes.push(n.nodeValue);
    return partes.join("\n");
  };
  // texto corrido (a Kick pode quebrar a mensagem em pedaços: nome, emoji, link...)
  const contarNoChat = (frase) => textoSemPainel(containerDoChat()).replace(/\n/g, "").split(frase).length - 1;
  // Live no mudo: aba sem som o Chrome pode congelar ou descartar em segundo plano
  // Live no mudo: a página tem mais de um <video> (player + prévia muda), e a Kick começa muda até você clicar.
  // Só está no mudo se TODOS os vídeos que estão tocando estão sem som. Com som em qualquer um, não avisa.
  const videoMudo = () => {
    const tocando = [...document.querySelectorAll("video")].filter(v => !v.paused && !v.ended && v.readyState >= 2 && v.duration !== 0);
    return tocando.length > 0 && tocando.every(v => v.muted || v.volume === 0);
  };
  // Faixa "OFFLINE" + "está off-line" na página do canal
  const offlineNaTela = () => {
    const folhas = [...document.querySelectorAll("span, div, p, h1, h2, h3")].filter(e => e.childElementCount === 0 && e.offsetParent);
    const selo = folhas.some(e => e.textContent.trim() === "OFFLINE");
    const frase = folhas.some(e => /(está off-?line|is offline|está desconectado)\s*$/i.test(e.textContent.trim()) && !e.closest("#chatroom, #chatroom-messages, [data-chat-entry], .chat-entry"));
    return selo && frase;
  };
  const estaAoVivo = async (canal) => {
    if (offlineNaTela()) return false;
    try {
      const r = await fetch(`/api/v2/channels/${canal}`, { credentials: "include" });
      if (!r.ok) return true;                        // não deu para conferir: segue
      const j = await r.json();
      if (!j || !("livestream" in j)) return true;
      return !!(j.livestream && j.livestream.is_live !== false);
    } catch (e) { return true; }
  };
  // Timeout / silenciado / modo lento: a Kick impede de enviar por um tempo. Lê o aviso perto do campo e os segundos.
  const RE_BLOQUEIO = /time[-\s]?d?\s*out|you are (temporarily )?(banned|timed)|you can (chat|send|type|message) again|silenciad|impedid[ao] de (enviar|falar|conversar)|você (está|foi) (banid|silenciad|impedid)|no puedes (enviar|escribir|chatear|hablar)|est[áa]s (banead|silenciad)|slow\s*mode|modo lento/i;
  const RE_SEG = /(\d+)\s*(segundos?|seconds?|segs?|minutos?|minutes?|mins?|horas?|hours?|hs?|s|m)\b/i;
  const infoBloqueio = () => {
    const inp = acharInput();
    if (!inp) return null;
    let el = inp.parentElement;
    // sobe só pela área do campo de digitar; para antes do body (não lê o nosso painel) e da lista de mensagens
    for (let i = 0; i < 4 && el && el !== document.body && el !== document.documentElement; i++, el = el.parentElement) {
      if (el.querySelector && el.querySelector("#autochat, #autochat-pilula")) break;
      const t = el.innerText || "";
      if (t.length > 500) break;                     // subiu até a lista de mensagens: para
      if (RE_BLOQUEIO.test(t)) {
        let seg = 0; const m = t.match(RE_SEG);
        if (m) { seg = parseInt(m[1], 10) || 0; const u = m[2].toLowerCase();
          if (u.startsWith("h")) seg *= 3600; else if (u === "m" || u.startsWith("min")) seg *= 60; }
        return { tipo: /slow\s*mode|modo lento/i.test(t) ? "lento" : "timeout", seg };
      }
    }
    if (inp.getAttribute && (inp.getAttribute("contenteditable") === "false" || inp.getAttribute("aria-disabled") === "true" || inp.disabled)) return { tipo: "timeout", seg: 0 };
    return null;
  };

  // Clima do chat (risada / triste / neutro) e idioma (pt / es)
  const climaDoChat = (txt) => {
    for (const f of TODAS_FRASES) txt = txt.split(f).join(" ");          // ignora as nossas
    txt = txt.slice(-2500);
    const conta = re => (txt.match(re) || []).length;
    const risos = conta(/k{4,}|(?:ha){3,}|(?:ja){3,}|(?:je){3,}|(?:rs){3,}|😂|🤣|kekw|lmao/gi);
    const tristeza = conta(/(^|:)\s*f\s*$|\brip\b|\bqepd\b|luto|triste|sentimentos|pêsames|condolencias|descanse em paz|descanse en paz|😢|💔|🕊/gim);
    if (tristeza >= 3 && tristeza >= risos) return "triste";
    if (risos >= 5) return "risada";
    return "neutro";
  };
  const idiomaDoChat = (txt) => {
    const t = " " + txt.toLowerCase().replace(/\s+/g, " ") + " ";
    const conta = (lista) => lista.reduce((n, w) => n + (t.split(w).length - 1), 0);
    const es = conta([" es ", " muy ", " pero ", "jaja", " gracias", " hola", " qué ", " bueno", " hermano", " eso ", " esto ", " tengo ", " puede", " ahora ", " también", " está bien", " vos "]);
    const pt = conta(["kkk", " não ", " muito ", " você ", " tá ", " mano ", " obrigad", " isso ", " esse ", " agora ", " também ", " tô ", " né ", " bora ", " tamo "]);
    return es >= 4 && es > pt * 1.5 ? "es" : "pt";
  };

  // ======================= CÓPIAS ANTIGAS DO SCRIPT =======================
  // Frases das versões antigas (até a 1.7), que mandavam mensagem até com a live offline
  const FRASES_ANTIGAS = new Set([
    "boa gabe essa foi demais", "salve chat tamo junto aqui hoje", "que jogada brabo demais mano kkkk",
    "tô assistindo aqui desde o começo", "essa live tá muito boa hoje", "kkkkk não acredito que isso aconteceu",
    "gabe você é muito monstro mesmo", "bora gabe vamos pra cima deles", "melhor live da kick com certeza",
    "aí sim agora a coisa ficou boa", "slk mano que momento foi esse", "chat tá muito animado hoje hein",
    "quero ver essa próxima partida aí", "essa foi pro clipe com certeza", "gabe manda um salve pra galera",
    "boa essa foi muito boa", "kkkkk essa foi muito engraçada", "tô assistindo aqui desde cedo", "essa live tá muito boa",
    "não acredito que isso aconteceu", "bora que bora vamos nessa", "aí sim agora ficou bom", "que momento foi esse mano",
    "chat tá animado hoje hein", "essa foi pro clipe hein", "manda um salve pra galera", "tamo junto até o final",
    "melhor parte da live até agora", "kkkk ri muito com essa"
  ].filter(f => !TODAS_FRASES.has(f)));
  let copiaAntiga = false;
  const limparMensagemAntiga = () => {
    const input = acharInput();
    if (!input || !FRASES_ANTIGAS.has((input.textContent || "").trim())) return;
    input.focus();
    document.execCommand("selectAll", false, null);
    document.execCommand("delete", false, null);
    console.warn("[auto-chat] bloqueei uma mensagem da versão antiga do script");
  };
  const barrarCopiaAntiga = () => { copiaAntiga = true; [50, 200, 350].forEach(t => setTimeout(limparMensagemAntiga, t)); };
  // versões antigas ainda rodando nesta página: desliga
  const pararAntiga = (o) => { try { if (typeof o.parar === "function") o.parar(); else if (typeof o.stop === "function") o.stop(); } catch (e) {} };
  // painel de versão antiga (até a 2.4) ainda na tela
  const painelAntigoNaTela = () => [...document.body.children].some(x => x.id !== "autochat" && x.style && x.style.position === "fixed" && (x.textContent || "").trim().startsWith("Auto-chat ativo"));

  // ======================= ESTILO DO PAINEL =======================
  const css = document.createElement("style");
  css.textContent = `
    #autochat{position:fixed;left:16px;bottom:16px;z-index:999999;width:300px;max-width:calc(100vw - 32px);background:#0f1115;color:#e7f5e4;
      border:1px solid #53fc18;border-radius:14px;box-shadow:0 12px 30px rgba(0,0,0,.45);font:12.5px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
    #autochat .ac-cab{display:flex;align-items:center;gap:8px;padding:9px 10px 6px 12px;cursor:default}
    #autochat .ac-pont{width:9px;height:9px;border-radius:50%;background:#64748b;flex:none}
    #autochat[data-st="aovivo"] .ac-pont{background:#53fc18;box-shadow:0 0 0 3px rgba(83,252,24,.2)}
    #autochat[data-st="pausado"] .ac-pont{background:#fbbf24}
    #autochat .ac-tit{font-weight:700;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #autochat .ac-ver{opacity:.5;font-weight:500;font-size:11px}
    #autochat button{font:inherit;cursor:pointer;border-radius:8px;border:1px solid #2a3140;background:#1a1f29;color:#e7f5e4;padding:5px 8px}
    #autochat button:hover{border-color:#53fc18}
    #autochat .ac-ico{width:26px;height:26px;padding:0;display:grid;place-items:center}
    #autochat .ac-corpo{padding:0 12px 10px}
    #autochat .ac-st{font-weight:600}
    #autochat .ac-num{display:flex;flex-wrap:wrap;gap:2px 12px;color:#a7b0c0;margin:4px 0}
    #autochat .ac-num > span{white-space:nowrap}
    #autochat .ac-num b{color:#e7f5e4;font-variant-numeric:tabular-nums}
    #autochat .ac-log{color:#a7b0c0;margin:4px 0;min-height:18px;word-break:break-word}
    #autochat .ac-ult{color:#a7b0c0}
    #autochat .ac-ult.risco{color:#ff6b6b;font-weight:600}
    #autochat .ac-alerta{color:#ff6b6b;font-weight:600;margin:6px 0}
    #autochat .ac-alerta .ac-x{float:right;margin:0 0 4px 6px;background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:0 4px}
    #autochat .ac-oc{margin:4px 0;color:#a7b0c0}
    #autochat .ac-oc summary{cursor:pointer;color:#fbbf24}
    #autochat .ac-oc ol{margin:4px 0 0;padding-left:18px;max-height:130px;overflow:auto}
    #autochat .ac-oc li{margin:2px 0}
    #autochat [hidden]{display:none !important}
    #autochat .ac-bts{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
    #autochat.min{width:auto;border-radius:999px;cursor:pointer}
    #autochat.min .ac-corpo,#autochat.min .ac-tit{display:none}
    #autochat .ac-mini{display:none;font-weight:700;font-variant-numeric:tabular-nums}
    #autochat.min .ac-mini{display:inline}
    #autochat-pilula{position:fixed;left:16px;bottom:16px;z-index:999998;display:flex;align-items:center;gap:6px;background:#0f1115;color:#e7f5e4;
      border:1px solid #2a3140;border-radius:999px;padding:6px 8px 6px 12px;font:12px system-ui,-apple-system,Segoe UI,Roboto,sans-serif;box-shadow:0 8px 20px rgba(0,0,0,.35)}
    #autochat-pilula button{font:inherit;cursor:pointer;border-radius:999px;border:1px solid #53fc18;background:transparent;color:#53fc18;padding:4px 10px}
    #autochat-pilula .x{border-color:#2a3140;color:#a7b0c0;padding:4px 8px}`;
  document.head.appendChild(css);

  // ======================= UM CANAL =======================
  function iniciarCanal(canal) {
    const regra = regraDe(canal);
    const LIMITE_PAUSA_MS = tempo(regra.janela * 60000, "limiteMs"), ALERTA_PAUSA_MS = tempo((regra.janela - 3) * 60000, "alertaMs");
    // Prazo: a próxima mensagem sai no máximo 2,5 min antes de completar a janela desde a última que APARECEU no chat
    // (folga para o Chrome atrasar o relógio de abas em segundo plano e para uma tentativa extra)
    const MARGEM_MS = tempo(150000, "margemMs");
    let parado = false, timer = null, tick = null, minuto = null, vigia = null, liderTimer = null;
    let proximo = 0, status = "carregando", checagensOff = 0, copiaFora = "", baseFora = null, semCampo = 0, aoVivoDesde = 0;
    let enviando = false, falhasSeguidas = 0, ultimoTexto = "", pulsoLocal = Date.now();
    let bloqueadoAte = 0;
    // 4.8: o que travou o envio (para o aviso) e quando VOCÊ apertou uma tecla de verdade
    // (as teclas do script não são "isTrusted"; texto parado no campo sem você digitar = sobra, não é você)
    let ultimoMotivo = "", ultimaTeclaSua = 0, digitandoDesde = 0, avisouTravado = 0;
    document.addEventListener("keydown", (e) => { if (e.isTrusted) ultimaTeclaSua = Date.now(); }, true);
    const voceDigitando = () => Date.now() - ultimaTeclaSua < tempo(60000, "teclaSuaMs");
    let mudoDesde = 0;
    // O Chrome (Economia de memória) "dorme" abas paradas: enquanto isso o script não roda e perde pontos.
    // Quando a aba volta, document.wasDiscarded é true; o pulso de cada minuto diz quanto tempo ficou parada.
    const pulsoAnterior = ler(`pulso:${canal}`, 0);
    const descartada = T.descartada ?? !!document.wasDiscarded;
    const minParada = pulsoAnterior ? Math.round((Date.now() - pulsoAnterior) / 60000) : 0;
    const recentes = ler(`recentes:${canal}`, []);
    const emotesLigados = () => ler("emotesLig", false);   // desligado por padrão: o emote inline pode travar o envio na Kick
    const pausado = () => ler(`pausado:${canal}`, false);
    const idiomaEscolhido = () => ler(`idioma:${canal}`, "auto");

    // ---------- painel ----------
    const painel = document.createElement("div");
    painel.id = "autochat";
    painel.innerHTML = `
      <div class="ac-cab"><span class="ac-pont"></span><span class="ac-tit">🤖 Auto-chat · <span class="ac-canal"></span> <span class="ac-ver"></span></span><span class="ac-mini"></span>
        <button type="button" class="ac-ico" data-a="min" title="Minimizar">–</button></div>
      <div class="ac-corpo">
        <div class="ac-st"></div>
        <div class="ac-num ac-hoje"><span>Hoje: <b class="ac-msgs">0</b> msg</span><span>Valendo: <b class="ac-min">0h00</b></span><span>≈ <b class="ac-pts">0</b><span class="ac-poss"></span> <span class="ac-un">pts</span></span></div>
        <div class="ac-num ac-live" hidden><span><span class="ac-lrot">Esta live</span>: <b class="ac-lmsgs">0</b> msg</span><span>Valendo: <b class="ac-lmin">0h00</b></span><span>≈ <b class="ac-lpts">0</b> <span class="ac-lun">pts</span></span><span class="ac-ldesde"></span></div>
        <div class="ac-ult"></div>
        <div class="ac-log"></div>
        <div class="ac-alerta" data-al="antiga" hidden></div>
        <div class="ac-alerta" data-al="fora" hidden></div>
        <div class="ac-alerta" data-al="campo" hidden>⚠ Não achei o campo do chat: confira se você está logado na Kick e com o chat aberto.</div>
        <div class="ac-alerta" data-al="descartada" hidden></div>
        <div class="ac-alerta" data-al="mudo" hidden><button type="button" class="ac-x" data-a="fecharMudo" title="Não avisar de novo">✕</button>🔇 A live está no mudo: em segundo plano o Chrome pode congelar a aba e você perde pontos. Deixe o volume baixinho (1%) em vez do mudo.</div>
        <details class="ac-oc" hidden><summary>⚠ Ocorrências hoje: <b class="ac-noc">0</b></summary><ol class="ac-loc"></ol></details>
        <div class="ac-bts">
          <button type="button" data-a="pausa"></button>
          <button type="button" data-a="agora">✉ Enviar agora</button>
          <button type="button" data-a="idioma" title="Idioma das frases (Auto escolhe pelo chat)"></button>
          <button type="button" data-a="emotes" title="Mandar junto um emote do chat deste canal"></button>
          <button type="button" data-a="avisos" hidden>🔔 Avisos</button>
          <button type="button" data-a="painel" title="Mandar os números para o Meu painel (aamcell.com.br/painel)"></button>
          <button type="button" data-a="zerar" title="Começar a contagem da live do zero e limpar as ocorrências (o total do painel não muda)">🧹 Zerar</button>
          <button type="button" data-a="desativar" title="Parar de mandar mensagens neste canal">Desativar aqui</button>
        </div>
      </div>`;
    const $ = (s) => painel.querySelector(s);
    $(".ac-canal").textContent = canal;
    $(".ac-ver").textContent = "v" + VERSAO;
    if (descartada) {
      const al = $('[data-al="descartada"]');
      const quanto = minParada >= 2 && minParada <= 720 ? ` (ficou ${minParada} min parada)` : "";
      al.innerHTML = `<button type="button" class="ac-x" data-a="fecharDesc" title="Fechar">✕</button>⚠ O Chrome tinha "dormido" esta aba para economizar memória${quanto}: nesse tempo não sai mensagem e perde pontos. Para evitar: Chrome → Configurações → Desempenho → Sempre manter estes sites ativos → Adicionar → kick.com`;
      al.hidden = false;
      registrar(canal, `o Chrome "dormiu" a aba${quanto} (Economia de memória)`);
    }
    $('[data-al="antiga"]').textContent = `⚠ Tem uma versão ANTIGA do auto-chat nesta página (ela manda mensagem até com a live offline; eu bloqueio quando consigo). Apague-a no Tampermonkey → Painel de opções e deixe só a ${VERSAO}.`;
    document.body.appendChild(painel);
    if (ler("minimizado", false)) painel.classList.add("min");
    const log = (t) => { $(".ac-log").textContent = t; console.log(`[auto-chat ${canal}]`, t); };
    avisarCopia = (motivo) => {
      const k = `avisoCopia:${canal}`;
      if (Date.now() - ler(k, 0) < 30 * 60000) return;
      gravar(k, Date.now());
      registrar(canal, `⚠ outra cópia do auto-chat está rodando (${motivo}): no Tampermonkey deixe só uma instalada e ativa`);
      log("⚠ Tem outra cópia do auto-chat mandando mensagens. No Tampermonkey, apague as antigas e deixe só uma.");
    };

    const relogio = () => {
      const s = Math.max(0, Math.round((proximo - Date.now()) / 1000));
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    };
    const atualizarPainel = () => {
      if (parado) return;
      const st = pausado() ? "pausado" : status;
      painel.dataset.st = st;
      const textos = { carregando: "Conferindo se a live está no ar…", aovivo: Date.now() < bloqueadoAte ? `⏳ Em timeout · volta em ${relogio()}` : enviando ? "🔴 Ao vivo · conferindo…" : `🔴 Ao vivo · próxima em ${relogio()}${euSouLider(canal) ? "" : " · outra aba contando"}`, offline: `Live offline · confere de novo em ${relogio()}`, pausado: "⏸ Pausado (não manda nada)" };
      $(".ac-st").textContent = textos[st] || st;
      $(".ac-mini").textContent = st === "pausado" ? "⏸" : st === "aovivo" ? relogio() : "off";
      const e = estatHoje(canal);
      $(".ac-msgs").textContent = e.msgs || 0;
      const minValidos = minutosValidosHoje(canal, e);   // 4.3: mostra o que vale, não o contador cru (que podia estar multiplicado)
      $(".ac-min").textContent = `${Math.floor(minValidos / 60)}h${String(minValidos % 60).padStart(2, "0")}`;
      const pts = Math.floor(minValidos / regra.janela) * regra.pontos;
      const possiveis = Math.min(Math.floor(((e.aoVivo || 0) + (e.parado || 0)) / regra.janela) * regra.pontos, Math.floor(minutosDiaAteAgora() / regra.janela) * regra.pontos);   // se nada tivesse falhado
      $(".ac-pts").textContent = pts;
      $(".ac-poss").textContent = possiveis > pts ? ` de ${possiveis}` : "";
      $(".ac-un").textContent = regra.unidade;
      // 4.6: a live inteira (passa da meia-noite; zera depois de 1h sem mensagem)
      const sl = sessaoLive(canal);
      const temLive = !!sl;
      $(".ac-live").hidden = !temLive;
      $(".ac-hoje").hidden = temLive;   // 4.7.1: com a live (ou zerada) mostra só a live; o "hoje" fica só para o total do painel
      if (temLive) {
        $(".ac-lrot").textContent = sl.acabou ? "Última live" : "Esta live";
        $(".ac-lmin").textContent = `${Math.floor(sl.minutos / 60)}h${String(sl.minutos % 60).padStart(2, "0")}`;
        $(".ac-lpts").textContent = sl.pts; $(".ac-lmsgs").textContent = sl.msgs; $(".ac-lun").textContent = regra.unidade;
        $(".ac-ldesde").textContent = sl.zerada ? "zerada" : `desde ${hhmm(sl.inicio)}`;
      }
      // tempo desde a última mensagem enviada: passar da janela da regra com a live no ar perde os pontos
      const ult = ler(`ultimo:${canal}`, 0);
      const risco = st === "aovivo" && Date.now() - Math.max(ult, aoVivoDesde) > ALERTA_PAUSA_MS;   // conta a partir do início da live
      const ultEl = $(".ac-ult");
      ultEl.textContent = (ult ? `Última mensagem: há ${haTempo(Date.now() - ult)}` : "Última mensagem: —") + (risco ? ` ⚠ perto de ${regra.janela} min sem escrever (a pausa não conta)` : "");
      ultEl.classList.toggle("risco", risco);
      $('[data-a="pausa"]').textContent = pausado() ? "▶ Retomar" : "⏸ Pausar";
      const pOk = ler("painelOk", 0);
      $('[data-a="painel"]').hidden = typeof GM_xmlhttpRequest === "undefined";
      $('[data-a="painel"]').textContent = !ler("painelChave", "") ? "🔗 Painel" : pOk > 0 && Date.now() - pOk < 5 * 60000 ? "🔗 Painel ✓" : pOk < 0 ? "🔗 Painel ⚠" : "🔗 Painel";
      const id = idiomaEscolhido();
      $('[data-a="idioma"]').textContent = id === "auto" ? "🌐 Auto" : id === "es" ? "🌐 ES" : "🌐 PT";
      const nEmotes = fonteEmotes().length;
      $('[data-a="emotes"]').textContent = !emotesLigados() ? "😶 Sem emote" : nEmotes ? `😃 Emotes (${nEmotes})` : "😃 Emotes (configure os seus)";
      $('[data-al="antiga"]').hidden = !(copiaAntiga || painelAntigoNaTela());
      const fora = $('[data-al="fora"]');
      if (copiaFora) { fora.hidden = false; fora.textContent = `⚠ Uma cópia ANTIGA do auto-chat mandou "${copiaFora}" de OUTRA aba, navegador ou aparelho (não foi esta). No Chrome: Ctrl+Shift+A, digite "kick" e feche as outras abas da Kick.`; }
      $('[data-al="campo"]').hidden = semCampo < 3;
      $('[data-a="avisos"]').hidden = !window.Notification || Notification.permission === "granted";
      const mudoAgora = st === "aovivo" && videoMudo();
      mudoDesde = mudoAgora ? (mudoDesde || Date.now()) : 0;
      $('[data-al="mudo"]').hidden = !(mudoDesde && Date.now() - mudoDesde > tempo(4000, "mudoMs") && !ler("mudoOk", false));
      const oc = ocorrHoje(canal), det = $(".ac-oc");
      det.hidden = !oc.length;
      $(".ac-noc").textContent = oc.length;
      const chave = oc.length ? oc.length + oc[oc.length - 1].h + oc[oc.length - 1].t : "";
      if (det.dataset.k !== chave) {
        det.dataset.k = chave;
        const ol = $(".ac-loc"); ol.textContent = "";
        oc.slice(-8).reverse().forEach(o => { const li = document.createElement("li"); li.textContent = `${o.h} — ${o.t}`; ol.appendChild(li); });
      }
    };

    // ---------- escolher e enviar a frase ----------
    // lê os emotes que aparecem no chat deste canal (pela imagem: id em files.kick.com/emotes/ID e o nome no alt)
    // só emotes que são SEUS: a lista do código, ou uma salva no localStorage (autochat:emotesMeus). Nunca pega do chat.
    const fonteEmotes = () => { const l = ler("emotesMeus", null); return (Array.isArray(l) && l.length) ? l.filter(e => /^(\d+:[A-Za-z0-9_]{1,40}|:[A-Za-z0-9_]{1,60}:)$/.test(e)) : EMOTES_MANUAIS; };
    const umEmote = () => {
      const f = fonteEmotes(); if (!f.length) return "";
      const ult = ler(`ultimoEmote:${canal}`, "");
      let opc = f.filter(e => e !== ult); if (!opc.length) opc = f;   // não repete o emote anterior
      const esc = String(opc[Math.floor(Math.random() * opc.length)]).trim();
      let codigo = "";
      if (/^:[A-Za-z0-9_]{1,60}:$/.test(esc)) codigo = esc;                      // atalho de coleção da Kick, ex.: :collectiblesGoldenCLAP:
      else { const [id, nome] = esc.split(":"); if (/^\d+$/.test(id) && nome) codigo = `[emote:${id}:${nome}]`; }
      if (!codigo) return "";
      gravar(`ultimoEmote:${canal}`, esc);
      return " " + codigo;
    };
    let semEmoteAgora = false;   // depois de uma falha, a próxima vai sem emote (o emote pode estar travando o envio)
    const escolherFrase = (clima, idioma) => {
      const lista = FRASES[idioma][clima] || FRASES[idioma].neutro;
      const ultima = ler(`ultimaFrase:${canal}`, "");
      // NUNCA repete a última (a Kick bloqueia mensagem igual seguida) e evita as últimas ~12 para variar bastante
      let livres = lista.filter(f => f !== ultima && !recentes.includes(f));
      if (!livres.length) livres = lista.filter(f => f !== ultima);
      if (!livres.length) livres = lista;
      const f = livres[Math.floor(Math.random() * livres.length)];
      recentes.push(f); while (recentes.length > Math.min(12, Math.max(1, lista.length - 1))) recentes.shift();
      gravar(`recentes:${canal}`, recentes);
      gravar(`ultimaFrase:${canal}`, f);
      let extra = "";
      if (!semEmoteAgora && emotesLigados() && fonteEmotes().length && Math.random() < 0.55) extra = umEmote();   // emote do canal (sem repetir o anterior)
      else if (Math.random() < 0.3) extra = " " + EMOJIS[clima][Math.floor(Math.random() * EMOJIS[clima].length)];
      return { frase: f, msg: f + extra, teveEmote: /\[emote:/.test(extra) };
    };
    const esperar = (ms) => new Promise(r => setTimeout(r, ms));
    const ultimoOk = () => Math.max(ler(`ultimo:${canal}`, 0), aoVivoDesde);
    // frase nossa que ficou no campo (a Kick não aceitou): pode limpar, não é você digitando
    // leftover nosso que ficou no campo: só a frase que acabamos de tentar, ou uma de versão antiga (nunca texto do usuário)
    const ehNosso = (t) => !!t && (t === ultimoTexto || FRASES_ANTIGAS.has(t) || !!pareceNosso(t));
    // 4.9.4: texto do campo normalizado (sem espaços repetidos nem caracteres invisíveis do editor da Kick)
    const normal = (t) => String(t || "").replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\s+/g, " ").trim();
    // 4.9.4: o campo tem EXATAMENTE uma frase nossa (+ no máximo um emoji/emote curto)? Devolve a frase.
    const pareceNosso = (t) => {
      const n = normal(t); if (!n) return "";
      for (const lingua of Object.values(FRASES)) for (const lista of Object.values(lingua)) for (const f of lista)
        if (n === f || (n.startsWith(f + " ") && n.length - f.length <= 5)) return f;
      for (const f of FRASES_ANTIGAS) if (n === f) return f;
      return "";
    };
    const limparCampo = () => {
      const inp = acharInput(); if (!inp) return;
      inp.focus();
      // 4.9.3: seleciona o conteúdo DO CAMPO (o selectAll da página às vezes não pega o campo e nada era apagado)
      const selCampo = () => { try { const sel = window.getSelection(), rg = document.createRange(); rg.selectNodeContents(inp); sel.removeAllRanges(); sel.addRange(rg); } catch (e) {} };
      selCampo();
      try { document.execCommand("delete", false, null); } catch (e) {}
      if ((inp.textContent || "").trim()) { try { document.execCommand("selectAll", false, null); document.execCommand("delete", false, null); } catch (e) {} }
      if ((inp.textContent || "").trim() || inp.querySelector("img, [data-emote-id], .emote")) {   // sobrou (ex.: chip de emote): limpa na marra
        try { inp.innerHTML = ""; } catch (e) {}
        try { inp.textContent = ""; } catch (e) {}
        try { inp.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" })); } catch (e) {}
      }
    };
    // Recarrega a página quando o chat trava (campo sumiu ou mensagens seguidas não aparecem). No máximo 1 vez a cada 15 min.
    const recarregar = (motivo) => {
      if (Date.now() - ler(`recarga:${canal}`, 0) < tempo(15 * 60000, "recargaGuardaMs")) { log(`⚠ ${motivo} (já recarreguei há pouco)`); return false; }
      const t = (acharInput()?.textContent || "").trim();
      if (t && !ehNosso(t) && voceDigitando()) return false;   // você está digitando: não recarrega
      gravar(`recarga:${canal}`, Date.now());
      registrar(canal, `recarreguei a página: ${motivo}`);
      if (T.semRecarregar) { W.__autoChatRecarregou = motivo; return true; }
      location.reload();
      return true;
    };
    // Meu painel (aamcell.com.br/painel): manda os números do dia a cada minuto e depois de cada envio.
    // Só funciona no Tampermonkey (precisa do GM_xmlhttpRequest) e com o código colado no botão "Painel".
    const relatar = () => {
      const chave = ler("painelChave", "");
      if (!chave || typeof GM_xmlhttpRequest === "undefined") return;
      const e = estatHoje(canal);
      const minutos = minutosValidosHoje(canal, e);   // 4.3: manda o que vale, não o contador cru
      const tetoMin = minutosDiaAteAgora();
      const dados = {
        canal, data: hoje(), status: pausado() ? "pausado" : status, msgs: e.msgs || 0, minutos,
        pts: Math.floor(minutos / regra.janela) * regra.pontos,
        possiveis: Math.min(Math.floor(((e.aoVivo || 0) + (e.parado || 0)) / regra.janela) * regra.pontos, Math.floor(tetoMin / regra.janela) * regra.pontos),
        unidade: regra.unidade, janela: regra.janela, ultimo: ler(`ultimo:${canal}`, 0), proximo, versao: VERSAO,
        ocorrencias: ocorrHoje(canal).slice(-8),
        enviadas: ler(`enviadas:${canal}`, []).slice(-6),   // 4.9.2: últimas mensagens que saíram
        live: sessaoLive(canal)          // 4.6: a live inteira, mesmo passando da meia-noite
      };
      try {
        GM_xmlhttpRequest({ method: "POST", url: "https://www.aamcell.com.br/api/painel/kick/relato", timeout: 15000,
          headers: { "Content-Type": "application/json", "X-Chave": chave }, data: JSON.stringify(dados),
          onload: (r) => { gravar("painelOk", r.status === 200 ? Date.now() : -r.status); },
          onerror: () => gravar("painelOk", -1) });
      } catch (er) {}
    };
    const deuCerto = (msg, idioma, clima, conferida) => {
      const quando = Date.now();
      const anterior = (enviosHoje(canal) || { t: [] }).t.slice(-1)[0];
      anotarEnvio(canal, quando);                     // 4.5: antes de mudar o "ultimo" (a base usa o valor antigo)
      if (anterior && quando - anterior < 60000) avisarCopia("duas mensagens em menos de 1 min");
      somarHoje(canal, "msgs"); gravar(`ultimo:${canal}`, quando);
      setTimeout(relatar, 500);
      falhasSeguidas = 0;
      semEmoteAgora = false;   // enviou: pode voltar a usar emote
      log(`${conferida ? "\u2713 Apareceu no chat" : "Enviado"} [${idioma} \u00b7 ${clima}]: "${msg}"`);
      // 4.9.2: guarda as últimas mensagens enviadas (vão pro painel, para ver o que saiu se der timeout)
      const env = ler(`enviadas:${canal}`, []); env.push({ h: hhmm(quando), t: String(msg).slice(0, 80), ok: !!conferida });
      gravar(`enviadas:${canal}`, env.slice(-6));
      atualizarPainel();
    };
    const tratarBloqueio = (bloq) => {
      const base = bloq.seg ? bloq.seg * 1000 : tempo(60000, "timeoutPadraoMs");
      const ms = Math.max(tempo(5000, "timeoutMinMs"), base) + tempo(4000, "timeoutMargemMs");
      const agora = Date.now();
      if (agora > bloqueadoAte) registrar(canal, bloq.tipo === "lento"
        ? `chat em modo lento${bloq.seg ? ` (${bloq.seg}s)` : ""}: esperando pra mandar`
        : `você levou timeout${bloq.seg ? ` de ${bloq.seg}s` : ""} na Kick: esperando pra voltar`);
      bloqueadoAte = agora + ms;
      falhasSeguidas = 0;                            // timeout/modo lento não é "não aceitou": não recarrega
      log(`${bloq.tipo === "lento" ? "⏳ Modo lento" : "⏳ Em timeout"}: volto em ${Math.round(ms / 1000)}s`);
      return ms;
    };
    const deuErrado = (motivo) => {
      falhasSeguidas++;
      somarHoje(canal, "falhas");
      registrar(canal, motivo);
      const espera = falhasSeguidas >= 3 ? tempo(120000, "retryLongoMs") : tempo(40000, "retryMs");
      log(`\u26a0 ${motivo}: tento de novo em ${Math.round(espera / 1000)}s`);
      if (falhasSeguidas >= 3) recarregar(`${falhasSeguidas} tentativas seguidas sem conseguir enviar`);
      return espera;
    };
    // Escreve a frase e aperta Enter. O sinal CONFIÁVEL de que a Kick aceitou é o CAMPO ESVAZIAR.
    // A conferência no chat é só para o rótulo "\u2713 Apareceu" — nunca trata "não achei no chat" como falha:
    // em live cheia o chat voa e a frase some antes da conferência, e tratar como falha gerava spam e recarga à toa.
    // trava anti-spam: duas mensagens ENVIADAS nunca saem a menos de PISO uma da outra (bem abaixo dos 6–10 min normais;
    // é só um limite de segurança para nenhum caso de erro virar enxurrada). O botão "Enviar agora" não passa por aqui.
    const PISO_MS = tempo(60000, "pisoMs");
    const enviar = async (manual) => {
      if (parado || enviando) return { r: "ocupado" };
      if (slugAtual() !== canal) { log("Você saiu deste canal: não mandei nada."); return { r: "fora" }; }   // trocou de canal na mesma aba
      if (!manual && !tentarLider(canal)) { ultimoMotivo = "outra aba está mandando"; } else ultimoMotivo = "";
      if (!manual && !tentarLider(canal)) return { r: "semlider", espera: tempo(30000, "semLiderMs") };   // 4.3: só o líder manda sozinho (o botão "Enviar agora" passa)
      if (!manual) {
        const desde = Date.now() - ler(`ultimo:${canal}`, 0);
        if (desde < PISO_MS) return { r: "cedo", espera: PISO_MS - desde + 1000 };   // mandou há pouco: segura
      }
      const input = acharInput();
      if (!input) {
        semCampo++; ultimoMotivo = "não achei o campo do chat"; log("Não achei o campo do chat.");
        if (semCampo >= 3) recarregar("o campo do chat sumiu");
        return { r: "semcampo", espera: tempo(40000, "retryMs") };
      }
      semCampo = 0;
      const noCampo = (input.textContent || "").trim();
      if (noCampo) {
        // 4.8: antes esperava "você digitando" para sempre quando sobrava texto no campo (ex.: frase com emote
        // depois de um timeout) — foi o que travou a live de 05→06/12 das 05:15 às 09:38. Agora: se você não
        // apertou nenhuma tecla no último minuto, o texto é sobra: limpa e manda.
        if (!ehNosso(noCampo) && voceDigitando()) {
          if (!digitandoDesde) digitandoDesde = Date.now();
          ultimoMotivo = "você está digitando no chat";
          log("Você está digitando: tento de novo em 30s"); return { r: "digitando", espera: tempo(30000, "digitandoMs") };
        }
        if (!ehNosso(noCampo)) { registrar(canal, `tinha texto parado no campo do chat ("${noCampo.slice(0, 40)}"): troquei pela frase nova`); limparCampo(); }
        digitandoDesde = 0;   // 4.9.4: sobra nossa não é apagada antes: a frase nova SUBSTITUI (selectAll + insertText)
      }
      const bloq0 = infoBloqueio();
      if (bloq0) { ultimoMotivo = bloq0.tipo === "lento" ? "chat em modo lento" : "timeout / chat bloqueado"; return { r: "bloqueio", espera: tratarBloqueio(bloq0) }; }
      enviando = true;
      try {
        const txt = textoDoChat();
        let clima = "neutro", idioma = idiomaEscolhido();
        try { clima = climaDoChat(txt); } catch (e) {}
        if (idioma === "auto") { try { idioma = idiomaDoChat(txt); } catch (e) { idioma = "pt"; } }
        const { frase, msg, teveEmote } = escolherFrase(clima, idioma);
        ultimoTexto = msg;
        const antes = contarNoChat(frase);
        const campo = acharInput() || input;
        // 4.9.4: volta ao jeito que funcionou por dias na 4.9.1 — foca, "selecionar tudo" e digita por cima:
        // a frase nova SUBSTITUI o que estiver no campo. (A 4.9.2/4.9.3 apagava antes e selecionava com Range;
        // o editor da Kick ignorava isso e a frase velha ficava presa: a live de 12/12 18:30 não mandou nada.)
        // Depois confere: o campo tem que ter UMA frase nossa só (nunca duas grudadas). Tenta 2 vezes.
        let noCampo = "", certo = false, fraseFinal = frase;
        for (let tent = 0; tent < 2 && !certo; tent++) {
          const c = acharInput() || campo;
          c.focus();
          try { document.execCommand("selectAll", false, null); } catch (e) {}
          document.execCommand("insertText", false, msg);
          // o editor da Kick redesenha o campo DEPOIS (às vezes ele fica vazio por um instante): espera até 2 s
          const bate = (t) => t === normal(msg) || (t.startsWith(frase) && t.length <= msg.length + 4);
          for (let k = 0; k < 10; k++) { await esperar(200); noCampo = normal((acharInput() || c).textContent); if (bate(noCampo)) break; }
          if (bate(noCampo)) certo = true;
          else { const f = pareceNosso(noCampo); if (f) { certo = true; fraseFinal = f; ultimoTexto = noCampo; } }   // ficou uma frase nossa inteira: manda ela
        }
        if (!certo) {
          limparCampo();
          ultimoMotivo = "texto errado no campo";
          registrar(canal, `texto estranho no campo ("${noCampo.slice(0, 40)}"): não mandei`);
          return { r: "falhou", espera: deuErrado("texto errado no campo: não mandei") };
        }
        if (fraseFinal !== frase) registrar(canal, `o campo ficou com a frase anterior ("${noCampo.slice(0, 40)}"): mandei ela`);
        const vazio = () => !(acharInput()?.textContent || "").trim();
        const tecla = (el, key, code, keyCode) => ["keydown", "keypress", "keyup"].forEach(t =>
          el.dispatchEvent(new KeyboardEvent(t, { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true })));
        const apertarEnter = el => { tecla(el, "Escape", "Escape", 27); tecla(el, "Enter", "Enter", 13); };   // Esc fecha o menu de emote que engole o Enter
        const tentativas = [
          () => apertarEnter(acharInput() || campo),
          () => { const b = acharBotao(); if (b) b.click(); },
          () => { const b = acharBotao(); if (b) ["pointerdown", "mousedown", "pointerup", "mouseup", "click"].forEach(t => b.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }))); },
          () => { (acharInput() || campo).closest("form")?.requestSubmit?.(); }
        ];
        await esperar(tempo(400, "digitarMs"));
        for (let i = 0; i < tentativas.length && !vazio() && !parado; i++) {
          try { tentativas[i](); } catch (e) {}
          await esperar(tempo(2500, "tentativaMs"));
        }
        if (parado) return { r: "parado" };
        if (!vazio()) {
          limparCampo();                                    // não deixa a frase parada no campo (tira até o chip de emote)
          const bloq = infoBloqueio();
          if (bloq) return { r: "bloqueio", espera: tratarBloqueio(bloq) };
          if (teveEmote) semEmoteAgora = true;              // tinha emote: a próxima tenta sem emote (o emote pode estar travando)
          return { r: "falhou", espera: deuErrado("a Kick não aceitou a mensagem (modo lento, chat restrito ou sem conexão?)") };
        }
        // campo esvaziou = a Kick aceitou. Confere no chat só para o rótulo (bônus); ausência NÃO é falha.
        let apareceu = false;
        const ate = Date.now() + tempo(8000, "confirmarMs");
        do {
          if (contarNoChat(frase) > antes) { apareceu = true; break; }
          await esperar(tempo(500, "conferirPassoMs"));
        } while (Date.now() < ate && !parado);
        if (parado) return { r: "parado" };
        deuCerto(msg, idioma, clima, apareceu);
        return { r: "ok" };
      } finally { enviando = false; }
    };
    // Próxima mensagem: sorteio do intervalo do canal, mas nunca depois do prazo
    const proximaNormal = () => {
      const sorteio = tempo((regra.intervalo[0] + Math.random() * regra.intervalo[1]) * 60000, "intervaloMs");
      const prazo = ultimoOk() + LIMITE_PAUSA_MS - MARGEM_MS - Date.now();
      return prazo < sorteio ? Math.max(tempo(20000, "minimoMs"), prazo) : sorteio;
    };
    const depoisDeEnviar = (res) => {
      if (parado || !res || ["ocupado", "parado", "fora"].includes(res.r)) return;
      agendar(res.r === "ok" || res.r === "semconferir" ? proximaNormal() : res.espera || tempo(40000, "retryMs"));
    };

    // ---------- ciclo: live no ar? manda e agenda a próxima ----------
    const chaveOff = `off:${canal}`;
    const avisar = (t) => {
      try { if (window.Notification && Notification.permission === "granted") new Notification(t); } catch (e) {}
      const titulo = document.title; let n = 0;
      const pisca = setInterval(() => { document.title = n++ % 2 ? titulo : "🔴 AO VIVO!"; if (n > 20) { clearInterval(pisca); document.title = titulo; } }, 1000);
    };
    const agendar = (ms) => { clearTimeout(timer); proximo = Date.now() + ms; timer = setTimeout(ciclo, ms); };
    const ciclo = async () => {
      if (parado) return;
      if (pausado()) { status = "pausado"; agendar(tempo(30000, "pausaMs")); return; }
      const aoVivo = await estaAoVivo(canal);
      if (parado) return;
      if (!aoVivo) {
        status = "offline"; gravar(chaveOff, true); checagensOff++;
        // a página do canal nem sempre se atualiza sozinha: recarrega a cada 5 checagens offline
        if (checagensOff >= 5 && !T.semRecarregar) { location.reload(); return; }
        log("Live offline: esperando começar.");
        // 4.9: sinal de vida a cada 10 min mesmo offline — o painel sabe que tem um navegador pronto esperando a live
        if (Date.now() - ler(`sinalOff:${canal}`, 0) > tempo(10 * 60000, "sinalOffMs") && tentarLider(canal)) {
          gravar(`sinalOff:${canal}`, Date.now()); relatar();
        }
        agendar(tempo(60000, "offlineMs"));
        return;
      }
      if (ler(chaveOff, false)) { gravar(chaveOff, false); avisar(`${canal} abriu a live! Auto-chat ligado.`); }
      if (status !== "aovivo") aoVivoDesde = Date.now();
      status = "aovivo"; checagensOff = 0;
      agendar(tempo(60000, "seguroMs"));             // se o envio travar, o ciclo volta sozinho
      depoisDeEnviar(await enviar());
    };

    // ---------- cópia antiga fora desta aba: percebe pelo chat ----------
    const vigiarFora = () => {
      if (parado || !acharInput()) return;
      let n = 0, ultima = "";
      for (const linha of textoDoChat().split("\n")) {
        const l = linha.trim();
        for (const f of FRASES_ANTIGAS) if (l === f || l.endsWith(": " + f) || l.endsWith(":" + f)) { n++; ultima = f; }
      }
      if (baseFora !== null && n > baseFora) { copiaFora = ultima; console.warn("[auto-chat] cópia antiga em outra aba/navegador mandou:", ultima); }
      baseFora = n;
    };

    // ---------- botões ----------
    painel.addEventListener("click", (e) => {
      const a = e.target.closest("[data-a]")?.dataset.a;
      if (!a) { if (painel.classList.contains("min")) { painel.classList.remove("min"); gravar("minimizado", false); } return; }
      e.stopPropagation();
      if (a === "min") { const m = !painel.classList.contains("min"); painel.classList.toggle("min", m); gravar("minimizado", m); }
      if (a === "pausa") { gravar(`pausado:${canal}`, !pausado()); log(pausado() ? "Pausado: não vai mandar nada até você retomar." : "Retomado."); if (!pausado()) agendar(500); }
      if (a === "agora") enviar(true).then(depoisDeEnviar);
      if (a === "idioma") { const ordem = ["auto", "pt", "es"]; gravar(`idioma:${canal}`, ordem[(ordem.indexOf(idiomaEscolhido()) + 1) % 3]); }
      if (a === "emotes") { gravar("emotesLig", !emotesLigados()); log(emotesLigados() ? "Emotes do chat: ligados" : "Emotes do chat: desligados"); }
      if (a === "avisos" && window.Notification) Notification.requestPermission().then(atualizarPainel);
      if (a === "painel") {
        if (typeof GM_xmlhttpRequest === "undefined") { log("O Meu painel só funciona com o auto-chat instalado pelo Tampermonkey."); return; }
        const cod = prompt("Cole o código do Meu painel (aamcell.com.br/painel → Kick → Gerar código).\nDeixe vazio para desconectar.", "");
        if (cod === null) return;
        gravar("painelChave", cod.trim()); gravar("painelOk", 0);
        log(cod.trim() ? "Painel conectado: os números vão a cada minuto." : "Painel desconectado.");
        relatar();
      }
      if (a === "zerar") {
        if (!confirm("Zerar a contagem da live e limpar as ocorrências?\n\nO total de peixes no painel não muda.")) return;
        gravar(`corte:${canal}`, Date.now()); gravar(`ocorr:${canal}:${hoje()}`, []);
        log("🧹 Zerado: a live conta do zero a partir de agora."); relatar(); atualizarPainel(); return;
      }
      if (a === "desativar") { gravar("canais", canaisAtivos().filter(c => c !== canal)); rotear(true); return; }
      if (a === "fecharDesc") { $('[data-al="descartada"]').hidden = true; return; }
      if (a === "fecharMudo") gravar("mudoOk", true);
      atualizarPainel();
    });

    // voltou de segundo plano / de congelada: se já passou da hora, manda agora
    const aoVoltar = () => { if (!parado && status === "aovivo" && !enviando && Date.now() > proximo) agendar(0); };
    document.addEventListener("visibilitychange", aoVoltar);
    document.addEventListener("resume", aoVoltar);
    const encerrar = () => {
      parado = true;
      clearTimeout(timer); clearInterval(tick); clearInterval(minuto); clearInterval(vigia); clearInterval(liderTimer);
      document.removeEventListener("visibilitychange", aoVoltar);
      document.removeEventListener("resume", aoVoltar);
      painel.remove();
    };
    tick = setInterval(atualizarPainel, 1000);
    // 4.3: o líder renova o pulso a cada 5 s (o tick de 1 min pode atrasar
    // numa aba em segundo plano) — só enquanto pode contar; pausado ou
    // offline, o pulso expira e outra aba assume.
    liderTimer = setInterval(() => { if (status === "aovivo" && !pausado() && slugAtual() === canal && euSouLider(canal)) gravar(`lider:${canal}`, { id: MEU_ID, ate: Date.now() }); }, 5000);
    tentarLider(canal);   // assume a liderança já no início, se estiver livre
    // minutos com a live no ar e o script ligado (para estimar os pontos do dia pela regra do canal)
    gravar(`pulso:${canal}`, Date.now());
    minuto = setInterval(() => {
      if (parado) return;
      const agora = Date.now(), lacuna = agora - pulsoLocal;
      pulsoLocal = agora;
      // 4.3: SÓ O LÍDER conta, registra e relata. Antes, cada aba/cópia
      // somava 1 min por minuto no mesmo contador do dia (2 abas = 2x).
      const possoContar = status === "aovivo" && !pausado() && slugAtual() === canal;
      const lider = possoContar && tentarLider(canal);
      if (!lider) return;
      gravar(`pulso:${canal}`, agora);                  // "estou rodando" (para medir quanto tempo a aba ficou parada)
      relatar();
      // o minuto atrasou muito: o Chrome congelou a aba ou o computador suspendeu (nesse tempo nada roda)
      if (lacuna > tempo(3 * 60000, "lacunaMs")) {
        const min = Math.round(lacuna / 60000);
        registrar(canal, `a aba ficou parada ${min} min (${hhmm(agora - lacuna)}–${hhmm(agora)}): Chrome congelou a aba ou o computador suspendeu`);
        somarHoje(canal, "parado", min);
      }
      somarHoje(canal, "aoVivo");                       // tempo de live com o script ligado (para "≈ X de Y")
      const ult = ler(`ultimo:${canal}`, 0);
      if (ult && agora - ult <= LIMITE_PAUSA_MS) somarHoje(canal, "minutos");
      // 4.5: mensagem que esta cópia não mandou (uma cópia antiga ainda instalada): conta o horário
      // (a mensagem saiu de verdade no chat) e avisa para apagar a cópia
      const env45 = enviosHoje(canal), ultAnotado = env45 ? env45.t.slice(-1)[0] : 0;
      if (env45 && ult && ult > (ultAnotado || 0) + 5000) { anotarEnvio(canal, ult); avisarCopia("mensagem enviada por outra cópia"); }
      // 4.3: cura o contador do dia (pode ter inflado antes da 4.3): nunca
      // mais que o tempo real do dia nem que a janela depois da última msg
      const eHoje = estatHoje(canal);
      const valido = minutosValidosHoje(canal, eHoje);
      if ((eHoje.minutos || 0) > valido) { eHoje.minutos = valido; gravar(`dia:${canal}:${hoje()}`, eHoje); }
      atualizarPainel();
      if (!enviando && agora - proximo > tempo(90000, "atrasoMs")) agendar(0);   // o relógio do envio se perdeu
      // 4.8: vigia — ao vivo e sem conseguir mandar há mais de 20 min (fora de timeout): avisa o motivo e recarrega
      const semMandar = agora - ultimoOk();
      if (!pausado() && agora > bloqueadoAte && semMandar > tempo(20 * 60000, "travadoMs") && agora - avisouTravado > tempo(15 * 60000, "recargaGuardaMs")) {
        avisouTravado = agora;
        registrar(canal, `⚠ ao vivo há ${Math.round(semMandar / 60000)} min sem conseguir mandar${ultimoMotivo ? ` (${ultimoMotivo})` : ""}: recarregando a página`);
        if (!voceDigitando()) { limparCampo(); recarregar("travou sem mandar"); }
      }
    }, tempo(60000, "minutoMs"));
    setTimeout(() => { if (parado) return; vigiarFora(); vigia = setInterval(vigiarFora, 5000); }, tempo(15000, "vigiaMs"));
    log("Carregando…");
    atualizarPainel();
    agendar(tempo(8000, "inicioMs"));                // espera a página montar (faixa OFFLINE etc.)
    return { canal, encerrar, enviar };
  }

  // ======================= ROTEADOR =======================
  // A Kick troca de canal sem recarregar a página: a cada segundo confere o canal aberto.
  let atual = null, pilula = null;
  const tirarPilula = () => { if (pilula) { pilula.remove(); pilula = null; } };
  const mostrarPilula = (canal) => {
    if (pilula && pilula.dataset.canal === canal) return;
    tirarPilula();
    if (ler(`ignorar:${canal}`, false)) return;
    pilula = document.createElement("div");
    pilula.id = "autochat-pilula";
    pilula.dataset.canal = canal;
    pilula.innerHTML = `🤖 <button type="button" class="on">Ativar auto-chat aqui</button><button type="button" class="x" title="Não mostrar neste canal">✕</button>`;
    pilula.querySelector(".on").onclick = () => { gravar("canais", [...new Set([...canaisAtivos(), canal])]); tirarPilula(); rotear(true); };
    pilula.querySelector(".x").onclick = () => { gravar(`ignorar:${canal}`, true); tirarPilula(); };
    document.body.appendChild(pilula);
  };
  function rotear(forcar) {
    const canal = slugAtual();
    if (atual && (atual.canal !== canal || forcar)) { atual.encerrar(); atual = null; }
    if (!canal || !acharInput()) { if (!atual) tirarPilula(); return; }   // não é página de canal (ou o chat ainda não carregou)
    if (canaisAtivos().includes(canal)) { tirarPilula(); if (!atual) atual = iniciarCanal(canal); }
    else if (!atual) mostrarPilula(canal);
  }

  // ======================= CONVIVÊNCIA COM OUTRAS CÓPIAS =======================
  let roteador = null;
  const encerrarTudo = () => { clearInterval(roteador); if (atual) atual.encerrar(); atual = null; tirarPilula(); css.remove(); if (W.__autoChat === eu) delete W.__autoChat; };
  const eu = {
    versao: VERSAO,
    encerrar: encerrarTudo,                          // cópias 3.0+ usam este para trocar de versão
    parar: () => barrarCopiaAntiga(),                // as 2.3/2.4 chamam parar() ao começar: não desligam esta
    stop: () => barrarCopiaAntiga(),                 // as até 2.2 chamam stop() ao começar
    enviar: () => atual && atual.enviar()
  };
  const anterior = W.__autoChat;
  if (anterior) {
    if (typeof anterior.encerrar === "function") anterior.encerrar();
    else { pararAntiga(anterior); barrarCopiaAntiga(); }
  }
  W.__autoChat = eu;
  roteador = setInterval(() => {
    // cópia antiga que começou depois desta: desliga ela e volta a ser a cópia ativa
    if (W.__autoChat !== eu) {
      const outro = W.__autoChat;
      if (outro && typeof outro.encerrar === "function") { encerrarTudo(); return; }   // versão mais nova assumiu
      if (outro) { pararAntiga(outro); barrarCopiaAntiga(); }
      W.__autoChat = eu;
    }
    rotear(false);
  }, tempo(1000, "roteadorMs"));
  rotear(false);
})();
