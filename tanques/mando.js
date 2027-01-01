const $ = id => document.getElementById(id);
const sala = location.hash.slice(1);
let yo = sessionStorage.getItem('yo');
if (!yo) sessionStorage.setItem('yo', yo = [...crypto.getRandomValues(new Uint32Array(3))].join('-'));
let peer = null, con = null, nombre = '', activo = false, ultimo = 0, jugador = null, muerto = false, reintento = 0, presentar = 0;
// Los disparos, minas y botones van como contadores: si se pierde un mensaje, llegan en el siguiente.
// q numera los mensajes para que la pantalla descarte los atrasados.
const m = { q: 0, mx: 0, my: 0, ax: 0, ay: 0, f: 0, n: 0, s: 0, c: 0, p: 0 };
$('nombre').value = localStorage.getItem('nombre-tanques') || '';

/* ---------- Envío ---------- */
const directo = new Directo(x => con?.send({ rtc: x }), atender);
let enviado = '', porDirecto = 0, porRele = 0, repes = 0;
// Por el canal directo, hasta 60 veces por segundo. Por internet, 25, y si va el directo solo lo importante y un latido.
function enviar(ya = false) {
  if (!activo) return;
  const t = performance.now(), d = [m.mx, m.my, m.ax, m.ay, m.f, m.n, m.s, m.c, m.p].join(), cambia = d !== enviado, vivo = directo.vivo();
  const a = ya || t - porDirecto >= (cambia ? 15 : 60);
  const b = ya || t - porRele >= (vivo ? 1000 : cambia ? 40 : repes < 3 ? 100 : 350);
  if (!a && !b) return;
  m.q++;
  if (a) { porDirecto = t; directo.enviar(m); }
  if (b) { porRele = t; repes = cambia || ya ? 0 : repes + 1; if (con?.open) con.send({ ...m }); }
  if (b || vivo) enviado = d;
}
setInterval(enviar, 15);

/* ---------- Palancas ---------- */
const R = 50;
function palanca(id, alMover, alSoltar) {
  const zona = $(id);
  let dedo = null, cx = 0, cy = 0;
  const poner = (bx, by, x, y) => { for (const [k, v] of Object.entries({ bx, by, x, y })) zona.style.setProperty('--' + k, v + 'px'); };
  const soltar = dispara => {
    if (dedo === null) return;
    dedo = null;
    poner(0, 0, 0, 0);
    zona.classList.remove('apuntando');
    alSoltar(dispara);
  };
  const pintar = (x, y) => { const q = zona.getBoundingClientRect(); poner(cx - q.left - q.width / 2, cy - q.top - q.height / 2, x * R, y * R); };
  // La palanca nace donde se apoya el pulgar y lo sigue si se sale.
  zona.onpointerdown = e => {
    if (dedo !== null) return;
    dedo = e.pointerId; cx = e.clientX; cy = e.clientY;
    try { zona.setPointerCapture(dedo); } catch {}
    zona.classList.add('apuntando');
    pintar(0, 0);
  };
  zona.onpointermove = e => {
    if (e.pointerId !== dedo) return;
    let x = (e.clientX - cx) / R, y = (e.clientY - cy) / R;
    const l = Math.hypot(x, y);
    if (l > 1) { cx += (x - x / l) * R; cy += (y - y / l) * R; x /= l; y /= l; }
    pintar(x, y);
    alMover(x, y);
  };
  zona.onpointerup = e => { if (e.pointerId === dedo) soltar(true); };
  zona.onpointercancel = zona.onlostpointercapture = e => { if (e.pointerId === dedo) soltar(false); };
  return () => soltar(false);
}
const red = v => Math.round(v * 50) / 50;
// Zona muerta del 16 %, a tope al 70 % del recorrido y, casi recto, recto del todo (para los pasillos).
const soltarMover = palanca('mover', (x, y) => {
  const l = Math.hypot(x, y), v = Math.max(0, Math.min(1, (l - 0.16) / 0.54));
  if (v) {
    if (Math.abs(y) < l * 0.13) { x = Math.sign(x) * l; y = 0; } else if (Math.abs(x) < l * 0.13) { y = Math.sign(y) * l; x = 0; }
    x = x / l * v; y = y / l * v;
  } else x = y = 0;
  const para = !x && !y && (m.mx || m.my);
  m.mx = red(x); m.my = red(y);
  enviar(!!para);
}, () => { m.mx = m.my = 0; enviar(true); });
const soltarApuntar = palanca('apuntar', (x, y) => {
  const l = Math.hypot(x, y);
  if (l > 0.3) { m.ax = +(x / l).toFixed(3); m.ay = +(y / l).toFixed(3); enviar(); }
}, dispara => { if (dispara) { m.f++; destello($('apuntar')); enviar(true); } });
function destello(el) { el.classList.remove('pum'); void el.offsetWidth; el.classList.add('pum'); navigator.vibrate?.(15); }
$('mina').onpointerdown = () => { m.n++; destello($('mina')); enviar(true); };
$('op0').onpointerdown = () => { m.s++; enviar(true); };
$('op1').onpointerdown = () => { m.c++; enviar(true); };
$('pausa').onpointerdown = e => { e.preventDefault(); m.p++; enviar(true); };
// Safari: ni zoom, ni desplazamiento, ni «atrás» desde el borde mientras se juega.
for (const e of ['touchstart', 'touchmove', 'touchend']) $('pad').addEventListener(e, v => v.preventDefault(), { passive: false });
for (const e of ['gesturestart', 'contextmenu', 'dblclick']) document.addEventListener(e, v => v.preventDefault());

/* ---------- Conexión ---------- */
function estado(t) { $('quien').textContent = t; $('estado').textContent = t; }
function pintarBarra() {
  if (jugador === null) return;
  $('quien').textContent = nombre + (muerto ? ' · ¡Tocado! Vuelves en el siguiente intento' : directo.vivo() ? ' · directo' : ' · por internet');
}
setInterval(pintarBarra, 500);
function atender(d) {
  if (!d || typeof d !== 'object') return;
  ultimo = Date.now();
  if (d.rtc) return directo.senal(d.rtc);
  if (d.lleno) { activo = false; cortar(); return estado('Ya hay cuatro jugadores. Recarga cuando salga uno.'); }
  if (![0, 1, 2, 3].includes(d.jugador) || !Array.isArray(d.opciones)) return;
  clearInterval(presentar);
  if (jugador !== d.jugador) { document.body.classList.remove('j' + jugador); document.body.classList.add('j' + d.jugador); }
  if (d.muerto && !muerto) navigator.vibrate?.([120, 60, 200]);
  jugador = d.jugador; muerto = !!d.muerto;
  const carga = '●'.repeat(Math.max(0, d.balas | 0)) + '○'.repeat(Math.max(0, 5 - (d.balas | 0)));
  if ($('balas').textContent !== carga) $('balas').textContent = carga;
  const mina = 'Mina ' + Math.max(0, d.minas | 0);
  if ($('mina').textContent !== mina) { $('mina').textContent = mina; $('mina').classList.toggle('vacia', !(d.minas > 0)); }
  const bajas = '✕ ' + (d.bajas | 0);
  if ($('bajas').textContent !== bajas) $('bajas').textContent = bajas;
  $('alta').classList.add('oculto');
  document.body.classList.toggle('menu', d.opciones.length > 0);
  ['op0', 'op1'].forEach((id, k) => { $(id).classList.toggle('oculto', !d.opciones[k]); if ($(id).textContent !== (d.opciones[k] || '')) $(id).textContent = d.opciones[k] || ''; });
  pintarBarra();
}
function cortar() {
  const p = peer;
  peer = con = null;
  clearInterval(presentar);
  directo.cerrar();
  document.body.classList.remove('j' + jugador);
  jugador = null;
  p?.destroy();
}
let llamadas = 0, proxima = 0;
function enlazar() {
  clearTimeout(reintento);
  cortar();
  const p = peer = new Peer();
  ultimo = Date.now();
  const caido = () => { if (p !== peer) return; cortar(); estado('Reconectando… deja el juego abierto en el ordenador.'); reintento = setTimeout(enlazar, 1500); };
  p.on('open', () => {
    const c = con = p.connect('tanques-' + sala);
    c.on('open', () => {
      const hola = () => c.send({ id: yo, nombre, f: m.f, n: m.n, s: m.s, c: m.c, p: m.p });
      hola();
      presentar = setInterval(hola, 1000);
      llamadas = 0; proxima = Date.now();
    });
    c.on('data', d => { if (p === peer) atender(d); });
    c.on('close', caido);
  });
  p.on('error', caido);
}
setInterval(() => {
  if (!activo || !peer || document.hidden) return;
  if (Date.now() - ultimo > (jugador === null ? 10000 : 4500)) return enlazar();
  // Intenta el canal directo al entrar y, si no va, de vez en cuando por si cambia de red.
  if (jugador !== null && con?.open && !directo.vivo() && Date.now() >= proxima) { proxima = Date.now() + (llamadas++ < 3 ? 12000 : 60000); directo.llamar(); }
}, 300);
function despertar() {
  if (!activo) return;
  navigator.wakeLock?.request('screen').catch(() => {});
  if (!peer) return enlazar();
  const t = Date.now();
  setTimeout(() => { if (activo && !document.hidden && ultimo < t) enlazar(); }, 1500);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return despertar();
  soltarMover(); soltarApuntar(); // al bloquear el móvil, el tanque se para y no dispara
});
addEventListener('online', despertar);
addEventListener('pagehide', () => { soltarMover(); peer?.destroy(); });
addEventListener('pageshow', e => { if (e.persisted && activo) enlazar(); });
$('entrar').onclick = () => {
  if (!/^[0-9a-f]{32}$/.test(sala)) return estado('Entra escaneando el QR de la pantalla.');
  nombre = $('nombre').value.trim() || 'Jugador';
  localStorage.setItem('nombre-tanques', nombre);
  activo = true;
  $('nombre').blur();
  navigator.wakeLock?.request('screen').catch(() => {});
  estado('Conectando…');
  enlazar();
};
$('nombre').onkeydown = e => { if (e.key === 'Enter') $('entrar').click(); };
