const $ = id => document.getElementById(id);
const COLORES = ['#ff8163', '#62ccff'];
const jugadores = [null, null];
let actual = null, player = null, jugando = false;

const limpio = s => String(s).replace(/[<>&"]/g, '');

/* ---------- Conexión de los móviles ---------- */
const sala = sessionStorage.getItem('sala') || Math.random().toString(36).slice(2, 8);
sessionStorage.setItem('sala', sala);
const enlace = new URL('movil.html?sala=' + sala, location.href).href;
const qr = qrcode(0, 'M');
qr.addData(enlace); qr.make();
$('qr').innerHTML = qr.createSvgTag({ scalable: true, margin: 0 });
if (location.protocol !== 'https:')
  $('aviso').textContent = 'Para usar móviles la página tiene que abrirse desde internet (https).';

const peer = new Peer('karaoke-' + sala, window.PEER_OPTS);
peer.on('open', () => $('aviso').textContent = '');
peer.on('disconnected', () => setTimeout(() => peer.destroyed || peer.reconnect(), 2000));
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
  if (i >= 0) jugadores[i] = { nombre, muestras: [], tono: null, v: 0 };
  pintarLista();
  return i;
}
function pintarLista() {
  $('lista').innerHTML = $('listaEspera').innerHTML = jugadores.map((j, i) =>
    `<div class="plaza j${i} ${j ? 'llena' : ''}">${j ? j.nombre : 'Cantante ' + (i + 1) + ', esperando'}</div>`).join('');
  $('microPC').disabled = !jugadores.includes(null);
  revisarEspera();
}

/* ---------- Sala de espera y cuenta atrás ---------- */
var pendiente, reloj;
function preparar(cancion) {
  pendiente = cancion;
  $('espera').querySelector('h2').textContent = cancion.t;
  $('espera').querySelector('header p').textContent = cancion.a;
  $('espera').classList.remove('oculto');
  $('cuenta').classList.add('oculto');
  cargarYT().catch(() => {});
  revisarEspera();
}
function revisarEspera() {
  if (!pendiente) return;
  $('empezar').disabled = jugadores.every(j => !j);
  if (jugadores.every(Boolean)) cuentaAtras();
}
function cuentaAtras() {
  if (reloj || !pendiente) return;
  let n = 5;
  const paso = () => {
    if (!n) {
      const c = pendiente;
      salirEspera();
      return ponerYT(c.id, c);
    }
    $('cuenta').innerHTML = `<b>${n--}</b><span>¡Preparados!</span>`;
    reloj = setTimeout(paso, 1000);
  };
  $('cuenta').classList.remove('oculto');
  paso();
}
function salirEspera() {
  clearTimeout(reloj);
  reloj = 0; pendiente = null;
  $('espera').classList.add('oculto');
}
pintarLista();
$('microPC').onclick = async () => {
  let i = -1;
  try {
    await abrirMicro(r => i >= 0 && medir(i, r));
    i = alta('Micro PC');
  } catch (e) { $('error').textContent = 'No puedo usar el micro: ' + e.name; }
};

/* ---------- Reproductor ---------- */
function mensaje(texto) {
  $('mensaje').textContent = texto;
  $('mensaje').classList.toggle('oculto', !texto);
}

function ponerYT(id, info) {
  actual = info;
  for (const j of jugadores) if (j) j.muestras = [];
  $('menu').classList.add('oculto');
  $('juego').classList.remove('oculto');
  mensaje('');
  $('escena').innerHTML = '';
  $('escena').classList.remove('sonando');
  document.activeElement?.blur();
  jugando = true;
  const div = document.createElement('div');
  $('escena').append(div);
  let yt = null, listo = false, parado = false;
  const crear = () => {
    if (parado) return;
    yt = new YT.Player(div, {
      width: '100%', height: '100%', videoId: id, playerVars: { autoplay: 1, rel: 0, playsinline: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3 },
      events: {
        onReady: () => listo = true,
        onStateChange: e => {
          // Sonando no se puede tocar (no saltan los botones de YouTube); antes sí, por si el navegador pide un toque.
          if (e.data === 1) $('escena').classList.add('sonando');
          if (e.data === 0 && !parado) terminar();
        },
        onError: () => mensaje('Este vídeo no se puede ver fuera de YouTube. Termina y prueba otra canción.')
      }
    });
  };
  player = {
    activo: () => listo && yt.getPlayerState() === 1,
    pausa: () => listo && (yt.getPlayerState() === 1 ? yt.pauseVideo() : yt.playVideo()),
    parar: () => { parado = true; yt?.destroy?.(); }
  };
  cargarYT().then(crear, () => !parado && mensaje('No se puede conectar con YouTube. Comprueba internet.'));
}

let apiYT = null;
function cargarYT() {
  return apiYT ||= new Promise((ok, mal) => {
    window.onYouTubeIframeAPIReady = ok;
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { s.remove(); apiYT = null; mal(); };
    document.head.append(s);
  });
}
cargarYT().catch(() => {});

/* ---------- Puntuación ---------- */
function medir(i, d) {
  const j = jugadores[i];
  if (!j || !d) return;
  j.v = d.v;
  if (jugando && player.activo()) j.muestras.push(typeof d.m === 'number' ? d.m : null);
}

// Sin partitura: cuánto cantas y si sostienes las notas. No sabe cuál es la melodía.
function orientativa(s) {
  let voz = 0, firme = 0;
  s.forEach((m, k) => {
    if (m === null) return;
    voz++;
    if (k && s[k - 1] !== null && Math.abs(m - s[k - 1]) < 0.6) firme++;
  });
  if (!voz) return 0;
  const parte = voz / s.length;
  return Math.round(10000 * (0.5 * Math.min(1, parte / 0.55) + 0.5 * firme / voz) * Math.min(1, parte / 0.2));
}

const puntos = i => orientativa(jugadores[i].muestras);

/* ---------- Pantalla ---------- */
const poner = (el, texto) => { if (el.textContent !== texto) el.textContent = texto; };
const paneles = [...document.querySelectorAll('.cantante')];

function dibujar() {
  if (!jugando) return;
  jugadores.forEach((j, i) => {
    const p = paneles[i];
    p.classList.toggle('oculto', !j);
    if (!j) return;
    poner(p.children[0], j.nombre);
    poner(p.children[1], String(puntos(i)));
    p.children[2].firstChild.style.transform = `scaleX(${Math.min(1, j.v / 0.2)})`;
  });
}
setInterval(dibujar, 100);

function frase(p) {
  return p >= 8500 ? '¡Estrella!' : p >= 6500 ? 'Muy bien' : p >= 4000 ? 'Nada mal' : p >= 1500 ? 'La ducha te espera' : '¿Has cantado?';
}

// Los puntos suben contando y, al llegar arriba, se anuncia quién ha ganado con confeti.
function animarResultados(res, mejor, empate) {
  if (!res.length) return;
  const caja = $('final'), cifras = caja.querySelectorAll('.p'), inicio = performance.now();
  const dura = matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 3200;
  caja.classList.add('contando');
  const paso = ahora => {
    if (!cifras[0].isConnected) return;
    const k = dura ? Math.min(1, (ahora - inicio) / dura) : 1;
    res.forEach((r, i) => cifras[i].textContent = Math.round(r.p * (1 - (1 - k) ** 3)));
    if (k < 1) return requestAnimationFrame(paso);
    caja.classList.remove('contando');
    if (res.length < 2) return;
    const g = res.find(r => r.p === mejor);
    const cartel = document.createElement('p');
    cartel.id = 'ganador';
    cartel.textContent = empate ? '¡Empate!' : '🏆 ¡Gana ' + $('final').querySelector(`.j${g.i} .columna`).firstChild.textContent + '!';
    if (!empate) { cartel.className = 'j' + g.i; caja.querySelector('.res.j' + g.i).classList.add('gana'); }
    caja.querySelector('header').append(cartel);
    const colores = ['#ff8163', '#62ccff', '#ffc83d', '#fff4df'];
    for (let i = 0; i < 90; i++) {
      const c = document.createElement('i');
      c.className = 'confeti';
      c.style.cssText = `left:${Math.random() * 100}%;background:${colores[i % 4]};animation-delay:${Math.random() * 1.2}s;animation-duration:${2.5 + Math.random() * 2}s`;
      caja.append(c);
    }
  };
  requestAnimationFrame(paso);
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
  const res = jugadores.map((j, i) => j && { i, nombre: j.nombre, p: puntos(i) }).filter(Boolean);
  const mejor = Math.max(...res.map(r => r.p)), empate = res.length > 1 && res[0].p === res[1].p;
  jugando = false;
  player.parar();
  $('final').innerHTML = `<header><h2></h2><p></p></header>` + (res.length ? '<div id="podio">' + res.map(r =>
    `<div class="res j${r.i}"><span class="p">0</span><span class="f">${frase(r.p)}</span>
     <div class="columna" style="--h:${r.p / 10000}">${r.nombre}${
      res.length > 1 ? `<small>${empate ? 'Empate' : r.p === mejor ? 'Gana el duelo' : 'Pide la revancha'}</small>` : ''}</div></div>`).join('') + '</div>'
    : '<p class="nadie">No había nadie cantando</p>') +
    `<footer><button id="volver" class="fuerte">Otra canción</button><span class="suave">Sobre 10000: cuenta cuánto cantas y si sostienes las notas, no la melodía</span></footer>`;
  $('final').querySelector('h2').textContent = actual.t;
  $('final').querySelector('header p').textContent = actual.a;
  $('final').classList.remove('oculto');
  animarResultados(res, mejor, empate);
  $('volver').focus();
  $('volver').onclick = alMenu;
}

$('empezar').onclick = cuentaAtras;
$('cancelar').onclick = () => { salirEspera(); $('buscar').select(); };
$('fin').onclick = terminar;
$('pausa').onclick = () => player.pausa();
