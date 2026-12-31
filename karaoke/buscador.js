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
    `<div class="cancion"><button class="tocar" data-f="${i}"><span><b>${esc(c.t)}</b><small>${esc(c.a)}</small></span></button></div>`).join('')
    || '<p>No hay ninguna canción con ese nombre.</p>';
}
$('buscar').oninput = () => { $('canciones').scrollTop = 0; pintarCanciones(); };
$('canciones').onclick = e => {
  const b = e.target.closest('[data-f]');
  if (b) ponerYT(filas[b.dataset.f].id, filas[b.dataset.f]);
};
$('menu').onkeydown = e => {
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
