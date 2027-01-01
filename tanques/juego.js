const $ = id => document.getElementById(id);
const AN = 22, AL = 13, R = 0.38, EXPLOSION = 1.6;
const COLORES = ['#ff8163', '#62ccff', '#7ee2a8', '#f49ad5'];
const SALIDAS = [[1.5, 4.5], [1.5, 8.5], [1.5, 2.5], [1.5, 10.5]];
// vel: casillas/s · bala: velocidad · reb: rebotes · max: balas a la vez · cad: s entre tiros · error: puntería
const TIPOS = {
  torreta:  { color: '#b59b72', vel: 0,   bala: 4.5, reb: 1, max: 1, cad: 2.8, error: 0.22, giro: 1.2, nombre: 'Torreta' },
  patrulla: { color: '#9aa0ad', vel: 1.2, bala: 4.5, reb: 1, max: 1, cad: 2.4, error: 0.16, giro: 2, nombre: 'Patrulla' },
  cohete:   { color: '#1f7f78', vel: 1.0, bala: 8.5, reb: 0, max: 1, cad: 2.4, error: 0.08, giro: 2.5, nombre: 'Cohete' },
  minador:  { color: '#e8c93a', vel: 2.4, bala: 4.5, reb: 1, max: 1, cad: 3,   error: 0.18, giro: 3, minas: true, nombre: 'Minador' },
  cazador:  { color: '#a8132e', vel: 1.8, bala: 5.5,  reb: 1, max: 2, cad: 1.2, error: 0.1, giro: 4, persigue: true, esquiva: true, nombre: 'Cazador' },
  franco:   { color: '#f7f3e8', vel: 0,   bala: 8,   reb: 2, max: 2, cad: 1.9, error: 0.01, giro: 3.5, nombre: 'Francotirador' },
  fantasma: { color: '#bfe6ff', vel: 1.5, bala: 5,   reb: 1, max: 1, cad: 2.2, error: 0.12, giro: 3, minas: true, invisible: true, nombre: 'Fantasma' },
  sombra:   { color: '#2a2633', vel: 2.3, bala: 8.5, reb: 0, max: 2, cad: 1.4, error: 0.08, giro: 4, persigue: true, esquiva: true, nombre: 'Sombra' }
};

/* ---------- Móviles ---------- */
let sala = sessionStorage.getItem('sala-tanques');
if (!/^[0-9a-f]{32}$/.test(sala)) {
  sala = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem('sala-tanques', sala);
}
const qr = qrcode(0, 'M');
qr.addData(new URL('mando.html#' + sala, location.href).href); qr.make();
$('qr').innerHTML = qr.createSvgTag({ scalable: true, margin: 0 });

const jugadores = [null, null, null, null];
const limpio = s => String(s).replace(/[<>&"]/g, '').slice(0, 12);
const eje = v => Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
// Quien pierde la conexión recupera su tanque tal como estaba (también si ya lo habían tocado en este intento).
const ausentes = new Map();
const peer = new Peer('tanques-' + sala);
peer.on('open', () => $('aviso').textContent = '');
peer.on('error', () => $('aviso').textContent = 'Sin conexión para los móviles. Comprueba internet.');
peer.on('connection', con => {
  let j = null;
  const plazo = setTimeout(() => con.close(), 8000);
  con.on('data', d => {
    if (j) return j.con === con && mando(j, d);
    if (typeof d?.id !== 'string' || typeof d.nombre !== 'string') return;
    clearTimeout(plazo);
    let i = jugadores.findIndex(x => x?.id === d.id);
    if (i < 0) i = jugadores.indexOf(null);
    if (i < 0) { con.send({ lleno: true }); return setTimeout(() => con.close(), 1500); }
    const antes = jugadores[i], fuera = ausentes.get(d.id);
    // Los contadores se toman de partida: lo pulsado antes de reconectar no vuelve a disparar.
    const este = j = jugadores[i] = { i, id: d.id, nombre: limpio(d.nombre) || 'Jugador', con, ultimo: Date.now(), q: -1, mx: 0, my: 0, ax: antes?.ax ?? 1, ay: antes?.ay ?? 0, tiros: 0, pend: 0, f: d.f | 0, n: d.n | 0, s: d.s | 0, c: d.c | 0, p: d.p | 0 };
    j.directo = new Directo(x => con.send({ rtc: x }), x => jugadores[i] === este && mando(este, x));
    if (antes) { const vieja = antes.con; antes.con = null; antes.directo.cerrar(); vieja?.close(); }
    ausentes.delete(d.id);
    if (!tanques.some(t => t.jugador === i) && fase !== 'sala') {
      if (fuera?.ronda === ronda) tanques.push(Object.assign(fuera.t, { jugador: i, color: COLORES[i], escudo: 2 }));
      else nacer(i);
    }
    if (pausa === 'auto') pausar(false);
    avisar(j); pintarLista();
  });
  con.on('close', () => { if (j && j.con === con) salir(j); });
});
addEventListener('pagehide', () => peer.destroy());
addEventListener('pageshow', e => e.persisted && location.reload());

function mando(j, d) {
  if (!d || typeof d !== 'object') return;
  j.ultimo = Date.now();
  if (d.rtc) return j.directo.senal(d.rtc);
  if (d.id !== undefined) return avisar(j);
  // Cada mensaje puede llegar por dos caminos y desordenado: solo vale si es más nuevo que el último.
  if (!(d.q > j.q)) return;
  j.q = d.q;
  j.mx = eje(d.mx); j.my = eje(d.my);
  if (eje(d.ax) || eje(d.ay)) { j.ax = eje(d.ax); j.ay = eje(d.ay); }
  const pulsa = k => { const v = d[k] | 0, mas = Math.max(0, v - j[k]); j[k] = Math.max(j[k], v); return mas; };
  const tiros = pulsa('f'), mina = pulsa('n'), t = tanques.find(x => x.jugador === j.i);
  if (t?.vivo && fase === 'juego' && !pausa) {
    if (tiros) { j.tiros = Math.min(2, j.tiros + tiros); j.pend = 0.5; tirar(j, t); }
    if (mina) minar(t);
  }
  if (pulsa('s')) elegir(0);
  if (pulsa('c')) elegir(1);
  // Botón de pausa del móvil.
  if (pulsa('p')) { if (pausa) pausar(false); else pausar('mano'); }
}
// Dos toques muy seguidos no pierden el segundo tiro: espera a que el cañón esté listo.
function tirar(j, t) {
  if (!j.tiros || t.espera > 0) return;
  t.torre = Math.atan2(j.ay, j.ax);
  if (disparar(t)) j.tiros--;
}
const noticia = j => {
  const t = tanques.find(x => x.jugador === j.i);
  return { jugador: j.i, opciones: opciones().map(o => o.texto), muerto: !!t && !t.vivo, balas: t ? 5 - balas.filter(b => b.de === t).length : 5, minas: t ? 2 - minas.filter(m => m.de === t).length : 2, bajas: j.bajas };
};
const avisar = j => j.con?.send(noticia(j));
const avisarTodos = () => jugadores.forEach(j => j && avisar(j));
function salir(j) {
  const con = j.con, t = tanques.find(t => t.jugador === j.i);
  j.con = null; con?.close(); j.directo.cerrar();
  if (t) ausentes.set(j.id, { ronda, t });
  jugadores[j.i] = null;
  tanques = tanques.filter(o => o !== t);
  pintarLista();
  if (fase === 'juego' && !pausa && !jugadores.some(Boolean)) pausar('auto');
}
setInterval(() => {
  for (const j of jugadores) {
    if (!j) continue;
    if (Date.now() - j.ultimo > 7000) salir(j);
    else avisar(j);
  }
  pintarLista();
}, 700);
// Latido por el canal directo: el móvil nota enseguida si se corta y vuelve a internet.
setInterval(() => jugadores.forEach(j => j?.directo.enviar(noticia(j))), 130);
const via = j => j.directo.vivo() ? 'directo' : 'por internet';
let listaAntes = '';
function pintarLista() {
  const html = jugadores.map((j, i) => `<div class="plaza j${i} ${j ? 'llena' : ''}">${j ? `${j.nombre}<small>${via(j)}</small>` : 'Jugador ' + (i + 1)}</div>`).join('');
  if (html !== listaAntes) $('lista').innerHTML = listaAntes = html;
  $('seguir').disabled = $('otra').disabled = !jugadores.some(Boolean);
}

/* ---------- Mundo ---------- */
let mapa, tanques = [], balas = [], minas = [], chispas = [], nivel = 0, vidas = 3, fase = 'sala', reloj = 0, vivosNivel = null, pausa = false, ronda = 0, temblor = 0, avisos = [];
const solido = (x, y) => x < 0 || y < 0 || x >= AN || y >= AL || mapa[y | 0][x | 0] > 0;
function choca(x, y, r) {
  if (x < r || y < r || x > AN - r || y > AL - r) return true;
  for (let cy = (y - r) | 0; cy <= (y + r) | 0; cy++)
    for (let cx = (x - r) | 0; cx <= (x + r) | 0; cx++)
      if (mapa[cy]?.[cx] && Math.hypot(x - Math.max(cx, Math.min(x, cx + 1)), y - Math.max(cy, Math.min(y, cy + 1))) < r) return true;
  return false;
}
function nacer(i) {
  const [x, y] = SALIDAS[i];
  tanques = tanques.filter(t => t.jugador !== i);
  tanques.push({ jugador: i, x, y, ang: 0, torre: 0, color: COLORES[i], vel: 2.7, bala: 6, reb: 1, max: 5, cad: 0.22, espera: 0, vivo: true, escudo: 2 });
}
function cargar(repetir) {
  const n = NIVELES[nivel], d = nivel / (NIVELES.length - 1);
  ronda++; ausentes.clear();
  mapa = Array.from({ length: AL }, () => Array(AN).fill(0));
  for (const [x, y, w, h, t] of n.m) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) mapa[j][i] = t;
  if (!repetir) vivosNivel = n.e.map(() => true);
  // Los enemigos ya destruidos no vuelven al repetir el nivel.
  tanques = n.e.flatMap(([tipo, x, y], k) => vivosNivel[k] ? [{ ...duro(TIPOS[tipo], d), tipo, k, x, y, ang: Math.PI, torre: Math.PI, objetivo: null, espera: 1.5 + Math.random(), pensar: 0, meta: null, cambio: 0, mina: 3, vivo: true, escudo: 0 }] : []);
  jugadores.forEach(j => j && nacer(j.i));
  balas = []; minas = []; chispas = []; avisos = [];
}
// El mismo tanque enemigo es algo más torpe al principio y más fino hacia el nivel 100.
const duro = (t, d) => ({ ...t, vel: t.vel * (0.85 + 0.25 * d), cad: t.cad * (1.3 - 0.5 * d), error: t.error * (1.5 - 0.9 * d) });
function disparar(t) {
  if (t.espera > 0 || balas.filter(b => b.de === t).length >= t.max) return false;
  t.espera = t.cad;
  balas.push({ x: t.x, y: t.y, vx: Math.cos(t.torre) * t.bala, vy: Math.sin(t.torre) * t.bala, reb: t.reb, de: t, fuera: false, vida: 7 });
  t.fogonazo = performance.now() + 90;
  fx(t.bala > 7 ? 'cohete' : 'tiro');
  if (t.invisible) t.visto = performance.now() + 500;
  return true;
}
function minar(t) {
  if (minas.filter(m => m.de === t).length >= 2) return;
  minas.push({ x: t.x, y: t.y, t: 8, de: t, armada: false });
  fx('mina');
}
function particulas(x, y, color, n) {
  const azar = (a, b) => a + Math.random() * (b - a);
  const suelta = (tipo, vel, t, r, col = color) => { const a = azar(0, 7); chispas.push({ tipo, x, y, vx: Math.cos(a) * vel, vy: Math.sin(a) * vel, t, dura: t, r, color: col }); };
  for (let i = 0; i < n; i++) suelta('chispa', azar(1, 6), azar(0.25, 0.75), azar(0.04, 0.11));
  if (n < 30) return;
  // Explosión grande: fogonazo, onda, bolas de fuego, humo, marca en el suelo y sacudida.
  suelta('luz', 0, 0.25, 2.4); suelta('onda', 0, 0.35, n > 30 ? EXPLOSION : 1.1); suelta('marca', 0, 1, n > 30 ? 1 : 0.65);
  for (let i = 0; i < 14; i++) suelta('fuego', azar(0.3, 2.6), azar(0.2, 0.5), azar(0.2, 0.45));
  for (let i = 0; i < 10; i++) suelta('humo', azar(0.2, 1.1), azar(0.6, 1.3), azar(0.2, 0.4));
  temblor = Math.max(temblor, n > 30 ? 0.22 : 0.12);
}
function destruir(t, por) {
  if (!t.vivo || t.escudo > 0) return;
  t.vivo = false;
  particulas(t.x, t.y, t.color, 30);
  fx('explosion');
  chispas.push({ tipo: 'cruz', x: t.x, y: t.y, vx: 0, vy: 0, t: 1, dura: 1, r: 1, color: t.color });
  if (t.tipo) {
    vivosNivel[t.k] = false;
    const j = por && por.jugador !== undefined && jugadores[por.jugador];
    if (j) { j.bajas++; rotulo(t.x, t.y, '+1 ' + j.nombre, COLORES[j.i]); }
  } else rotulo(t.x, t.y, '¡Tocado!', t.color);
}
const rotulo = (x, y, texto, color) => avisos.push({ x, y, texto, color, t: 1.3 });
function estallar(m) {
  if (m.fuera) return;
  m.fuera = true;
  particulas(m.x, m.y, '#ffc83d', 40);
  fx('explosion');
  for (const t of tanques) if (t.vivo && Math.hypot(t.x - m.x, t.y - m.y) < EXPLOSION) destruir(t, m.de);
  for (let y = 0; y < AL; y++) for (let x = 0; x < AN; x++)
    if (mapa[y][x] === 2 && Math.hypot(x + 0.5 - m.x, y + 0.5 - m.y) < EXPLOSION) { mapa[y][x] = 0; particulas(x + 0.5, y + 0.5, '#d99a5b', 8); }
  for (const o of minas) if (!o.fuera && Math.hypot(o.x - m.x, o.y - m.y) < EXPLOSION) estallar(o);
}
// Avanza una bala un paso corto rebotando en muros; devuelve false cuando se acaba.
function avanzar(b, dt) {
  const nx = b.x + b.vx * dt;
  if (solido(nx, b.y)) { if (b.reb-- <= 0) return false; b.vx = -b.vx; } else b.x = nx;
  const ny = b.y + b.vy * dt;
  if (solido(b.x, ny)) { if (b.reb-- <= 0) return false; b.vy = -b.vy; } else b.y = ny;
  return true;
}

/* ---------- Enemigos ---------- */
// ¿A quién daría un tiro con este ángulo?
function traza(t, ang) {
  const b = { x: t.x, y: t.y, vx: Math.cos(ang), vy: Math.sin(ang), reb: t.reb };
  let fuera = false;
  for (let d = 0; d < 34; d += 0.15) {
    if (!avanzar(b, 0.15)) return null;
    if (!fuera && Math.hypot(b.x - t.x, b.y - t.y) > R + (t.tipo ? 0.4 : 0.15)) fuera = true;
    if (!fuera) continue;
    for (const o of tanques) if (o.vivo && Math.hypot(o.x - b.x, o.y - b.y) < R + (t.tipo && o.tipo ? 0.35 : 0.08)) return o; // margen con los suyos, que se mueven
  }
  return null;
}
function camino(t, o) {
  const ini = (t.y | 0) * AN + (t.x | 0), fin = (o.y | 0) * AN + (o.x | 0), de = new Map([[fin, fin]]), cola = [fin];
  for (let k = 0; k < cola.length; k++) {
    const c = cola[k], x = c % AN, y = (c / AN) | 0;
    if (c === ini) { const s = de.get(c); return [s % AN + 0.5, ((s / AN) | 0) + 0.5]; }
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const n = ny * AN + nx;
      if (nx >= 0 && ny >= 0 && nx < AN && ny < AL && !mapa[ny][nx] && !de.has(n)) { de.set(n, c); cola.push(n); }
    }
  }
  return null;
}
// Siguiente casilla hacia el sitio a salvo más cercano, o null si no hay.
function salida(t, riesgo) {
  const ini = (t.y | 0) * AN + (t.x | 0), de = new Map([[ini, ini]]), cola = [ini];
  for (let k = 0; k < cola.length && k < 60; k++) {
    let c = cola[k];
    const x = c % AN, y = (c / AN) | 0;
    if (!riesgo(x + 0.5, y + 0.5)) { while (de.get(c) !== ini) c = de.get(c); return [c % AN + 0.5, ((c / AN) | 0) + 0.5]; }
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const n = ny * AN + nx;
      if (nx >= 0 && ny >= 0 && nx < AN && ny < AL && !mapa[ny][nx] && !de.has(n)) { de.set(n, c); cola.push(n); }
    }
  }
  return null;
}
function pensar(t, dt) {
  const presas = tanques.filter(o => o.vivo && o.jugador !== undefined);
  if (!presas.length) return;
  const cerca = presas.reduce((a, b) => Math.hypot(a.x - t.x, a.y - t.y) < Math.hypot(b.x - t.x, b.y - t.y) ? a : b);
  if ((t.pensar -= dt) <= 0) {
    t.pensar = 0.25 + Math.random() * 0.15;
    const directo = Math.atan2(cerca.y - t.y, cerca.x - t.x);
    let ang = null;
    if (traza(t, directo)?.jugador !== undefined) ang = directo;
    else if (t.reb) {
      const inicio = Math.random() * 7, pasos = t.tipo === 'franco' ? 144 : 24;
      for (let i = 0; i < pasos && ang === null; i++) { const a = inicio + i * 2 * Math.PI / pasos; if (traza(t, a)?.jugador !== undefined) ang = a; }
    }
    t.seguro = ang !== null;
    t.objetivo = ang === null ? directo : ang + (Math.random() - 0.5) * 2 * t.error;
  }
  if (t.objetivo !== null) {
    const dif = Math.atan2(Math.sin(t.objetivo - t.torre), Math.cos(t.objetivo - t.torre));
    t.torre += Math.max(-t.giro * dt, Math.min(t.giro * dt, dif));
    if (t.seguro && Math.abs(dif) < 0.04) {
      const dado = traza(t, t.torre);
      if (!dado || dado.jugador !== undefined) disparar(t);
    }
  }
  if (!t.vel) return;
  let vx = 0, vy = 0;
  const zona = EXPLOSION + 0.5, riesgo = (x, y) => minas.some(m => !m.fuera && Math.hypot(m.x - x, m.y - y) < zona);
  const bala = t.esquiva && balas.find(b => b.de !== t && Math.hypot(b.x - t.x, b.y - t.y) < 3 && (t.x - b.x) * b.vx + (t.y - b.y) * b.vy > 0);
  const huye = riesgo(t.x, t.y);
  let p;
  if (huye) { const d = salida(t, riesgo); if (d) { vx = d[0] - t.x; vy = d[1] - t.y; } }
  else if (bala) { const lado = (t.x - bala.x) * bala.vy - (t.y - bala.y) * bala.vx > 0 ? 1 : -1; vx = bala.vy * lado; vy = -bala.vx * lado; }
  else if (t.persigue && Math.hypot(cerca.x - t.x, cerca.y - t.y) > 4.5 && (p = camino(t, cerca)) && !riesgo(...p)) { vx = p[0] - t.x; vy = p[1] - t.y; }
  else {
    if ((t.cambio -= dt) <= 0 || !t.meta) { t.cambio = 0.8 + Math.random() * 1.5; const a = Math.random() * 7; t.meta = [Math.cos(a), Math.sin(a)]; }
    [vx, vy] = t.meta;
  }
  const l = Math.hypot(vx, vy);
  if (l > 0.01) {
    vx /= l; vy /= l;
    if (!huye && riesgo(t.x + vx * 0.3, t.y + vy * 0.3) || !mover(t, vx * t.vel * dt, vy * t.vel * dt)) t.meta = null;
  }
  if (t.minas && (t.mina -= dt) <= 0) {
    t.mina = 3.5 + Math.random() * 3;
    if (!tanques.some(o => o !== t && o.vivo && o.tipo && Math.hypot(o.x - t.x, o.y - t.y) < 2.5) && salida(t, (x, y) => riesgo(x, y) || Math.hypot(x - t.x, y - t.y) < zona)) minar(t);
  }
}
function mover(t, dx, dy) {
  const libre = (x, y) => !choca(x, y, R) && !tanques.some(o => o !== t && o.vivo && Math.hypot(o.x - x, o.y - y) < R * 1.8 && Math.hypot(o.x - x, o.y - y) < Math.hypot(o.x - t.x, o.y - t.y));
  const x0 = t.x, y0 = t.y, l = Math.hypot(dx, dy);
  // Por ejes, para deslizarse por los muros; pegado a ellos apura el hueco que quede.
  for (const f of [1, 0.5, 0.25]) if (dx && libre(t.x + dx * f, t.y)) { t.x += dx * f; break; }
  for (const f of [1, 0.5, 0.25]) if (dy && libre(t.x, t.y + dy * f)) { t.y += dy * f; break; }
  // Enganchado en una esquina: si desplazándose un poco de lado pasa, se desplaza solo.
  if (Math.hypot(t.x - x0, t.y - y0) < l * 0.35) {
    const h = Math.abs(dx) > Math.abs(dy), s = Math.sign(h ? dx : dy) * 0.1;
    buscar: for (let k = 0.05; k <= 0.5; k += 0.05) for (const q of [k, -k]) {
      const u = Math.sign(q) * Math.min(l, k);
      if (h ? libre(t.x + s, t.y + q) && libre(t.x, t.y + u) : libre(t.x + q, t.y + s) && libre(t.x + u, t.y)) { if (h) t.y += u; else t.x += u; break buscar; }
    }
  }
  const movido = Math.hypot(t.x - x0, t.y - y0) > l * 0.1;
  if (movido) t.ang = Math.atan2(t.y - y0, t.x - x0);
  return movido;
}

/* ---------- Partida ---------- */
function opciones() {
  const cero = { texto: 'Empezar de cero', nivel: 0 };
  if (pausa) return [{ texto: 'Seguir', nivel: -1 }, cero];
  if (fase === 'sala') return tope > 0 ? [{ texto: 'Continuar · nivel ' + (tope + 1), nivel: tope }, cero] : [{ texto: 'Empezar', nivel: 0 }];
  if (fase === 'derrota') return [{ texto: 'Repetir nivel ' + (nivel + 1), nivel }, cero];
  return fase === 'victoria' ? [cero] : [];
}
function elegir(k) {
  const o = opciones()[k];
  if (!o || !jugadores.some(Boolean)) return;
  if (o.nivel < 0) return pausar(false);
  pausa = false; nivel = o.nivel; vidas = 3;
  jugadores.forEach(j => j && (j.bajas = 0));
  intro();
}
// 'auto': se han ido todos los móviles y se sigue solo cuando vuelva uno.
function pausar(v) {
  if (v && fase !== 'juego') return;
  pausa = v;
  if (v) return cartel('Pausa', v === 'auto' ? 'Se ha perdido la conexión con los móviles. Al volver, sigue la partida.' : 'También podéis entrar ahora con el QR.', { qr: true });
  $('cartel').classList.add('oculto');
  for (const t of tanques) if (!t.tipo) t.escudo = 2;
  avisarTodos();
}
const tanteo = () => jugadores.filter(Boolean).sort((a, b) => b.bajas - a.bajas).map(j => `${j.nombre} ${j.bajas}`).join('   ·   ');
function cartel(titulo, texto, { qr = false, velo = false } = {}) {
  $('cartel').classList.remove('oculto');
  $('cartel').classList.toggle('velo', velo);
  $('titulo').textContent = titulo;
  $('texto').textContent = texto;
  $('qr').classList.toggle('oculto', !qr);
  $('lista').classList.toggle('oculto', !qr);
  ['seguir', 'otra'].forEach((id, k) => {
    const o = opciones()[k];
    $(id).classList.toggle('oculto', !o);
    $(id).textContent = o?.texto || '';
  });
  avisarTodos();
}
let tope = Math.max(0, Math.min(NIVELES.length - 1, localStorage.getItem('nivel-tanques') | 0));
function intro(repetir, extra) {
  cargar(repetir);
  fase = 'intro'; reloj = 2.5;
  if (nivel > tope) localStorage.setItem('nivel-tanques', tope = nivel);
  const vivos = tanques.filter(t => t.tipo), n = vivos.length;
  cartel('Nivel ' + (nivel + 1), `${n} ${n === 1 ? 'enemigo' : 'enemigos'}: ${[...new Set(vivos.map(t => t.nombre))].join(', ')} · Vidas: ${vidas}${extra ? ' · ¡Vida extra!' : ''}`, { velo: true });
  fx('nivel');
}
$('seguir').onclick = () => elegir(0);
$('otra').onclick = () => elegir(1);
$('lienzo').onclick = () => pausar('mano');
addEventListener('keydown', e => {
  if (e.repeat || !['Escape', ' ', 'p'].includes(e.key) || e.target.tagName === 'BUTTON') return;
  e.preventDefault();
  if (pausa === 'mano') pausar(false); else if (!pausa) pausar('mano');
});

function paso(dt) {
  if (pausa) return;
  avisos = avisos.filter(a => (a.t -= dt) > 0);
  if (fase === 'intro') { if ((reloj -= dt) <= 0) { fase = 'juego'; fx('ya'); rotulo(AN / 2, AL / 2, '¡YA!', '#ffc83d'); $('cartel').classList.add('oculto'); if (!jugadores.some(Boolean)) pausar('auto'); } return; }
  for (const c of chispas) { c.x += c.vx * dt; c.y += c.vy * dt; c.t -= dt; }
  chispas = chispas.filter(c => c.t > 0);
  if (fase === 'superado') {
    if ((reloj -= dt) > 0) return;
    if (++nivel >= NIVELES.length) { nivel = NIVELES.length - 1; fase = 'victoria'; return cartel('¡Victoria!', 'Habéis superado los ' + NIVELES.length + ' niveles. Tanques destruidos: ' + tanteo(), { qr: true }); }
    const extra = nivel % 3 === 0;
    if (extra) { vidas++; fx('vida'); } // vida extra cada tres niveles
    return intro(false, extra);
  }
  if (fase === 'caidos') {
    if ((reloj -= dt) > 0) return;
    if (--vidas > 0) return intro(true);
    fase = 'derrota';
    fx('caidos');
    return cartel('Fin de la partida', 'Sin vidas en el nivel ' + (nivel + 1) + '. Tanques destruidos: ' + tanteo(), { qr: true });
  }
  if (fase !== 'juego' || !jugadores.some(Boolean)) return;
  for (const t of tanques) {
    if (!t.vivo) continue;
    t.espera -= dt; t.escudo -= dt;
    if (t.tipo) pensar(t, dt);
    else {
      const j = jugadores[t.jugador], l = Math.hypot(j.mx, j.my);
      // La torre va suave entre mensajes; al disparar se pone exacta.
      const dif = Math.atan2(j.ay, j.ax) - t.torre;
      t.torre += Math.atan2(Math.sin(dif), Math.cos(dif)) * (1 - Math.exp(-35 * dt));
      if (j.tiros && (j.pend -= dt) <= 0) j.tiros = 0;
      tirar(j, t);
      // Sin noticias del móvil (bloqueado o sin cobertura) el tanque se para.
      if (l > 0.02 && Date.now() - j.ultimo < 800) mover(t, j.mx / Math.max(1, l) * t.vel * dt, j.my / Math.max(1, l) * t.vel * dt);
    }
  }
  for (const b of balas) {
    b.vida -= dt;
    for (let k = 0; k < 4 && !b.fuera2; k++) {
      const reb = b.reb;
      if (!avanzar(b, dt / 4) || b.vida <= 0) { b.fuera2 = true; particulas(b.x, b.y, '#fff4df', 5); fx('choque'); break; }
      if (b.reb !== reb) { particulas(b.x, b.y, '#ffe27a', 4); fx('rebote'); }
      if (!b.fuera && Math.hypot(b.x - b.de.x, b.y - b.de.y) > R + 0.15) b.fuera = true;
      const t = tanques.find(o => o.vivo && (o !== b.de || b.fuera) && Math.hypot(o.x - b.x, o.y - b.y) < R + 0.08);
      if (t) { b.fuera2 = true; destruir(t, b.de); particulas(b.x, b.y, '#fff4df', 5); break; }
      const m = minas.find(o => !o.fuera && (o.armada || o.de !== b.de) && Math.hypot(o.x - b.x, o.y - b.y) < 0.35);
      if (m) { b.fuera2 = true; estallar(m); break; }
      const otra = balas.find(o => o !== b && !o.fuera2 && Math.hypot(o.x - b.x, o.y - b.y) < 0.24);
      if (otra) { b.fuera2 = otra.fuera2 = true; particulas(b.x, b.y, '#fff4df', 10); fx('choque'); }
    }
  }
  balas = balas.filter(b => !b.fuera2);
  for (const m of minas) {
    if (m.fuera) continue;
    const antesT = m.t;
    m.t -= dt;
    if (m.t < 2 && (antesT * 4 | 0) !== (m.t * 4 | 0)) fx('pitido');
    // Se arma cuando quien la puso se ha apartado; entonces salta si se acerca otro.
    if (!m.armada && Math.hypot(m.de.x - m.x, m.de.y - m.y) > 1.2) m.armada = true;
    const pisada = m.armada && m.t < 6.5 && tanques.some(t => t.vivo && !!t.tipo !== !!m.de.tipo && Math.hypot(t.x - m.x, t.y - m.y) < 0.9);
    if (m.t <= 0 || pisada) estallar(m);
  }
  minas = minas.filter(m => !m.fuera);
  if (!tanques.some(t => t.tipo && t.vivo)) { fase = 'superado'; reloj = 3; fx('superado'); cartel('¡Nivel superado!', 'Tanques destruidos: ' + tanteo(), { velo: true }); }
  else if (!tanques.some(t => !t.tipo && t.vivo)) { fase = 'caidos'; reloj = 2.2; fx('caidos'); cartel('¡Tocados!', vidas > 2 ? 'Os quedan ' + (vidas - 1) + ' vidas.' : vidas > 1 ? 'Os queda 1 vida.' : '', { velo: true }); }
}

/* ---------- Dibujo ---------- */
const lienzo = $('lienzo'), g = lienzo.getContext('2d');
let c = 40, ox = 0, oy = 0;
function medidas() {
  const dpr = Math.min(2, devicePixelRatio), w = lienzo.clientWidth, h = lienzo.clientHeight;
  lienzo.width = w * dpr; lienzo.height = h * dpr;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  c = Math.min((w - 24) / (AN + 0.6), (h - 16) / (AL + 1.8));
  ox = (w - c * AN) / 2; oy = (h - c * (AL + 1)) / 2 + c;
}
addEventListener('resize', medidas);
function caja(x, y, w, h, r, color, en = g) { en.fillStyle = color; en.beginPath(); en.roundRect(x, y, w, h, r); en.fill(); }
const disco = (x, y, r, color, en = g) => { en.fillStyle = color; en.beginPath(); en.arc(x, y, Math.max(0, r), 0, 7); en.fill(); };
// Aclara (k > 0) u oscurece (k < 0) un color #rrggbb.
const tono = (hex, k) => '#' + [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16); return Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)).toString(16).padStart(2, '0'); }).join('');
// Azar repetible, para que las vetas y las piedras no bailen al redibujar.
const dado = n => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };

// El suelo (una mesa de madera) y las marcas que deja la batalla se pintan aparte y se reutilizan.
const suelo = document.createElement('canvas'), marcas = document.createElement('canvas');
let pintado = null, escala = 0;
function capa(lz) {
  const dpr = Math.min(2, devicePixelRatio);
  lz.width = AN * c * dpr; lz.height = AL * c * dpr;
  const en = lz.getContext('2d');
  en.setTransform(dpr, 0, 0, dpr, 0, 0);
  return en;
}
function prepararSuelo() {
  const en = capa(suelo);
  const alto = c * 0.5;
  for (let f = 0, n = 0; f * alto < AL * c; f++) {
    for (let x = -c * dado(f) * 4; x < AN * c; n++) {
      const largo = c * (3 + 3 * dado(n + f * 31));
      caja(x, f * alto, largo, alto, 2, tono('#d2ae78', (dado(n * 7 + f) - 0.5) * 0.18), en);
      en.strokeStyle = '#7a532a38'; en.lineWidth = 1;
      for (let v = 0; v < 3; v++) { const y = f * alto + alto * (0.2 + 0.3 * v); en.beginPath(); en.moveTo(x + 3, y); en.bezierCurveTo(x + largo * 0.3, y + 3 * (dado(n + v) - 0.5), x + largo * 0.7, y + 5 * (dado(n - v) - 0.5), x + largo - 3, y); en.stroke(); }
      en.fillStyle = '#6b45224d'; en.fillRect(x + largo - 1.5, f * alto, 1.5, alto);
      x += largo;
    }
    en.fillStyle = '#6b452240'; en.fillRect(0, f * alto, AN * c, 1);
  }
  const luz = en.createRadialGradient(AN * c / 2, AL * c * 0.4, c * 2, AN * c / 2, AL * c / 2, AN * c * 0.65);
  luz.addColorStop(0, '#fff3cf30'); luz.addColorStop(1, '#2a123066');
  en.fillStyle = luz; en.fillRect(0, 0, AN * c, AL * c);
  capa(marcas);
}
function bloque(x, y, rompible, n) {
  const alza = c * 0.28;
  caja(x + c * 0.16, y + c * 0.12, c, c, 5, '#2a12304d');
  if (rompible) {
    caja(x + 1, y - alza, c - 2, c + alza - 1, 4, '#8a5426');
    caja(x + 1, y - alza, c - 2, c - 2, 4, '#e0a862');
    g.strokeStyle = '#9b6330'; g.lineWidth = c * 0.09;
    g.strokeRect(x + c * 0.12, y - alza + c * 0.11, c * 0.76, c * 0.76);
    g.beginPath(); g.moveTo(x + c * 0.14, y - alza + c * 0.13); g.lineTo(x + c * 0.86, y - alza + c * 0.85); g.stroke();
    for (const [i, j] of [[0.12, 0.11], [0.88, 0.11], [0.12, 0.87], [0.88, 0.87]]) disco(x + c * i, y - alza + c * j, c * 0.045, '#4a3a33');
  } else {
    caja(x, y - alza, c, c + alza, 4, '#43356b');
    caja(x + 1, y - alza, c - 2, c - 2, 4, '#a995d6');
    caja(x + c * 0.1, y - alza + c * 0.1, c * 0.82, c * 0.8, 4, tono('#7d67b0', (dado(n) - 0.5) * 0.2));
    for (let i = 0; i < 4; i++) disco(x + c * (0.2 + 0.6 * dado(n + i)), y - alza + c * (0.2 + 0.55 * dado(n - i * 3)), c * 0.035, '#ffffff33');
  }
}
function tanque(t, X, Y, ahora) {
  // El fantasma se esfuma al empezar: solo lo delatan sus huellas y sus disparos.
  if (t.invisible) t.visto ??= ahora + 3500;
  const alfa = !t.invisible || fase !== 'juego' || t.visto > ahora ? 1 : 0;
  // El casco gira suave, por el lado corto; las orugas avanzan con lo recorrido.
  t.casco ??= t.ang;
  t.casco += Math.atan(Math.tan(t.ang - t.casco)) * 0.25;
  const paso = Math.hypot(t.x - (t.px ?? t.x), t.y - (t.py ?? t.y));
  t.px = t.x; t.py = t.y;
  t.rodado = ((t.rodado || 0) + paso * c) % (c * 0.16);
  if (paso > 0.002 && (t.huella = (t.huella || 0) + paso) > 0.18) {
    t.huella = 0;
    const en = marcas.getContext('2d');
    en.save(); en.translate(t.x * c, t.y * c); en.rotate(t.casco);
    for (const y of [-0.3, 0.22]) caja(-c * 0.05, c * y, c * 0.1, c * 0.09, 1, '#4a2c1426', en);
    en.restore();
  }
  if (!alfa) return;
  g.save(); g.translate(X(t.x), Y(t.y));
  disco(c * 0.1, c * 0.14, c * 0.46, '#2a123055');
  g.save(); g.rotate(t.casco);
  for (const y of [-0.46, 0.22]) {
    caja(-c * 0.48, c * y, c * 0.96, c * 0.24, c * 0.09, '#2b2540');
    g.fillStyle = '#6d6489';
    for (let x = -c * 0.42 + t.rodado; x < c * 0.4; x += c * 0.16) g.fillRect(x, c * y + 2, c * 0.06, c * 0.24 - 4);
  }
  const casco = g.createLinearGradient(0, -c * 0.3, 0, c * 0.3);
  casco.addColorStop(0, tono(t.color, 0.35)); casco.addColorStop(0.5, t.color); casco.addColorStop(1, tono(t.color, -0.35));
  caja(-c * 0.4, -c * 0.3, c * 0.8, c * 0.6, c * 0.14, casco);
  caja(-c * 0.34, -c * 0.16, c * 0.1, c * 0.32, 2, tono(t.color, -0.45));
  caja(c * 0.26, -c * 0.2, c * 0.08, c * 0.4, 2, tono(t.color, 0.45));
  g.restore();
  g.rotate(t.torre);
  if (!t.tipo) { g.setLineDash([2, c * 0.28]); g.strokeStyle = t.color; g.lineWidth = 4; g.beginPath(); g.moveTo(c * 0.85, 0); g.lineTo(c * 3, 0); g.stroke(); g.setLineDash([]); }
  const retro = (t.fogonazo || 0) > ahora ? c * 0.08 : 0;
  caja(-retro, -c * 0.085, c * 0.68, c * 0.17, 3, '#2b2540');
  caja(c * 0.56 - retro, -c * 0.12, c * 0.14, c * 0.24, 3, tono(t.color, -0.25));
  if (retro) { disco(c * 0.82, 0, c * 0.22, '#ffb02ecc'); disco(c * 0.78, 0, c * 0.12, '#fff6c9'); }
  // Torre redonda los jugadores, angulosa los enemigos.
  const torre = g.createRadialGradient(-c * 0.08, -c * 0.1, c * 0.02, 0, 0, c * 0.3);
  torre.addColorStop(0, tono(t.color, 0.55)); torre.addColorStop(1, tono(t.color, -0.2));
  g.fillStyle = torre; g.beginPath();
  if (t.tipo) g.roundRect(-c * 0.22, -c * 0.22, c * 0.44, c * 0.44, c * 0.07); else g.arc(0, 0, c * 0.25, 0, 7);
  g.fill();
  g.strokeStyle = '#17142a'; g.lineWidth = 2; g.stroke();
  disco(-c * 0.05, 0, c * 0.08, tono(t.color, -0.4));
  g.restore();
  if (t.escudo > 0) {
    g.strokeStyle = '#ffffffcc'; g.lineWidth = 2; g.setLineDash([c * 0.2, c * 0.12]); g.lineDashOffset = ahora / 30;
    g.beginPath(); g.arc(X(t.x), Y(t.y), c * 0.62, 0, 7); g.stroke(); g.setLineDash([]);
  }
}
function efecto(p, X, Y) {
  const k = Math.max(0, p.t / p.dura), x = X(p.x), y = Y(p.y);
  g.globalAlpha = Math.min(1, k * 1.4);
  if (p.tipo === 'chispa') { g.strokeStyle = p.color; g.lineWidth = p.r * c; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x - p.vx * c * 0.04, y - p.vy * c * 0.04); g.stroke(); }
  else if (p.tipo === 'fuego') { disco(x, y, p.r * c * (1.4 - k * 0.6), k > 0.6 ? '#ffe27a' : k > 0.3 ? '#ff8a2a' : '#c0392b'); }
  else if (p.tipo === 'humo') { g.globalAlpha = k * 0.45; disco(x, y - (1 - k) * c * 0.5, p.r * c * (1.8 - k), '#453d52'); }
  else if (p.tipo === 'onda') { g.globalAlpha = k * 0.8; g.strokeStyle = '#fff4df'; g.lineWidth = c * 0.18 * k; g.beginPath(); g.arc(x, y, p.r * c * (1 - k * k), 0, 7); g.stroke(); }
  else if (p.tipo === 'luz') {
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = k;
    const l = g.createRadialGradient(x, y, 0, x, y, p.r * c);
    l.addColorStop(0, '#ffdf8acc'); l.addColorStop(1, '#ff7a2000');
    g.fillStyle = l; g.fillRect(x - p.r * c, y - p.r * c, p.r * c * 2, p.r * c * 2);
    g.globalCompositeOperation = 'source-over';
  }
  g.globalAlpha = 1;
}
function dibujar() {
  const ahora = performance.now(), W = lienzo.clientWidth, H = lienzo.clientHeight;
  if (pintado !== mapa || escala !== c) { pintado = mapa; escala = c; prepararSuelo(); }
  const fondo = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.7);
  fondo.addColorStop(0, '#332b55'); fondo.addColorStop(1, '#14111f');
  g.fillStyle = fondo; g.fillRect(0, 0, W, H);
  temblor = Math.max(0, temblor - 0.012);
  g.save(); g.translate((Math.random() - 0.5) * temblor * c, (Math.random() - 0.5) * temblor * c);
  caja(ox - c * 0.3, oy - c * 0.22, c * AN + c * 0.6, c * AL + c * 0.62, c * 0.3, '#00000070');
  caja(ox - c * 0.25, oy - c * 0.25, c * AN + c * 0.5, c * AL + c * 0.5, c * 0.25, '#6a4424');
  caja(ox - c * 0.12, oy - c * 0.12, c * AN + c * 0.24, c * AL + c * 0.24, c * 0.12, '#93602f');
  g.drawImage(suelo, ox, oy, AN * c, AL * c);
  const X = x => ox + x * c, Y = y => oy + y * c;
  const en = marcas.getContext('2d');
  chispas = chispas.filter(p => {
    if (p.tipo === 'cruz') {
      en.lineCap = 'round';
      for (const [grosor, color] of [[0.2, '#2b1a10aa'], [0.1, p.color]]) {
        en.strokeStyle = color; en.lineWidth = c * grosor; en.beginPath();
        for (const s of [-1, 1]) { en.moveTo((p.x - 0.28) * c, (p.y - 0.28 * s) * c); en.lineTo((p.x + 0.28) * c, (p.y + 0.28 * s) * c); }
        en.stroke();
      }
      return false;
    }
    if (p.tipo !== 'marca') return true;
    const m = en.createRadialGradient(p.x * c, p.y * c, 0, p.x * c, p.y * c, p.r * c);
    m.addColorStop(0, '#1b0f08bb'); m.addColorStop(0.6, '#2a180c66'); m.addColorStop(1, '#2a180c00');
    disco(p.x * c, p.y * c, p.r * c, m, en);
    return false;
  });
  g.drawImage(marcas, ox, oy, AN * c, AL * c);
  for (const m of minas) {
    const urge = m.t < 2 && (m.t * 8 | 0) % 2;
    disco(X(m.x) + c * 0.05, Y(m.y) + c * 0.07, c * 0.29, '#2a123055');
    g.strokeStyle = '#3a3450'; g.lineWidth = c * 0.08;
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g.beginPath(); g.moveTo(X(m.x), Y(m.y)); g.lineTo(X(m.x) + Math.cos(a) * c * 0.33, Y(m.y) + Math.sin(a) * c * 0.33); g.stroke(); }
    disco(X(m.x), Y(m.y), c * 0.23, urge ? '#ff3b3b' : '#f5b700');
    disco(X(m.x) - c * 0.06, Y(m.y) - c * 0.07, c * 0.07, '#fff8');
    disco(X(m.x), Y(m.y), c * 0.07, urge ? '#fff' : '#c62828');
  }
  for (const t of tanques) if (t.vivo) tanque(t, X, Y, ahora);
  for (let y = 0; y < AL; y++) for (let x = 0; x < AN; x++) if (mapa[y][x]) bloque(X(x), Y(y), mapa[y][x] === 2, y * AN + x);
  for (const b of balas) {
    const x = X(b.x), y = Y(b.y), fx = X(b.x - b.vx * 0.1), fy = Y(b.y - b.vy * 0.1);
    const estela = g.createLinearGradient(x, y, fx, fy);
    estela.addColorStop(0, b.de.color); estela.addColorStop(1, b.de.color + '00');
    g.strokeStyle = estela; g.lineWidth = c * 0.16; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(fx, fy); g.stroke();
    disco(x, y, c * 0.13, '#17142a'); disco(x - c * 0.035, y - c * 0.035, c * 0.05, '#fff');
  }
  for (const p of chispas) efecto(p, X, Y);
  for (const t of tanques) {
    if (!t.vivo || t.tipo || !jugadores[t.jugador]) continue;
    const nombre = jugadores[t.jugador].nombre;
    g.font = `800 ${c * 0.32}px Bricolage,system-ui`; g.textAlign = 'center';
    const an = g.measureText(nombre).width + c * 0.3;
    caja(X(t.x) - an / 2, Y(t.y) - c * 1.02, an, c * 0.42, c * 0.12, '#17142acc');
    g.fillStyle = t.color; g.fillText(nombre, X(t.x), Y(t.y) - c * 0.71);
  }
  for (const a of avisos) {
    g.globalAlpha = Math.min(1, a.t * 2);
    g.font = `800 ${c * (a.texto === '¡YA!' ? 2.4 : 0.5)}px Bricolage,system-ui`; g.textAlign = 'center';
    g.lineWidth = c * 0.12; g.strokeStyle = '#17142a'; g.lineJoin = 'round';
    const y = Y(a.y) - (1.3 - a.t) * c * 0.8;
    g.strokeText(a.texto, X(a.x), y); g.fillStyle = a.color; g.fillText(a.texto, X(a.x), y);
    g.globalAlpha = 1;
  }
  g.restore();
  g.fillStyle = '#fff4df'; g.font = `800 ${c * 0.55}px Bricolage,system-ui`;
  g.textAlign = 'left'; g.fillText(`Nivel ${nivel + 1} / ${NIVELES.length}`, ox, oy - c * 0.45);
  g.textAlign = 'right'; g.fillText(`Vidas ${vidas}   ·   Enemigos ${tanques.filter(t => t.tipo && t.vivo).length}`, ox + c * AN, oy - c * 0.45);
}
let antes = 0;
function bucle(t) {
  paso(Math.min(0.04, (t - antes) / 1000 || 0));
  antes = t;
  dibujar();
  requestAnimationFrame(bucle);
}
// El proyector no se apaga a media partida; F pone pantalla completa.
const despierto = () => navigator.wakeLock?.request('screen').catch(() => {});
document.addEventListener('visibilitychange', () => document.hidden ? pausar('mano') : despierto());
addEventListener('keydown', e => {
  if (e.key.toLowerCase() !== 'f' || e.repeat) return;
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {});
});
despierto();
medidas(); cargar(); pintarLista();
cartel('Tanques Taboada', 'Escanead el QR: el móvil es el mando. Hasta 4 jugadores. En el ordenador: F pantalla completa, M música, Esc pausa.', { qr: true });
requestAnimationFrame(bucle);
