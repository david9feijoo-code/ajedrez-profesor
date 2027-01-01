const $ = id => document.getElementById(id);
const jugadores = [null, null, null, null];
let posicion = 0, actual = null, player = null, jugando = false, pendiente = null, reloj = 0;

const limpio = s => String(s).replace(/[<>&"]/g, '');

/* ---------- Conexión de los móviles ---------- */
// Sala imposible de adivinar (128 bits). Va tras la almohadilla, que no se envía a ningún servidor web.
let sala = sessionStorage.getItem('sala');
if (!/^[0-9a-f]{32}$/.test(sala)) {
  sala = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem('sala', sala);
}
const enlace = new URL('movil.html#' + sala, location.href).href;
const qr = qrcode(0, 'M');
qr.addData(enlace); qr.make();
$('qr').innerHTML = qr.createSvgTag({ scalable: true, margin: 0 });

const avisoFijo = location.protocol === 'https:' ? '' : 'Para usar móviles la página tiene que abrirse desde internet (https).';
$('aviso').textContent = avisoFijo;

let peer;
function abrirSala() {
  const p = peer = new Peer('karaoke-' + sala);
  p.on('open', () => $('aviso').textContent = avisoFijo);
  p.on('connection', con => con.on('open', () => llega(con)));
  // Solo avisa si fallan todos los servidores; mientras, se siguen reintentando solos.
  p.on('error', () => $('aviso').textContent = 'Sin conexión para los móviles. Comprueba internet, sigo intentándolo.');
}
abrirSala();
addEventListener('pagehide', () => peer.destroy()); // avisa a los móviles enseguida al recargar
addEventListener('pageshow', e => e.persisted && location.reload()); // Safari puede revivir la página con la sala ya cerrada

// Lo primero que manda el móvil, ya por el canal cifrado, es quién es. No se acepta nada antes.
function llega(con) {
  let j = null;
  const plazo = setTimeout(() => con.close(), 8000);
  con.on('data', d => {
    if (j) {
      if (j.con !== con) return;
      if (d?.antes) medir(j, d.antes); // cada mensaje del móvil trae dos medidas
      return medir(j, d);
    }
    if (typeof d?.id !== 'string' || typeof d.nombre !== 'string') return;
    clearTimeout(plazo);
    const i = alta('m-' + d.id.slice(0, 40), limpio(d.nombre).slice(0, 14) || 'Cantante', con);
    if (i < 0) {
      con.send({ lleno: true });
      return setTimeout(() => con.close(), 2000);
    }
    j = jugadores[i];
    con.send({ jugador: i });
  });
  con.on('close', () => { clearTimeout(plazo); if (j?.con === con) baja(j); });
}

// Un móvil que vuelve recupera su plaza y sus puntos; si a media canción no queda sitio, entra por el que se fue.
function alta(id, nombre, con) {
  let i = jugadores.findIndex(j => j && (j.id === id || (!j.vivo && j.nombre === nombre)));
  if (i < 0) i = jugadores.indexOf(null);
  if (i < 0) i = jugadores.findIndex(j => !j.vivo);
  if (i < 0) return -1;
  const antes = jugadores[i], mismo = antes && (antes.id === id || antes.nombre === nombre);
  const j = { id, nombre, con, vivo: true, v: 0, ultimo: Date.now(), puntos: 0, seguidas: 0, previo: null, ruido: [], puerta: PUERTA };
  if (mismo) { j.puntos = antes.puntos; j.puerta = antes.puerta; }
  jugadores[i] = j;
  if (antes) { const vieja = antes.con; antes.con = null; vieja?.close(); }
  pintarLista();
  return i;
}
function baja(j) {
  const con = j.con;
  j.con = null; j.vivo = false; j.v = 0;
  con?.close();
  if (jugando) pintarLista(); else quitarAusentes();
}
function quitarAusentes() {
  jugadores.forEach((j, i) => { if (j && !j.vivo) jugadores[i] = null; });
  pintarLista();
}
// Latido: el móvil sabe que la pantalla sigue ahí, y un móvil mudo (bloqueado o sin red) deja libre su plaza.
setInterval(() => {
  const ahora = Date.now();
  for (const j of jugadores) {
    if (!j?.con) continue;
    if (ahora - j.ultimo > 6000) baja(j);
    else j.con.send({ vivo: 1 });
  }
}, 1000);

function pintarLista() {
  $('lista').innerHTML = $('listaEspera').innerHTML = jugadores.map((j, i) =>
    `<div class="plaza j${i} ${j ? 'llena' : ''}">${j ? j.nombre : 'Cantante ' + (i + 1) + ', esperando'}</div>`).join('');
  $('microPC').disabled = microPC;
  $('microPC').classList.toggle('oculto', !jugadores.includes(null));
  $('guia').textContent = jugadores.includes(null) ? 'Elige una canción y escanead el código que salga.' : '¡Estáis todos! Elige una canción.';
  revisarEspera();
}

/* ---------- Sala de espera y cuenta atrás ---------- */
function preparar(cancion) {
  if (pendiente || jugando) return;
  pendiente = cancion;
  posicion = scrollY;
  $('espera').querySelector('h2').textContent = cancion.t;
  $('espera').querySelector('header p').textContent = cancion.a;
  $('espera').classList.remove('oculto');
  $('menu').inert = true;
  $('espera').focus();
  cargarYT().catch(() => {});
  revisarEspera();
}
function revisarEspera() {
  if (!pendiente) return;
  const hay = jugadores.filter(Boolean).length;
  $('empezar').disabled = !hay;
  if (hay === jugadores.length) cuentaAtras();
}
// La canción arranca a la vez que la cuenta atrás, que se ve encima.
function cuentaAtras() {
  const c = pendiente;
  if (!c) return;
  salirEspera();
  ponerYT(c);
  let n = 5;
  const paso = () => {
    $('cuentaJuego').classList.toggle('oculto', !n || !jugando);
    if (!n || !jugando) return;
    $('cuentaJuego').textContent = n--;
    reloj = setTimeout(paso, 1000);
  };
  clearTimeout(reloj);
  paso();
}
function salirEspera() {
  pendiente = null;
  $('espera').classList.add('oculto');
  $('menu').inert = false;
}

let microPC = false;
pintarLista();
$('microPC').onclick = async () => {
  microPC = $('microPC').disabled = true;
  let j = null;
  const soltar = () => { microPC = false; if (j) baja(j); else pintarLista(); };
  try {
    const micro = await abrirMicro(r => j && medir(j, r), soltar);
    const i = alta('pc', 'Micro PC', null);
    if (i < 0) { micro.cerrar(); soltar(); } else j = jugadores[i];
    $('error').textContent = '';
  } catch (e) { $('error').textContent = 'No puedo usar el micro: ' + e.name; soltar(); }
};

/* ---------- Reproductor ---------- */
function mensaje(texto) {
  $('mensaje').textContent = texto;
  $('mensaje').classList.toggle('oculto', !texto);
}

function ajustarControles(fallo) {
  $('pausa').textContent = 'Pausa';
  $('pausa').classList.toggle('oculto', fallo);
  $('fin').textContent = fallo ? 'Elegir otra canción' : 'Terminar y puntuar';
  $('fin').classList.toggle('fuerte', fallo);
}

const SALTO = 2; // segundos que se cortan al principio de cada vídeo
const TOCA = 'Toca el vídeo para que empiece.';
// El reproductor se reutiliza: Safari pide un toque para que suene, pero solo la primera vez en cada reproductor.
let yt = null, ytListo = false;
function soltarYT() {
  yt?.destroy?.();
  yt = null; ytListo = false;
  $('escena').innerHTML = '';
}
function crearYT(id) {
  const div = document.createElement('div');
  $('escena').append(div);
  const este = yt = new YT.Player(div, {
    host: 'https://www.youtube-nocookie.com', width: '100%', height: '100%', videoId: id, playerVars: { autoplay: 1, rel: 0, playsinline: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, start: SALTO },
    events: {
      onReady: () => { if (este === yt) ytListo = true; },
      onAutoplayBlocked: () => este === yt && player.pideToque(),
      onStateChange: e => este === yt && player.cambia(e.data),
      onError: e => este === yt && player.falla('Este vídeo no se puede ver fuera de YouTube. Prueba con otra canción.', e.data >= 100)
    }
  });
}
function ponerYT(cancion) {
  actual = cancion;
  apuntarCantada(cancion);
  for (const j of jugadores) if (j) { j.puntos = j.seguidas = 0; j.previo = j.nota = null; j.ruido = []; j.puerta = PUERTA; }
  $('menu').classList.add('oculto');
  $('juego').classList.remove('oculto');
  mensaje('');
  ajustarControles(false);
  const cargando = document.createElement('p');
  cargando.textContent = 'Cargando el vídeo…';
  $('escena').prepend(cargando);
  $('escena').classList.remove('sonando');
  document.activeElement?.blur();
  jugando = true;
  let sono = false, parado = false, sano = false;
  const inicio = Date.now(), vigia = setInterval(() => {
    if (parado || sono || este.fallido) return clearInterval(vigia);
    const t = Date.now() - inicio;
    // Cargando (3) se le da más margen, pero también puede quedarse así esperando un toque.
    if (ytListo && t > (yt.getPlayerState() === 3 ? 10000 : 4000)) este.pideToque();
  }, 1000);
  const este = player = {
    segundo: () => ytListo ? yt.getCurrentTime() || 0 : 0,
    duracion: () => ytListo ? yt.getDuration() || 0 : 0,
    fallido: false,
    activo: () => sono && ytListo && yt.getPlayerState() === 1,
    pausa: () => ytListo && (yt.getPlayerState() === 1 ? yt.pauseVideo() : yt.playVideo()),
    pideToque: () => {
      if (parado || sono || este.fallido) return;
      mensaje(TOCA);
      $('pausa').textContent = 'Seguir';
    },
    cambia: estado => {
      if (parado) return;
      // Sonando no se puede tocar (no saltan los botones de YouTube); antes sí, por si el navegador pide un toque.
      if (estado === 1 || estado === 2) $('pausa').textContent = estado === 1 ? 'Pausa' : 'Seguir';
      if (estado === 1) { sono = true; $('escena').classList.add('sonando'); mensaje(''); }
      if (estado === 0 && sono) terminar();
    },
    falla: (texto, soloVideo = false) => {
      if (parado) return;
      sano = soloVideo;
      este.fallido = true;
      cargando.remove();
      mensaje(texto);
      ajustarControles(true);
    },
    parar: () => {
      parado = true;
      cargando.remove();
      // Si no llegó a sonar puede estar estropeado: la próxima canción estrena reproductor.
      if (ytListo && (sono || sano)) yt.stopVideo(); else soltarYT();
    }
  };
  if (yt) yt.loadVideoById({ videoId: cancion.id, startSeconds: SALTO });
  else cargarYT().then(() => parado || crearYT(cancion.id), () => este.falla('No se puede conectar con YouTube. Comprueba internet y vuelve a probar.'));
}

let apiYT = null;
function cargarYT() {
  return apiYT ||= new Promise((ok, mal) => {
    const s = document.createElement('script');
    const fuera = () => { clearTimeout(plazo); s.remove(); apiYT = null; mal(); };
    const plazo = setTimeout(fuera, 15000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(plazo); ok(); };
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = fuera;
    document.head.append(s);
  });
}
cargarYT().catch(() => {});

/* ---------- Puntuación ---------- */
// Sin partitura: cuánto cantas y si sostienes las notas. No sabe cuál es la melodía.
const ENTRADA = 12; // segundos de cada vídeo que no puntúan
const PUERTA = 0.025; // volumen mínimo para que algo cuente como voz
function medir(j, d) {
  j.ultimo = Date.now();
  j.v = typeof d?.v === 'number' && d.v > 0 ? Math.min(1, d.v) : 0;
  if (!jugando || !player.activo()) return;
  // En la entrada se mide lo que le llega a cada micro de los altavoces: luego la voz tiene que sobresalir.
  if (player.segundo() < ENTRADA) {
    j.ruido.push(j.v);
    const medio = [...j.ruido].sort((a, b) => a - b)[j.ruido.length >> 1];
    j.puerta = Math.min(0.09, Math.max(PUERTA, 1.8 * medio));
  }
  const m = j.v >= j.puerta && typeof d?.m === 'number' && d.m > 20 && d.m < 120 ? d.m : null;
  const firme = m !== null && j.previo !== null && Math.abs(m - j.previo) < 0.6;
  j.previo = m;
  j.seguidas = firme ? j.seguidas + 1 : 0;
  // Un grito o una nota plana no es cantar: pasados 2,5 s sin cambiar de nota deja de sumar.
  if (m !== null) {
    if (!(Math.abs(m - j.nota) < 1.5)) { j.nota = m; j.quieto = 0; }
    else j.quieto++;
  }
  // La entrada musical no cuenta; después solo suma cada nota sostenida.
  if (player.segundo() < ENTRADA || j.seguidas < 3 || j.quieto > 50) return;
  const util = Math.max(60, (player.duracion() || 210) - ENTRADA);
  j.puntos = Math.min(10000, j.puntos + 10000 / (util * 20 * 0.45)); // 10000 = notas casi media canción
}
function puntos(j) {
  return Math.round(j.puntos);
}

/* ---------- Pantalla ---------- */
const poner = (el, texto) => { if (el.textContent !== texto) el.textContent = texto; };
const paneles = [...document.querySelectorAll('.cantante')];

function dibujar() {
  if (!jugando) return;
  // Con dos, un marcador a cada lado; con más, en fila bajo el vídeo.
  const n = jugadores.filter(Boolean).length;
  $('juego').classList.toggle('muchos', n > 2 || !!(jugadores[2] || jugadores[3]));
  $('juego').style.setProperty('--n', n);
  jugadores.forEach((j, i) => {
    const p = paneles[i];
    p.classList.toggle('oculto', !j);
    if (!j) return;
    poner(p.children[0], j.nombre);
    poner(p.children[1], String(puntos(j)));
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
    const cartel = $('ganador');
    cartel.textContent = empate ? '¡Empate!' : '¡Gana ' + g.nombre + '!';
    if (!empate) { cartel.classList.add('j' + g.i); caja.querySelector('.res.j' + g.i).classList.add('gana'); }
    cartel.classList.add('ya');
    const colores = ['#ff8163', '#62ccff', '#7ee2a8', '#c79bff', '#ffc83d', '#fff4df'];
    for (let i = 0; i < 90; i++) {
      const c = document.createElement('i');
      c.className = 'confeti';
      c.style.cssText = `left:${Math.random() * 100}%;background:${colores[i % 6]};animation-delay:${Math.random() * 1.2}s;animation-duration:${2.5 + Math.random() * 2}s`;
      caja.append(c);
    }
  };
  requestAnimationFrame(paso);
}

// La búsqueda y la posición siguen donde estaban; con teclado, escribir empieza otra búsqueda.
function volverALista() {
  if (!matchMedia('(max-width:820px)').matches) { $('buscar').focus({ preventScroll: true }); $('buscar').select(); }
  scrollTo(0, posicion);
}

function alMenu() {
  $('final').classList.add('oculto');
  $('final').innerHTML = '';
  $('juego').classList.add('oculto');
  $('menu').classList.remove('oculto');
  volverALista();
}

function terminar() {
  if (!jugando) return;
  if (player.fallido) { jugando = false; player.parar(); quitarAusentes(); return alMenu(); }
  const res = jugadores.map((j, i) => j && { i, nombre: j.nombre, p: puntos(j) }).filter(Boolean);
  const mejor = Math.max(...res.map(r => r.p)), empate = res.length > 1 && res.filter(r => r.p === mejor).length > 1;
  jugando = false;
  player.parar();
  quitarAusentes();
  $('final').innerHTML = `<header><h2></h2><p></p>${res.length > 1 ? '<div id="ganador" role="status"></div>' : ''}</header>` + (res.length ? `<div id="podio"${res.length > 2 ? ' class="muchos"' : ''}>` + res.map(r =>
    `<div class="res j${r.i}"><span class="p">0</span><span class="f">${frase(r.p)}</span>
     <div class="columna" style="--h:${r.p / 10000}">${r.nombre}${
      res.length > 1 ? `<small>${r.p !== mejor ? 'Pide la revancha' : empate ? 'Empate' : res.length > 2 ? 'Gana' : 'Gana el duelo'}</small>` : ''}</div></div>`).join('') + '</div>'
    : '<p class="nadie">No había nadie cantando</p>') +
    `<footer><button id="volver" class="fuerte">Otra canción</button><span class="suave">Sobre 10000: suma cada nota que sostienes; no comprueba la melodía</span></footer>`;
  $('final').querySelector('h2').textContent = actual.t;
  $('final').querySelector('header p').textContent = actual.a;
  $('final').classList.remove('oculto');
  animarResultados(res, mejor, empate);
  $('volver').focus();
  // El segundo clic de un doble clic en «Terminar» cae justo aquí: no cuenta.
  $('volver').onclick = e => e.detail > 1 || alMenu();
}

// El segundo clic de un doble clic en una canción puede caer sobre estos botones: no cuenta.
$('empezar').onclick = e => e.detail > 1 || cuentaAtras();
const cancelar = () => { salirEspera(); volverALista(); };
$('cancelar').onclick = e => e.detail > 1 || cancelar();
addEventListener('keydown', e => { if (e.key === 'Escape' && pendiente) cancelar(); });
$('fin').onclick = terminar;
$('pausa').onclick = () => player.pausa();
