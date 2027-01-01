const $ = id => document.getElementById(id);
const sala = location.hash.slice(1);
const NOTAS = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const poner = (el, texto) => { if (el.textContent !== texto) el.textContent = texto; };

// Identifica a este móvil ante la pantalla para recuperar su plaza al reconectar o recargar.
let yo = sessionStorage.getItem('yo');
if (!yo) sessionStorage.setItem('yo', yo = [...crypto.getRandomValues(new Uint32Array(3))].join('-'));

let peer = null, con = null, micro = null, nombre = '', activo = false;
let intento = 0, ultimo = 0, plazo = 0, espera = 0, antes = null;
$('nombre').value = localStorage.getItem('nombre') || '';

/* ---------- Micro ---------- */
async function encender() {
  micro = await abrirMicro(r => {
    $('nivel').firstChild.style.transform = `scaleX(${Math.min(1, r.v / 0.2)})`;
    poner($('nota'), r.m === null ? '–' : NOTAS[((Math.round(r.m) % 12) + 12) % 12]);
    if (!con?.open) { antes = null; return; }
    // Las medidas van de dos en dos: la mitad de mensajes por 4G sin que se note en la pantalla.
    const d = { m: r.m === null ? null : Math.round(r.m * 100) / 100, v: Math.round(r.v * 1e4) / 1e4 };
    if (antes) { con.send({ ...d, antes }); antes = null; } else antes = d;
  }, () => { micro = null; if (!document.hidden) recuperar(); });
}
$('entrar').onclick = async () => {
  if (!sala) return $('estado').textContent = 'Entra escaneando el QR de la pantalla.';
  if (!navigator.mediaDevices) return $('estado').textContent = 'Este navegador no deja usar el micro. Abre el enlace en Safari o Chrome.';
  $('entrar').disabled = true;
  try { await encender(); } catch (e) {
    $('entrar').disabled = false;
    return $('estado').textContent = 'No puedo usar el micro: da permiso en el navegador (' + e.name + ').';
  }
  activo = true;
  nombre = $('nombre').value.trim() || 'Cantante';
  localStorage.setItem('nombre', nombre);
  $('alta').classList.add('oculto');
  $('directo').classList.remove('oculto');
  $('estado').textContent = 'Conectando…';
  recuperar();
};
$('nombre').onkeydown = e => { if (e.key === 'Enter') { $('nombre').blur(); $('entrar').click(); } };

// Al volver de un bloqueo de pantalla, una llamada u otra aplicación se rehace lo que se haya perdido.
let recuperando = false;
async function recuperar() {
  if (!activo || recuperando) return;
  recuperando = true;
  navigator.wakeLock?.request('screen').catch(() => {});
  try {
    if (!micro) await encender();
    if (!peer) enlazar();
  } catch { fallo('Se ha perdido el micro. Pulsa para volver a activarlo.'); }
  recuperando = false;
}
document.addEventListener('visibilitychange', () => document.hidden || recuperar());

/* ---------- Conexión con la pantalla ---------- */
function fallo(texto) {
  $('estado').textContent = texto;
  $('recargar').classList.remove('oculto');
}
$('recargar').onclick = () => {
  $('recargar').classList.add('oculto');
  $('estado').textContent = 'Conectando…';
  intento = 0;
  activo = true;
  cortar();
  recuperar();
};
function cortar() {
  const p = peer;
  peer = con = null;
  clearTimeout(plazo);
  clearTimeout(espera);
  document.body.classList.remove('dentro', 'j0', 'j1', 'j2', 'j3');
  p?.destroy();
}

function enlazar() {
  clearTimeout(espera);
  const p = peer = new Peer();
  let dentro = false;
  const caido = causa => {
    if (p !== peer) return;
    cortar();
    intento = dentro ? 1 : intento + 1;
    if (intento < 3) $('estado').textContent = dentro ? 'Se ha cortado. Reconectando…' : 'Reintentando… deja abierto el karaoke en el ordenador.';
    else fallo(causa === 'peer-unavailable'
      ? 'No encuentro la pantalla. Abre el karaoke en el ordenador y escanea su QR.'
      : 'No consigo conectar. Comprueba que el móvil tiene internet y pulsa para reintentar.');
    // Sigue probando solo mientras la página esté a la vista.
    espera = setTimeout(() => document.hidden || peer || recuperar(), dentro ? 700 : intento < 3 ? 2000 : 5000);
  };
  // Por 4G la conexión puede tardar bastante más que por wifi.
  plazo = setTimeout(() => caido('tiempo'), 15000);
  p.on('open', () => {
    if (p !== peer || con) return;
    const c = con = p.connect('karaoke-' + sala);
    c.on('open', () => c.send({ id: yo, nombre }));
    c.on('data', d => {
      if (p !== peer) return;
      ultimo = Date.now();
      if (d.lleno) {
        cortar();
        activo = false;
        return fallo('Ya hay cuatro cantantes. Cuando uno lo deje, vuelve a conectar.');
      }
      if (![0, 1, 2, 3].includes(d.jugador)) return;
      dentro = true;
      clearTimeout(plazo);
      $('titulo').textContent = nombre;
      document.body.classList.add('dentro', 'j' + d.jugador);
      $('estado').textContent = 'Conectado. Mira la pantalla y canta.';
      $('recargar').classList.add('oculto');
    });
    c.on('close', () => caido('corte'));
    const vigia = setInterval(() => {
      if (p !== peer) clearInterval(vigia);
      else if (dentro && Date.now() - ultimo > 6000) caido('silencio');
    }, 1000);
  });
  p.on('error', e => dentro || caido(e.type));
}
addEventListener('pagehide', () => peer?.destroy());
addEventListener('pageshow', e => e.persisted && location.reload());
addEventListener('hashchange', () => location.reload());
