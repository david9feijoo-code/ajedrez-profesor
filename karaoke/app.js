const $ = id => document.getElementById(id);
const COLORES = ['#ff8163', '#62ccff'];
const jugadores = [null, null];
let cancion = null, player = null, jugando = false, urls = [];
let ajuste = 0; // segundos que se retrasa la letra respecto al audio (por canción)

const limpio = s => String(s).replace(/[<>&"]/g, '');

/* ---------- Conexión de los móviles ---------- */
const sala = Math.random().toString(36).slice(2, 8);
const enlace = new URL('movil.html?sala=' + sala, location.href).href;
const qr = qrcode(0, 'M');
qr.addData(enlace); qr.make();
$('qr').innerHTML = qr.createSvgTag({ scalable: true, margin: 0 });
if (location.protocol !== 'https:')
  $('aviso').textContent = 'Para usar móviles la página tiene que abrirse desde internet (https).';

const peer = new Peer('karaoke-' + sala, window.PEER_OPTS);
peer.on('error', e => $('aviso').textContent = 'Error de conexión: ' + e.type + '. Recarga la página.');
peer.on('connection', con => con.on('open', () => {
  const i = alta(limpio(con.metadata?.nombre || 'Cantante').slice(0, 14));
  if (i < 0) return con.send({ lleno: true });
  con.send({ jugador: i });
  con.on('data', d => medir(i, d));
  con.on('close', () => { jugadores[i] = null; pintarLista(); });
}));

function alta(nombre) {
  const i = jugadores.indexOf(null);
  if (i >= 0) jugadores[i] = { nombre, notas: new Map(), traza: [], tono: null, v: 0 };
  pintarLista();
  return i;
}
function pintarLista() {
  $('lista').innerHTML = jugadores.map((j, i) =>
    `<div class="plaza j${i} ${j ? 'llena' : ''}">${j ? j.nombre : 'Cantante ' + (i + 1) + ', esperando'}</div>`).join('');
  $('microPC').disabled = !jugadores.includes(null);
}
pintarLista();
$('microPC').onclick = async () => {
  let i = -1;
  try {
    await abrirMicro(r => i >= 0 && medir(i, r));
    i = alta('Micro PC');
  } catch (e) { $('error').textContent = 'No puedo usar el micro: ' + e.name; }
};

/* ---------- Formato UltraStar ---------- */
function leerUltraStar(texto) {
  const c = { cab: {}, partes: [[], []] };
  let voces = [0], linea = [], base = 0;
  const cerrar = () => { if (linea.length) for (const v of voces) c.partes[v].push(linea); linea = []; };
  for (const l of texto.split(/\r\n|\n|\r/)) {
    let m;
    if ((m = l.match(/^#(\w+):(.*)/))) c.cab[m[1].toUpperCase()] = m[2].trim();
    else if ((m = l.match(/^([:*FRG])\s*(-?\d+)\s+(\d+)\s+(-?\d+) ?(.*)/)))
      linea.push({ tipo: m[1], ini: base + +m[2], dur: +m[3], tono: +m[4], texto: m[5] });
    else if (l.startsWith('-')) {
      cerrar();
      // En los .txt RELATIVE cada línea cuenta desde el final de la anterior.
      if (/yes/i.test(c.cab.RELATIVE || '')) base += +(l.match(/-?\d+/g)?.pop() || 0);
    }
    else if ((m = l.match(/^P\s*([123])/))) { cerrar(); base = 0; voces = m[1] === '3' ? [0, 1] : [m[1] - 1]; }
    else if (/^E\s*$/.test(l)) break;
  }
  cerrar();
  c.partes = c.partes.filter(p => p.length);
  const num = v => parseFloat(String(v || 0).replace(',', '.')) || 0;
  const bpm = num(c.cab.BPM), gap = num(c.cab.GAP) / 1000;
  if (!bpm || !c.partes.length) throw new Error('no parece una canción UltraStar');
  for (const p of c.partes) p.sort((x, y) => x[0].ini - y[0].ini);
  for (const n of c.partes.flat(2)) {
    n.t0 = gap + n.ini * 15 / bpm;
    n.t1 = n.t0 + n.dur * 15 / bpm;
  }
  c.videogap = num(c.cab.VIDEOGAP);
  c.inicio = Math.min(...c.partes.map(p => p[0][0].t0));
  return c;
}

async function leerTexto(f) {
  const b = await f.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch {
    const t = new TextDecoder('windows-1252').decode(b);
    return /^#ENCODING:\s*CP1250/mi.test(t) ? new TextDecoder('windows-1250').decode(b) : t;
  }
}

/* ---------- Reproductores ---------- */
// c: partitura leída (null = sin .txt: se canta sin puntuar). info: { t, a, sinc, alAjustar }
function abrirJuego(c, info, tipo) {
  cancion = c;
  ajuste = c ? info.sinc || 0 : 0;
  if (c) { c.info = info; pintarPasos($('pasosJuego'), ajuste, cambiarAjuste); }
  for (const j of jugadores) if (j) { j.notas = new Map(); j.traza = []; }
  $('menu').classList.add('oculto');
  $('juego').className = tipo + (!c ? ' libre' : c.partes.length > 1 ? ' duo' : '');
  $('rotulo').innerHTML = '<b></b><span></span>';
  $('rotulo').firstChild.textContent = info.t;
  $('rotulo').lastChild.textContent = info.a;
  $('rotulo').style.opacity = 1;
  $('letra').innerHTML = $('sig').textContent = '';
  versos = [];
  $('mensaje').classList.add('oculto');
  $('escena').innerHTML = '';
  $('escena').style.backgroundImage = '';
  document.activeElement?.blur();
  $('fin').textContent = c ? 'Terminar y puntuar' : 'Terminar';
  jugando = true;
}

function mensaje(texto) {
  $('mensaje').textContent = texto;
  $('mensaje').classList.toggle('oculto', !texto);
}

function ponerArchivos(c, info, audio, video, img) {
  abrirJuego(c, info, 'fondo');
  const url = f => { const u = URL.createObjectURL(f); urls.push(u); return u; };
  const principal = document.createElement(audio ? 'audio' : 'video');
  principal.src = url(audio || video);
  if (img) $('escena').style.backgroundImage = `url(${url(img)})`;
  let fondo = null;
  if (audio && video) {
    fondo = document.createElement('video');
    fondo.src = url(video); fondo.muted = true;
    fondo.onerror = () => { fondo?.remove(); fondo = null; };
    $('escena').append(fondo);
  }
  $('escena').append(principal);
  // Si solo hay vídeo, las notas (medidas sobre el audio) van VIDEOGAP segundos antes.
  const salto = audio || EXT.video.test(c.cab.AUDIO || c.cab.MP3 || '') ? 0 : c.videogap;
  principal.onended = terminar;
  principal.onerror = () => jugando && mensaje('El navegador no puede reproducir este archivo.');
  principal.onplaying = () => mensaje('');
  principal.play().catch(e => e.name === 'NotAllowedError' && mensaje('Pulsa «Pausa» para empezar.'));
  player = {
    tiempo: () => {
      if (fondo && !principal.paused) {
        const t = principal.currentTime + c.videogap;
        if (t >= 0 && Math.abs(fondo.currentTime - t) > 0.3) fondo.currentTime = t;
        if (t >= 0 && fondo.paused) fondo.play().catch(() => {});
      }
      return principal.currentTime - salto;
    },
    activo: () => !principal.paused,
    pausa: () => { if (principal.paused) principal.play().catch(() => {}); else { principal.pause(); fondo?.pause(); } },
    parar: () => { principal.pause(); fondo?.pause(); }
  };
}

function ponerYT(id, c, info) {
  abrirJuego(c, info, 'yt');
  const div = document.createElement('div');
  $('escena').append(div);
  let yt = null, listo = false, parado = false;
  // YouTube solo refresca su reloj unas pocas veces por segundo: entre medias se interpola.
  const reloj = { leido: -1, base: 0, en: 0 };
  const crear = () => {
    if (parado) return;
    yt = new YT.Player(div, {
      width: '100%', height: '100%', videoId: id, playerVars: { autoplay: 1, rel: 0, playsinline: 1 },
      events: {
        onReady: () => listo = true,
        onStateChange: e => e.data === 0 && !parado && terminar(),
        onError: () => mensaje('Este vídeo no se puede ver fuera de YouTube. ' + (c ? 'Termina y cambia el vídeo en «Ajustes».' : 'Termina y prueba otra canción.'))
      }
    });
  };
  player = {
    tiempo: () => {
      if (!listo) return 0;
      const leido = yt.getCurrentTime() || 0, ya = performance.now();
      if (yt.getPlayerState() !== 1) {
        Object.assign(reloj, { leido, base: leido, en: ya });
        return leido;
      }
      const est = reloj.base + (ya - reloj.en) / 1000;
      if (leido !== reloj.leido) {
        reloj.base = Math.abs(est - leido) < 0.25 ? est + (leido - est) * 0.2 : leido;
        reloj.leido = leido; reloj.en = ya;
        return reloj.base;
      }
      return Math.min(est, leido + 0.6);
    },
    activo: () => listo && yt.getPlayerState() === 1,
    pausa: () => listo && (yt.getPlayerState() === 1 ? yt.pauseVideo() : yt.playVideo()),
    parar: () => { parado = true; yt?.destroy?.(); }
  };
  if (window.YT?.Player) return crear();
  window.onYouTubeIframeAPIReady = crear;
  const s = document.createElement('script');
  s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = () => { s.remove(); if (!parado) mensaje('No se puede conectar con YouTube. Comprueba internet.'); };
  document.head.append(s);
}

/* ---------- Sincronía de la letra ---------- */
const ahora = () => player.tiempo() - ajuste;

function textoAjuste(s) {
  const n = Math.abs(s).toFixed(1).replace('.', ',');
  return n === '0,0' ? 'en su sitio' : n + (s > 0 ? ' s después' : ' s antes');
}
function pintarPasos(caja, valor, alCambiar) {
  caja.innerHTML = [-1, -0.1, 0, 0.1, 1].map(p => p ?
    `<button data-p="${p}" aria-label="Letra ${textoAjuste(p)}">${p < 0 ? '−' : '+'}${String(Math.abs(p)).replace('.', ',')}</button>`
    : '<output></output>').join('');
  const out = caja.querySelector('output');
  caja.poner = v => { valor = Math.round(v * 100) / 100; out.textContent = textoAjuste(valor); };
  caja.poner(valor);
  caja.querySelectorAll('button').forEach(b =>
    b.onclick = () => { caja.poner(valor + +b.dataset.p); alCambiar(valor); });
}
function cambiarAjuste(s) {
  ajuste = s;
  cancion.info.sinc = s;
  cancion.info.alAjustar?.(s);
}
$('aqui').onclick = () => {
  // La primera frase empieza justo ahora: se recoloca la letra y se puntúa desde cero.
  $('pasosJuego').poner(player.tiempo() - cancion.inicio);
  cambiarAjuste(Math.round((player.tiempo() - cancion.inicio) * 100) / 100);
  for (const j of jugadores) if (j) { j.notas = new Map(); j.traza = []; }
};

/* ---------- Puntuación ---------- */
const parteDe = i => cancion.partes[i] || cancion.partes[0];
// Diferencia en semitonos ignorando la octava.
const desvio = (a, b) => ((((a - b) % 12) + 18) % 12) - 6;

function medir(i, d) {
  const j = jugadores[i];
  if (!j || !d) return;
  j.v = d.v; j.tono = typeof d.m === 'number' ? d.m : null;
  if (!jugando || !cancion || !player.activo()) return;
  const t = ahora() - $('retardo').value / 1000;
  const n = parteDe(i).flat().find(n => t >= n.t0 && t < n.t1);
  if (!n || n.tipo === 'F') return;
  const rap = n.tipo === 'R' || n.tipo === 'G';
  const bien = rap ? d.v > 0.02 : j.tono !== null && Math.abs(desvio(j.tono, n.tono)) <= 1.5;
  if (bien || j.tono !== null) j.traza.push({ t, n, bien, y: bien ? n.tono : n.tono + desvio(j.tono, n.tono) });
  if (j.traza.length > 600) j.traza.splice(0, 300);
  if (bien) j.notas.set(n, (j.notas.get(n) || 0) + 1);
}

function puntos(i) {
  const j = jugadores[i];
  let total = 0, hecho = 0;
  for (const n of parteDe(i).flat()) {
    if (n.tipo === 'F') continue;
    const peso = n.dur * (n.tipo === '*' || n.tipo === 'G' ? 2 : 1);
    total += peso;
    hecho += peso * Math.min(1, (j.notas.get(n) || 0) / Math.max(1, (n.t1 - n.t0) / 0.05 * 0.75));
  }
  return total ? Math.round(10000 * hecho / total) : 0;
}

/* ---------- Pantalla ---------- */
const poner = (el, texto) => { if (el.textContent !== texto) el.textContent = texto; };
const paneles = [...document.querySelectorAll('.cantante')];
let versos = []; // línea pintada en cada voz

function pintarVersos(t) {
  const duo = cancion.partes.length > 1;
  return cancion.partes.map((p, i) => {
    const k = p.findIndex(l => t < l[l.length - 1].t1), l = p[k];
    let div = $('letra').children[i];
    if (!div) {
      div = document.createElement('div');
      div.className = 'verso' + (duo ? ' j' + i : '');
      $('letra').append(div);
    }
    if (versos[i] !== k) {
      versos[i] = k;
      div.replaceChildren(...(l || []).map(n => {
        const s = document.createElement('span');
        s.textContent = n.texto.replace(/~/g, '');
        return s;
      }));
      div.style.fontSize = '';
      const sobra = div.scrollWidth / div.clientWidth;
      if (sobra > 1) div.style.fontSize = parseFloat(getComputedStyle(div).fontSize) / sobra * 0.98 + 'px';
      if (!i) poner($('sig'), duo ? '' : (p[k + 1] || []).map(n => n.texto.replace(/~/g, '')).join(''));
    }
    (l || []).forEach((n, q) => {
      const v = Math.round(Math.max(0, Math.min(1, (t - n.t0) / (n.t1 - n.t0 || 0.01))) * 100) + '%';
      const s = div.children[q];
      if (s.v !== v) s.style.setProperty('--p', s.v = v);
    });
    return l;
  });
}

function dibujar() {
  requestAnimationFrame(dibujar);
  if (!jugando) return;
  jugadores.forEach((j, i) => {
    const p = paneles[i];
    p.classList.toggle('oculto', !j);
    if (!j) return;
    poner(p.children[0], j.nombre);
    if (cancion) poner(p.children[1], String(puntos(i)));
    p.children[2].firstChild.style.transform = `scaleX(${Math.min(1, j.v / 0.2)})`;
  });
  if (!cancion) return;
  const t = ahora();
  $('rotulo').style.opacity = t > cancion.inicio - 1 && $('escena').querySelector('video') ? 0 : 1;
  const lineas = pintarVersos(t);

  const cv = $('tonos'), g = cv.getContext('2d'), dpr = window.devicePixelRatio || 1;
  const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  g.clearRect(0, 0, W, H);
  const duo = lineas.length > 1, alto = H / lineas.length, margen = H * 0.12;
  const barra = (x, y, w, h) => { g.beginPath(); g.roundRect(x, y, Math.max(w, 2), h, Math.min(h, w) / 2); g.fill(); };
  lineas.forEach((l, i) => {
    if (!l) return;
    const a = l[0].t0, b = l[l.length - 1].t1;
    const x = s => margen + (s - a) / (b - a) * (W - 2 * margen);
    const tonos = l.map(n => n.tono), min = Math.min(...tonos), max = Math.max(...tonos);
    const paso = alto * 0.8 / Math.max(14, max - min + 5), h = Math.min(alto * 0.13, paso * 2);
    const y = tono => alto * (i + 0.5) - (tono - (min + max) / 2) * paso;
    g.fillStyle = '#fff4df12';
    for (let k = 1; k < 5; k++) g.fillRect(0, alto * (i + k / 5), W, Math.max(1, dpr));
    if (i) { g.fillStyle = '#fff4df40'; g.fillRect(0, alto * i - dpr, W, 2 * dpr); }
    for (const n of l) {
      g.fillStyle = n.tipo === '*' || n.tipo === 'G' ? '#ffc83d99' : n.tipo === 'F' ? '#fff4df26' : '#fff4df55';
      barra(x(n.t0), y(n.tono) - h / 2, x(n.t1) - x(n.t0) - 2 * dpr, h);
    }
    // Lo que canta cada uno: pegado a la nota si acierta, en su altura real si no.
    const cantan = jugadores.map((j, k) => k).filter(k => jugadores[k] && (!duo || k === i));
    cantan.forEach((k, q) => {
      const j = jugadores[k], hh = h / cantan.length;
      for (const p of j.traza) {
        if (p.t < a || p.t > b) continue;
        g.fillStyle = p.bien ? COLORES[k] : COLORES[k] + '77';
        const x0 = x(p.t), w = Math.min(x(p.n.t1) - 2 * dpr, x(p.t + 0.06)) - x0;
        if (w > 0) p.bien ? g.fillRect(x0, y(p.n.tono) - h / 2 + q * hh, w, hh) : g.fillRect(x0, y(p.y) - h / 8, w, h / 4);
      }
    });
    if (t < a) {
      const falta = Math.ceil(a - t);
      g.fillStyle = '#fff4df';
      g.font = `800 ${alto * (falta > 3 ? 0.17 : 0.3)}px Bricolage, sans-serif`;
      g.textAlign = 'left'; g.textBaseline = 'top';
      if (a - t > 0.6) g.fillText(falta > 3 ? 'La letra entra en ' + falta + ' s' : falta, margen * 0.3, alto * i + alto * 0.06);
      return;
    }
    g.fillStyle = '#fff4df';
    g.fillRect(x(t) - dpr, alto * i, 2 * dpr, alto);
    const cerca = l.find(n => t < n.t1) || l[l.length - 1];
    for (const [q, k] of cantan.entries()) {
      const j = jugadores[k];
      if (j.tono === null) continue;
      const dx = cantan.length > 1 ? (q - 0.5) * h * 0.9 : 0; // que no se tapen si coinciden
      g.fillStyle = COLORES[k]; g.strokeStyle = '#041817'; g.lineWidth = 2 * dpr;
      g.beginPath(); g.arc(x(t) + dx, y(cerca.tono + desvio(j.tono, cerca.tono)), h * 0.6, 0, 7); g.fill(); g.stroke();
    }
  });
}
dibujar();

function frase(p) {
  return p >= 8500 ? '¡Estrella!' : p >= 6500 ? 'Muy bien' : p >= 4000 ? 'Nada mal' : p >= 1500 ? 'La ducha te espera' : '¿Has cantado?';
}

function alMenu() {
  $('final').classList.add('oculto');
  $('juego').classList.add('oculto');
  $('menu').classList.remove('oculto');
  $('escena').innerHTML = '';
  pintarCanciones();
  $('buscar').select();
}

function terminar() {
  if (!jugando) return;
  if (!cancion) { jugando = false; player.parar(); return alMenu(); }
  const res = jugadores.map((j, i) => j && { i, nombre: j.nombre, p: puntos(i) }).filter(Boolean);
  const mejor = Math.max(...res.map(r => r.p)), empate = res.length > 1 && res[0].p === res[1].p;
  jugando = false;
  player.parar();
  urls.forEach(URL.revokeObjectURL); urls = [];
  $('final').innerHTML = `<header><h2></h2><p></p></header>` + (res.length ? '<div id="podio">' + res.map(r =>
    `<div class="res j${r.i}"><span class="p">${r.p}</span><span class="f">${frase(r.p)}</span>
     <div class="columna" style="--h:${r.p / 10000}">${r.nombre}${
      res.length > 1 ? `<small>${empate ? 'Empate' : r.p === mejor ? 'Gana el duelo' : 'Pide la revancha'}</small>` : ''}</div></div>`).join('') + '</div>'
    : '<p class="nadie">No había nadie cantando</p>') +
    `<footer><button id="volver" class="fuerte">Otra canción</button><span class="suave">Sobre 10000, nota a nota</span></footer>`;
  $('final').querySelector('h2').textContent = cancion.info.t;
  $('final').querySelector('header p').textContent = cancion.info.a;
  $('final').classList.remove('oculto');
  $('volver').focus();
  $('volver').onclick = alMenu;
}

$('fin').onclick = terminar;
$('pausa').onclick = () => player.pausa();
$('retardo').value = localStorage.getItem('retardo') || 200;
$('retardo').oninput = () => {
  $('ms').textContent = $('retardo').value + ' ms';
  localStorage.setItem('retardo', $('retardo').value);
};
$('retardo').oninput();
