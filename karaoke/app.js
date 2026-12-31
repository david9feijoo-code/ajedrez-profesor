const $ = id => document.getElementById(id);
const COLORES = ['#35d0ff', '#ffd23f'];
const jugadores = [null, null];
let cancion = null, player = null, jugando = false, urls = [];

const limpio = s => String(s).replace(/[<>&"]/g, '');

/* ---------- Conexión de los móviles ---------- */
const sala = Math.random().toString(36).slice(2, 8);
const enlace = new URL('movil.html?sala=' + sala, location.href).href;
const qr = qrcode(0, 'M');
qr.addData(enlace); qr.make();
$('qr').innerHTML = qr.createSvgTag({ scalable: true, margin: 0 });
if (location.protocol !== 'https:')
  $('aviso').textContent = '⚠️ Para usar móviles la página tiene que abrirse desde internet (https).';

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
  if (i >= 0) jugadores[i] = { nombre, muestras: [], notas: new Map(), tono: null, v: 0 };
  pintarLista();
  return i;
}
function pintarLista() {
  $('lista').innerHTML = jugadores.map((j, i) =>
    `<h2 class="j${i}">${j ? '✔ ' + j.nombre : 'Cantante ' + (i + 1) + ': esperando…'}</h2>`).join('');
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
  const c = { cab: {}, partes: [[]] };
  let parte = 0, linea = [];
  const cerrar = () => { if (linea.length) c.partes[parte].push(linea); linea = []; };
  for (const l of texto.split(/\r?\n/)) {
    let m;
    if ((m = l.match(/^#(\w+):(.*)/))) c.cab[m[1].toUpperCase()] = m[2].trim();
    else if ((m = l.match(/^([:*FRG])\s*(-?\d+)\s+(\d+)\s+(-?\d+) (.*)/)))
      linea.push({ tipo: m[1], ini: +m[2], dur: +m[3], tono: +m[4], texto: m[5] });
    else if (l.startsWith('-')) cerrar();
    else if ((m = l.match(/^P\s*([12])/))) { cerrar(); parte = m[1] - 1; c.partes[parte] ||= []; }
    else if (l.startsWith('E')) break;
  }
  cerrar();
  const num = v => parseFloat(String(v || 0).replace(',', '.'));
  const bpm = num(c.cab.BPM), gap = num(c.cab.GAP) / 1000;
  if (!bpm || !c.partes.flat().length) throw new Error('El .txt no parece una canción UltraStar.');
  if (/yes/i.test(c.cab.RELATIVE || '')) throw new Error('Formato RELATIVE antiguo, no soportado.');
  for (const n of c.partes.flat(2)) {
    n.t0 = gap + n.ini * 15 / bpm;
    n.t1 = n.t0 + n.dur * 15 / bpm;
  }
  c.videogap = num(c.cab.VIDEOGAP);
  return c;
}

async function leerTexto(f) {
  const b = await f.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { return new TextDecoder('windows-1252').decode(b); }
}

$('archivos').onchange = async e => {
  const fs = [...e.target.files];
  const buscar = (nombre, re) =>
    fs.find(f => f.name.toLowerCase() === (nombre || '').toLowerCase()) || fs.find(f => re.test(f.name));
  try {
    const txt = fs.find(f => /\.txt$/i.test(f.name));
    if (!txt) throw new Error('Falta el archivo .txt');
    const c = leerUltraStar(await leerTexto(txt));
    const audio = buscar(c.cab.AUDIO || c.cab.MP3, /\.(mp3|m4a|ogg|opus|wav|flac)$/i);
    const video = buscar(c.cab.VIDEO, /\.(mp4|webm|m4v|mov)$/i);
    if (!audio && !video) throw new Error('Falta el audio o el vídeo.');
    const img = buscar(c.cab.BACKGROUND || c.cab.COVER, /\.(jpe?g|png)$/i);
    ponerArchivos(c, audio, video, img);
  } catch (err) { $('error').textContent = err.message; }
  e.target.value = '';
};

/* ---------- Reproductores ---------- */
function abrirJuego(c) {
  cancion = c;
  for (const j of jugadores) if (j) { j.muestras = []; j.notas = new Map(); }
  $('error').textContent = '';
  $('menu').classList.add('oculto');
  $('juego').classList.remove('oculto');
  $('letra').textContent = $('sig').textContent = '';
  $('tonos').classList.toggle('oculto', !c);
  $('escena').innerHTML = '';
  $('escena').style.backgroundImage = '';
  jugando = true;
}

function ponerArchivos(c, audio, video, img) {
  abrirJuego(c);
  const url = f => { const u = URL.createObjectURL(f); urls.push(u); return u; };
  const principal = document.createElement(audio ? 'audio' : 'video');
  principal.src = url(audio || video);
  if (img) $('escena').style.backgroundImage = `url(${url(img)})`;
  let fondo = null;
  if (audio && video) {
    fondo = document.createElement('video');
    fondo.src = url(video); fondo.muted = true;
    $('escena').append(fondo);
  }
  $('escena').append(principal);
  principal.onended = terminar;
  principal.onerror = () => $('letra').textContent = 'El navegador no puede reproducir este archivo.';
  principal.play();
  player = {
    tiempo: () => {
      if (fondo && !principal.paused) {
        const t = principal.currentTime + c.videogap;
        if (t >= 0 && Math.abs(fondo.currentTime - t) > 0.3) fondo.currentTime = t;
        if (t >= 0 && fondo.paused) fondo.play().catch(() => {});
      }
      return principal.currentTime;
    },
    activo: () => !principal.paused,
    pausa: () => { if (principal.paused) principal.play(); else { principal.pause(); fondo?.pause(); } },
    parar: () => { principal.pause(); fondo?.pause(); }
  };
}

$('ponerYT').onclick = () => {
  const m = $('url').value.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/);
  if (!m) return $('error').textContent = 'Ese enlace de YouTube no es válido.';
  abrirJuego(null);
  const div = document.createElement('div');
  $('escena').append(div);
  let yt = null, listo = false;
  const crear = () => {
    yt = new YT.Player(div, {
      width: '100%', height: '100%', videoId: m[1], playerVars: { autoplay: 1, rel: 0 },
      events: {
        onReady: () => listo = true,
        onStateChange: e => e.data === 0 && terminar(),
        onError: () => $('letra').textContent = 'Este vídeo no deja verse fuera de YouTube. Prueba otro.'
      }
    });
  };
  player = {
    tiempo: () => listo ? yt.getCurrentTime() : 0,
    activo: () => listo && yt.getPlayerState() === 1,
    pausa: () => listo && (yt.getPlayerState() === 1 ? yt.pauseVideo() : yt.playVideo()),
    parar: () => yt?.destroy?.()
  };
  if (window.YT?.Player) return crear();
  window.onYouTubeIframeAPIReady = crear;
  const s = document.createElement('script');
  s.src = 'https://www.youtube.com/iframe_api';
  document.head.append(s);
};

/* ---------- Puntuación ---------- */
const parteDe = i => cancion.partes[i] || cancion.partes[0];
// Diferencia en semitonos ignorando la octava.
const desvio = (a, b) => ((((a - b) % 12) + 18) % 12) - 6;

function medir(i, d) {
  const j = jugadores[i];
  if (!j || !d) return;
  j.v = d.v; j.tono = typeof d.m === 'number' ? d.m : null;
  if (!jugando || !player.activo()) return;
  if (!cancion) return void j.muestras.push(j.tono);
  const t = player.tiempo() - $('retardo').value / 1000;
  const n = parteDe(i).flat().find(n => t >= n.t0 && t < n.t1);
  if (!n || n.tipo === 'F') return;
  const rap = n.tipo === 'R' || n.tipo === 'G';
  if (rap ? d.v > 0.02 : j.tono !== null && Math.abs(desvio(j.tono, n.tono)) <= 1.5)
    j.notas.set(n, (j.notas.get(n) || 0) + 1);
}

function puntos(i) {
  const j = jugadores[i];
  if (cancion) {
    let total = 0, hecho = 0;
    for (const n of parteDe(i).flat()) {
      if (n.tipo === 'F') continue;
      const peso = n.dur * (n.tipo === '*' || n.tipo === 'G' ? 2 : 1);
      total += peso;
      hecho += peso * Math.min(1, (j.notas.get(n) || 0) / Math.max(1, (n.t1 - n.t0) / 0.05 * 0.75));
    }
    return total ? Math.round(10000 * hecho / total) : 0;
  }
  // Sin partitura: cuánto cantas y si sostienes las notas. No mide si es la melodía correcta.
  const s = j.muestras;
  if (!s.length) return 0;
  let voz = 0, firme = 0;
  s.forEach((m, k) => {
    if (m === null) return;
    voz++;
    if (k && s[k - 1] !== null && Math.abs(m - s[k - 1]) < 0.6) firme++;
  });
  if (!voz) return 0;
  return Math.round(10000 * (0.5 * Math.min(1, voz / s.length / 0.55) + 0.5 * firme / voz) * Math.min(1, voz / s.length / 0.2));
}

/* ---------- Pantalla ---------- */
function dibujar() {
  requestAnimationFrame(dibujar);
  if (!jugando) return;
  const t = player.tiempo();
  $('marcador').innerHTML = jugadores.map((j, i) => j ?
    `<span class="j${i}">${j.nombre}: ${cancion ? puntos(i) : (j.v > 0.02 ? '🎶' : '…')}</span>` : '').join('');
  if (!cancion) return;
  const duo = cancion.partes.length > 1;
  const actual = p => p.findIndex(l => t < l[l.length - 1].t1);
  const texto = l => l ? l.map(n => `<span class="${t >= n.t0 ? 'ya' : ''}">${n.texto.replace(/</g, '&lt;')}</span>`).join('') : '';
  $('letra').innerHTML = cancion.partes.map((p, i) =>
    `<div class="${duo ? 'j' + i : ''}">${texto(p[actual(p)]) || '&nbsp;'}</div>`).join('');
  const p0 = cancion.partes[0];
  $('sig').textContent = duo ? '' : (p0[actual(p0) + 1] || []).map(n => n.texto).join('');

  const cv = $('tonos'), g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  cancion.partes.forEach((p, i) => {
    const l = p[actual(p)];
    if (!l) return;
    const a = l[0].t0, b = l[l.length - 1].t1;
    const x = s => (s - a) / (b - a) * cv.width;
    const medio = l.reduce((s, n) => s + n.tono, 0) / l.length;
    const alto = cv.height / cancion.partes.length;
    const y = tono => alto * (i + 0.5) - (tono - medio) * alto / 16;
    g.fillStyle = duo ? COLORES[i] + '88' : '#ffffff66';
    for (const n of l) g.fillRect(x(n.t0), y(n.tono) - 4, x(n.t1) - x(n.t0) - 2, 8);
    jugadores.forEach((j, k) => {
      if (!j || j.tono === null || (duo && k !== i)) return;
      const cerca = l.find(n => t < n.t1) || l[l.length - 1];
      g.fillStyle = COLORES[k];
      g.beginPath();
      g.arc(x(t), y(cerca.tono + desvio(j.tono, cerca.tono)), 9, 0, 7);
      g.fill();
    });
  });
}
dibujar();

function frase(p) {
  return p >= 8500 ? '¡Estrella! 🌟' : p >= 6500 ? 'Muy bien 👏' : p >= 4000 ? 'Nada mal 🙂' : p >= 1500 ? 'La ducha te espera 🚿' : '¿Has cantado? 🤔';
}

function terminar() {
  if (!jugando) return;
  const res = jugadores.map((j, i) => j && { i, nombre: j.nombre, p: puntos(i) }).filter(Boolean)
    .sort((a, b) => b.p - a.p);
  jugando = false;
  player.parar();
  urls.forEach(URL.revokeObjectURL); urls = [];
  $('final').innerHTML = (res.map((r, k) =>
    `<p class="j${r.i}">${k === 0 && res.length > 1 && r.p > res[1].p ? '🏆 ' : ''}${r.nombre}: <b>${r.p}</b> / 10000<br>${frase(r.p)}</p>`).join('')
    || '<p>No había nadie cantando</p>') +
    (cancion ? '' : '<small>Puntuación orientativa: no conoce la melodía de la canción</small>') +
    '<div><button id="volver">Otra canción</button></div>';
  $('final').classList.remove('oculto');
  $('volver').onclick = () => {
    $('final').classList.add('oculto');
    $('juego').classList.add('oculto');
    $('menu').classList.remove('oculto');
    $('escena').innerHTML = '';
  };
}

$('fin').onclick = terminar;
$('pausa').onclick = () => player.pausa();
$('retardo').oninput = () => $('ms').textContent = $('retardo').value + ' ms';
