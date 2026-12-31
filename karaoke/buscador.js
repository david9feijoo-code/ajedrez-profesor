/* Buscador del catálogo y pequeña base de datos del navegador (para las fotos de fondo). */
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const plano = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/['’`´]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

let promesaBD = null;
const bd = () => promesaBD ||= new Promise((ok, mal) => {
  const r = indexedDB.open('karaoke-taboada', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('fotos', { autoIncrement: true });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => mal(r.error);
});
async function enBD(almacen, modo, fn) {
  const tx = (await bd()).transaction(almacen, modo);
  return new Promise((ok, mal) => {
    const r = fn(tx.objectStore(almacen));
    tx.oncomplete = () => ok(r?.result);
    tx.onabort = tx.onerror = () => mal(tx.error || new Error('no se ha podido guardar'));
  });
}

const indice = window.CANCIONES.map(c => ({ ...c, clave: plano(c.t + ' ' + c.a) }));
let filas = [];
function pintarCanciones() {
  const pal = plano($('buscar').value).split(' ').filter(Boolean);
  filas = indice.filter(c => pal.every(p => c.clave.includes(p)));
  $('canciones').innerHTML = filas.map((c, i) =>
    `<button class="tocar" data-f="${i}"><b>${esc(c.t)}</b><small>${esc(c.a)}</small></button>`).join('')
    || '<p class="vacio"><b>No está en la lista.</b> Prueba con otra palabra del título o con el artista.</p>';
}
$('buscar').oninput = () => { $('canciones').scrollTop = 0; pintarCanciones(); };
$('canciones').onclick = e => {
  const b = e.target.closest('[data-f]');
  if (b && e.detail < 2) preparar(filas[b.dataset.f]);
};

// Canción al azar entre las que no se han cantado en esta sesión; cuando se acaban, vuelta a empezar.
const cantadas = new Set(JSON.parse(sessionStorage.getItem('cantadas') || '[]'));
function apuntarCantada(c) {
  cantadas.add(c.id);
  if (indice.every(x => cantadas.has(x.id))) cantadas.clear();
  sessionStorage.setItem('cantadas', JSON.stringify([...cantadas]));
}
$('azar').onclick = e => {
  if (e.detail > 1) return;
  const quedan = indice.filter(c => !cantadas.has(c.id));
  if (quedan.length) preparar(quedan[Math.floor(Math.random() * quedan.length)]);
};

$('menu').onkeydown = e => {
  if (e.repeat && e.key === 'Enter') return e.preventDefault(); // tecla aún pulsada de la pantalla anterior
  const lista = [...$('canciones').querySelectorAll('.tocar')], k = lista.indexOf(document.activeElement);
  if (e.target === $('buscar') && e.key === 'Enter') { if (lista[0]) { e.preventDefault(); lista[0].click(); } }
  else if (e.target === $('buscar') && e.key === 'ArrowDown') { e.preventDefault(); lista[0]?.focus(); }
  else if (k >= 0 && /^Arrow/.test(e.key)) {
    e.preventDefault();
    const col = getComputedStyle($('canciones')).gridTemplateColumns.split(' ').length;
    const n = k + ({ ArrowDown: col, ArrowUp: -col, ArrowRight: 1, ArrowLeft: -1 })[e.key];
    n < 0 ? $('buscar').focus() : lista[Math.min(n, lista.length - 1)].focus();
  }
};
pintarCanciones();
