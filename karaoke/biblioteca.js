/* Buscador, catálogo y biblioteca UltraStar guardada en IndexedDB. */
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const plano = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/['’`´]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const idYT = s => String(s || '').match(/(?:[?&]v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{11})(?![\w-])/)?.[1] || null;

/* ---------- Base de datos ---------- */
let promesaBD = null;
const bd = () => promesaBD ||= new Promise((ok, mal) => {
  const r = indexedDB.open('karaoke-taboada', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('canciones', { keyPath: 'clave' });
    r.result.createObjectStore('medios');
    r.result.createObjectStore('fotos', { autoIncrement: true });
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => mal(r.error);
});
// Ejecuta fn(almacén) en una transacción y espera a que quede escrita.
async function enBD(almacen, modo, fn) {
  const tx = (await bd()).transaction(almacen, modo);
  return new Promise((ok, mal) => {
    const r = fn(tx.objectStore(almacen));
    tx.oncomplete = () => ok(r?.result);
    tx.onabort = tx.onerror = () => mal(tx.error || r?.error || new Error('no se ha podido guardar'));
  });
}
const sinSitio = e => e?.name === 'QuotaExceededError';
const megas = b => b >= 1e9 ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB';

/* ---------- Biblioteca en memoria ---------- */
const biblioteca = new Map();   // clave → canción importada
const enSesion = new Map();     // 'clave/tipo' → File que no cupo: vale hasta cerrar la página
const catalogo = (Array.isArray(window.CANCIONES) ? window.CANCIONES : []).filter(c => c && c.t)
  .map(c => ({ ...c, a: c.a || '', clave: plano(c.t) + '|' + plano(c.a) }));

const guardarCancion = c => enBD('canciones', 'readwrite', s => s.put(c));
const hay = (c, tipo) => c.medios[tipo] || enSesion.has(c.clave + '/' + tipo);
// De dónde sale el sonido. El vídeo solo vale si la canción no traía audio aparte (suele ser mudo).
const sonido = c => hay(c, 'audio') ? 'audio' : !c.conAudio && hay(c, 'video') ? 'video' : null;
const medio = async (c, tipo) => enSesion.get(c.clave + '/' + tipo) ||
  (c.medios[tipo] ? await enBD('medios', 'readonly', s => s.get(c.clave + '/' + tipo)) : null);

/* Coincidencia con el catálogo: mismo título y algún nombre del artista en común. */
const tituloBase = t => plano(String(t).replace(/\(.*?\)|\[.*?\]/g, ' ')) || plano(t);
const RELLENO = new Set(['los', 'las', 'the', 'del', 'and', 'con', 'feat']);
const nombres = a => plano(a).split(' ').filter(p => p.length > 2 && !RELLENO.has(p));
const porTitulo = new Map();
for (const c of catalogo) {
  const k = tituloBase(c.t);
  porTitulo.set(k, [...(porTitulo.get(k) || []), c]);
}
function enCatalogo(c) {
  if (c.cat) return catalogo.find(x => x.clave === c.cat) || null;
  return (porTitulo.get(tituloBase(c.t)) || []).find(x => {
    const n = nombres(x.a);
    return !n.length || plano(x.a) === plano(c.a) || nombres(c.a).some(p => n.includes(p));
  }) || null;
}
function youtubeDe(c) {
  if (c.yt) return { id: c.yt, propio: false };
  if (c.ytTxt) return { id: c.ytTxt, propio: true };
  const id = enCatalogo(c)?.id;
  return id ? { id, propio: false } : null;
}

/* ---------- Buscador ---------- */
let limite = 200;
const BARRAS = '<span class="barras"><i></i><i></i><i></i></span>';
let filas = [];

function pintarCanciones() {
  const q = $('buscar').value.trim(), pal = plano(q).split(' ').filter(Boolean);
  const cubiertas = new Set();
  const con = [...biblioteca.values()].map(c => {
    const x = enCatalogo(c);
    if (x) cubiertas.add(x.clave);
    return { t: c.t, a: c.a, lib: c };
  }).sort((x, y) => x.t.localeCompare(y.t, 'es'));
  const sin = catalogo.filter(c => !cubiertas.has(c.clave)).map(c => ({ t: c.t, a: c.a, cat: c }));
  const nota = f => {
    const t = plano(f.t), todo = t + ' ' + plano(f.a);
    if (!pal.every(p => todo.includes(p))) return -1;
    return t.startsWith(pal[0] || '') ? 2 : t.includes(pal[0]) ? 1 : 0;
  };
  const filtra = l => pal.length ? l.map(f => [nota(f), f]).filter(x => x[0] >= 0).sort((x, y) => y[0] - x[0]).map(x => x[1]) : l;
  const grupos = [['Con puntuación nota a nota', filtra(con)], ['Solo para cantar, sin puntuación', filtra(sin)]];

  filas = [];
  let html = '', total = 0;
  if (!biblioteca.size && !q) html = `<div id="guia"><p><b>Para que puntúe nota a nota</b>, descarga el .txt de cada canción en
      <a href="https://usdb.animux.de/" target="_blank" rel="noopener">usdb.animux.de</a> (cuenta gratuita), mételos en una carpeta y elígela aquí.
      Si ya tienes una carpeta de UltraStar, sirve tal cual.</p><button id="guiaCarpeta" class="fuerte">Elegir carpeta</button></div>`;
  for (const [nombre, l] of grupos) {
    total += l.length;
    if (!l.length) continue;
    html += `<h2>${nombre} <span class="suave">${l.length}</span></h2>`;
    for (const f of l.slice(0, limite)) {
      html += `<div class="cancion ${f.lib ? 'notas' : ''}"><button class="tocar" data-f="${filas.length}">${f.lib ? BARRAS : ''}<span><b>${esc(f.t)}</b><small>${esc(f.a)}</small></span></button>
        <button class="mas-op" data-f="${filas.length}" aria-label="${f.lib ? 'Ajustes de' : 'Importar el .txt de'} ${esc(f.t)}">${
        !f.lib ? 'Importar .txt' : sonido(f.lib) || youtubeDe(f.lib) ? 'Ajustes' : 'Falta el audio'}</button></div>`;
      filas.push(f);
    }
    if (l.length > limite) html += '<button class="mas">Ver más canciones</button>';
  }
  if (!total) html += q
    ? `<p>No hay ninguna canción con «${esc(q)}». Descarga su .txt en <a href="https://usdb.animux.de/" target="_blank" rel="noopener">usdb.animux.de</a> e impórtalo.</p>`
    : '';
  $('canciones').innerHTML = html;
  $('resumen').textContent = biblioteca.size
    ? biblioteca.size + (biblioteca.size === 1 ? ' canción puntúa nota a nota' : ' canciones puntúan nota a nota')
    : 'Pulsa una canción para cantarla';
}
const buscarYT = q => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q + ' karaoke');

$('buscar').oninput = () => { limite = 200; $('canciones').scrollTop = 0; pintarCanciones(); };
$('canciones').onclick = e => {
  if (e.target.closest('.mas')) { limite += 400; return pintarCanciones(); }
  if (e.target.id === 'guiaCarpeta') { $('dlgBiblio').showModal(); pintarEspacio(); return $('elegirCarpeta').click(); }
  const b = e.target.closest('[data-f]');
  if (!b) return;
  const f = filas[b.dataset.f];
  if (b.className === 'mas-op') return abrirFicha(f);
  if (f.lib) return sonido(f.lib) || youtubeDe(f.lib) ? cantar(f.lib) : abrirFicha(f);
  f.cat.id ? ponerYT(f.cat.id, null, f) : abrirFicha(f);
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

/* ---------- Ficha de la canción ---------- */
function abrirFicha(f, aviso = '') {
  const c = f.lib, dlg = $('ficha');
  const pareja = c?.cat && enCatalogo(c);
  const cab = `<h2>${esc(f.t)}</h2><p class="suave">${esc(f.a)}${pareja ? ` · importada para «${esc(pareja.t)}» del catálogo` : ''}</p>${aviso ? `<p class="bloque aviso">${esc(aviso)}</p>` : ''}`;
  const pedirEnlace = texto => `<p>${texto} <a target="_blank" rel="noopener" href="${buscarYT(f.t + ' ' + f.a)}">Buscarlo en YouTube</a></p>
    <div class="fila"><input type="text" id="enlaceYT" aria-label="Enlace de YouTube" placeholder="Pega el enlace del vídeo"><button id="usarEnlace">Usar</button></div>
    <p id="malEnlace" class="aviso" role="alert"></p>`;
  const cerrar = '<div class="fila bloque"><span style="flex:1"></span><button id="cerrarFicha">Cerrar</button></div>';

  if (c) {
    const s = sonido(c), yt = !s && youtubeDe(c), ajena = yt && !yt.propio;
    const dudoso = !s && (c.conAudio || c.conVideo);
    dlg.innerHTML = cab + `
      <p class="bloque">${s ? (hay(c, s) && c.medios[s] ? 'Puntúa nota a nota con tu archivo, guardado en este navegador.'
          : 'Puntúa nota a nota. El audio no cupo en el navegador: sirve hasta que cierres la página.')
        : yt ? 'Puntúa nota a nota y suena desde YouTube.' : 'Tiene las notas, pero le falta el audio.'}</p>
      ${dudoso ? '<p class="aviso">Su audio no está guardado en el navegador. Vuelve a importar la carpeta para usarlo.</p>' : ''}
      ${ajena ? '<p class="suave">Este vídeo no viene indicado en el .txt. Si la letra va descuadrada, pulsa «Empieza ahora» durante la canción, justo al entrar la voz: el ajuste se guarda. Si la versión está en otro tono, busca un vídeo con el tono original.</p>' : ''}
      ${s || yt ? `<div class="bloque"><button id="cantar" class="fuerte grande">Cantar</button></div>
      <div class="bloque aparte"><h3>Sincronía de la letra</h3><div class="pasos" id="pasosFicha"></div></div>` : ''}
      ${s ? '' : `<div class="bloque ${yt ? 'aparte' : ''}">${pedirEnlace(yt ? 'Cambiar el vídeo:' : 'Ponle un vídeo de YouTube, o importa el .txt junto con su audio.')}</div>`}
      <div class="fila bloque aparte"><button id="quitar">Quitar de la biblioteca</button><span style="flex:1"></span><button id="cerrarFicha">Cerrar</button></div>`;
    if (s || yt) {
      $('cantar').onclick = () => { dlg.close(); cantar(c); };
      pintarPasos($('pasosFicha'), c.sinc || 0, v => { c.sinc = v; guardarCancion(c).catch(() => {}); });
    }
    $('quitar').onclick = async e => {
      if (!e.target.dataset.seguro) { e.target.dataset.seguro = 1; return e.target.textContent = 'Pulsa otra vez para quitarla'; }
      biblioteca.delete(c.clave);
      for (const t of TIPOS) enSesion.delete(c.clave + '/' + t);
      try {
        await enBD('canciones', 'readwrite', x => x.delete(c.clave));
        await enBD('medios', 'readwrite', x => { for (const t of TIPOS) x.delete(c.clave + '/' + t); });
      } catch {}
      dlg.close(); pintarCanciones();
    };
  } else {
    dlg.innerHTML = cab + `
      <p class="bloque">Para puntuarla hace falta su .txt de UltraStar, que lleva la letra y las notas. Descárgalo en <a href="https://usdb.animux.de/" target="_blank" rel="noopener">usdb.animux.de</a> con una cuenta gratuita e impórtalo aquí${f.cat.id ? '. Sonará con el vídeo de YouTube' : ', junto con su audio si lo tienes'}.</p>
      <div class="bloque"><button id="importarTxt" class="fuerte grande">Importar el .txt</button></div>` + cerrar;
    $('importarTxt').onclick = () => { destino = { cat: f.cat.clave, ficha: f }; $('archivos').click(); };
  }
  if ($('usarEnlace')) $('usarEnlace').onclick = async () => {
    const id = idYT($('enlaceYT').value);
    if (!id) return $('malEnlace').textContent = 'Ese enlace de YouTube no es válido.';
    c.yt = id;
    await guardarCancion(c).catch(() => {});
    pintarCanciones(); abrirFicha(f);
  };
  $('cerrarFicha').onclick = () => dlg.close();
  if (!dlg.open) dlg.showModal();
  (c ? $('cantar') : $('importarTxt'))?.focus();
}

async function cantar(c) {
  $('error').textContent = '';
  try {
    const partitura = leerUltraStar(c.txt), s = sonido(c);
    const info = { t: c.t, a: c.a, sinc: c.sinc, alAjustar: v => { c.sinc = v; guardarCancion(c).catch(() => {}); } };
    if (!s) return ponerYT(youtubeDe(c).id, partitura, info);
    const [audio, video, img] = await Promise.all(TIPOS.map(t => medio(c, t)));
    ponerArchivos(partitura, info, s === 'audio' ? audio : null, video, img);
  } catch (e) { $('error').textContent = 'No se puede abrir «' + c.t + '»: ' + e.message; }
}

/* ---------- Importar ---------- */
const TIPOS = ['audio', 'video', 'img'];
const EXT = { audio: /\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i, video: /\.(mp4|webm|m4v|mov|mkv)$/i, img: /\.(jpe?g|png|webp)$/i };
let destino = null, importando = false;
const base = n => String(n || '').split(/[\\/]/).pop().normalize('NFC').toLowerCase();
const sinExt = n => base(n).replace(/\.[^.]+$/, '');

// Archivos de una canción: por el nombre que da el .txt; si no, por llamarse igual o por ser los únicos de la carpeta.
function buscarMedios(cab, txt, vecinos) {
  const solo = vecinos.filter(f => /\.txt$/i.test(f.name)).length === 1;
  const por = (nombres, re) => {
    for (const n of nombres) {
      const f = n && vecinos.find(f => base(f.name) === base(n) && (EXT.audio.test(f.name) || EXT.video.test(f.name) || EXT.img.test(f.name)));
      if (f) return f;
    }
    const c = vecinos.filter(f => re.test(f.name));
    return c.find(f => sinExt(f.name) === sinExt(txt.name)) || (solo ? c[0] : null) || null;
  };
  const audio = por([cab.AUDIO, cab.MP3], EXT.audio);
  let video = por([cab.VIDEO], EXT.video);
  if (video && video === audio) return { audio: null, video, img: por([cab.BACKGROUND, cab.COVER], EXT.img) };
  if (audio && EXT.video.test(audio.name) && !video) return { audio: null, video: audio, img: por([cab.BACKGROUND, cab.COVER], EXT.img) };
  return { audio, video, img: por([cab.BACKGROUND, cab.COVER], EXT.img) };
}

async function importar(archivos, para) {
  if (importando || !archivos.length) return;
  importando = true;
  const grupos = new Map();
  for (const f of archivos) {
    const dir = f.webkitRelativePath.split('/').slice(0, -1).join('/');
    if (!grupos.has(dir)) grupos.set(dir, []);
    grupos.get(dir).push(f);
  }
  const txts = [...grupos.values()].flatMap(g => g.filter(f => /\.txt$/i.test(f.name) && !f.name.startsWith('._')).map(f => [f, g]));
  const unico = txts.length === 1, nuevas = new Map(), malas = [];
  let sinGuardar = false;
  if (!unico && !$('dlgBiblio').open) { $('ficha').close(); $('dlgBiblio').showModal(); }
  const avance = (texto, k, n) => $('informe').innerHTML = `<p>${texto} (${k} de ${n})</p><progress max="${n}" value="${k}"></progress>`;
  navigator.storage?.persist?.().catch(() => {});

  for (const [k, [f, vecinos]] of txts.entries()) {
    if (k % 25 === 0) { avance('Leyendo canciones', k, txts.length); await new Promise(r => setTimeout(r)); }
    try {
      const txt = await leerTexto(f), { cab, partes } = leerUltraStar(txt);
      const t = cab.TITLE || f.name.replace(/\.txt$/i, ''), a = cab.ARTIST || '';
      const clave = plano(t) + '|' + plano(a) + (partes.length > 1 ? '|duo' : '');
      const m = buscarMedios(cab, f, vecinos), previa = nuevas.get(clave);
      if (previa && (previa.m.audio || previa.m.video || !(m.audio || m.video))) continue; // repetida
      const vieja = biblioteca.get(clave);
      const c = {
        clave, t, a, txt, sinc: vieja?.sinc || 0,
        // USDB Syncer: #VIDEO:a=ID,v=ID. El audio (a=) es el que lleva las notas en su sitio.
        ytTxt: (cab.VIDEO || '').match(/(?:^|[,\s])a=([\w-]{11})(?![\w-])/)?.[1] ||
          (cab.VIDEO || '').match(/(?:^|[,\s?&])v=([\w-]{11})(?![\w-])/)?.[1] || idYT(cab.VIDEO),
        yt: vieja?.yt || null,
        cat: (unico && para?.cat) || vieja?.cat || null,
        medios: m.audio || m.video ? {} : vieja?.medios || {},
        conAudio: m.audio || m.video ? !!m.audio : !!vieja?.conAudio,
        conVideo: !!m.video || !!vieja?.conVideo
      };
      if (unico && para?.cat && para.cat === catalogo.find(x => x.clave === clave)?.clave) c.cat = null; // coincide sola
      nuevas.set(clave, { c, m });
    } catch (e) { malas.push(f.name + ': ' + e.message); }
  }
  for (const { c, m } of nuevas.values()) {
    biblioteca.set(c.clave, c);
    if (m.audio || m.video) for (const t of TIPOS) { enSesion.delete(c.clave + '/' + t); if (m[t]) enSesion.set(c.clave + '/' + t, m[t]); }
    try { await guardarCancion(c); } catch { sinGuardar = true; }
  }

  // Primero todos los audios, luego vídeos e imágenes: si falta sitio, que se pierda lo menos importante.
  const cola = TIPOS.flatMap(t => [...nuevas.values()].filter(x => x.m[t]).map(x => [x.c, t, x.m[t]]))
    .sort((x, y) => (y[1] === sonido(y[0])) - (x[1] === sonido(x[0])));
  const fuera = new Set();
  let tope = Infinity, ilegibles = 0;
  for (const [k, [c, t, f]] of cola.entries()) {
    if (k % 5 === 0) avance('Guardando audio y vídeo', k, cola.length);
    const esSonido = t === sonido(c);
    try {
      if (f.size >= tope) throw new DOMException('', 'QuotaExceededError');
      await enBD('medios', 'readwrite', s => s.put(f, c.clave + '/' + t));
      c.medios[t] = true;
      await guardarCancion(c);
      enSesion.delete(c.clave + '/' + t);
    } catch (e) {
      if (sinSitio(e)) tope = Math.min(tope, f.size); else ilegibles++;
      if (esSonido) fuera.add(c.t);
    }
  }
  importando = false;
  await pintarEspacio();
  pintarCanciones();

  const n = nuevas.size, avisos = [];
  if (sinGuardar) avisos.push('Este navegador no deja guardar datos: la biblioteca se perderá al cerrar la página.');
  else if (fuera.size) avisos.push(`No cabe el audio de ${fuera.size} ${fuera.size === 1 ? 'canción' : 'canciones'}. Se pueden cantar ahora, pero al cerrar la página habrá que volver a importarlas. Libera espacio en el disco o quita canciones.`);
  else if (tope < Infinity) avisos.push('No caben todos los vídeos: algunas canciones sonarán sin vídeo de fondo cuando vuelvas a abrir la página.');
  else if (ilegibles) avisos.push('Algunos archivos no se han podido guardar.');
  const mudas = [...nuevas.values()].filter(x => !sonido(x.c) && !youtubeDe(x.c)).length;
  const lista = (titulo, l) => l.length ? `<details><summary>${titulo}</summary><ul>${l.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : '';
  $('informe').innerHTML = `<p><b>${n ? n + (n === 1 ? ' canción importada' : ' canciones importadas') : 'No se ha importado ninguna canción'}</b></p>` +
    (!txts.length ? '<p>No hay ningún .txt entre los archivos elegidos.</p>' : '') +
    (mudas ? `<p>A ${mudas} ${mudas === 1 ? 'le' : 'les'} falta el audio: ábrelas y ponles un vídeo de YouTube.</p>` : '') +
    avisos.map(x => `<p class="aviso">${esc(x)}</p>`).join('') +
    lista('Audios que no caben', [...fuera]) + lista(`Archivos .txt que no se han podido leer: ${malas.length}`, malas);

  if (unico && n) {
    const [{ c }] = nuevas.values();
    $('dlgBiblio').close();
    abrirFicha({ t: c.t, a: c.a, lib: c }, avisos[0]);
  } else if (para?.ficha && !n) {
    abrirFicha(para.ficha, malas[0] || 'Ese archivo no es un .txt de UltraStar.');
  } else if (!$('dlgBiblio').open) { $('ficha').close(); $('dlgBiblio').showModal(); }
}

async function pintarEspacio() {
  const e = await navigator.storage?.estimate?.().catch(() => null);
  $('espacio').textContent = e?.quota ? `Ocupado: ${megas(e.usage)} de ${megas(e.quota)} disponibles` : '';
}
$('abrirBiblio').onclick = () => { destino = null; if (!importando) $('informe').innerHTML = ''; pintarEspacio(); $('dlgBiblio').showModal(); };
$('elegirCarpeta').onclick = () => { destino = null; $('carpeta').click(); };
$('elegirArchivos').onclick = () => { destino = null; $('archivos').click(); };
for (const id of ['carpeta', 'archivos']) $(id).onchange = async e => {
  const fs = [...e.target.files], para = destino;
  destino = null; e.target.value = '';
  try { await importar(fs, para); }
  catch (err) { importando = false; $('informe').textContent = $('error').textContent = 'La importación ha fallado: ' + err.message; }
};
document.querySelectorAll('[data-cerrar]').forEach(b => b.onclick = () => b.closest('dialog').close());

pintarCanciones();
enBD('canciones', 'readonly', s => s.getAll()).then(l => {
  for (const c of l) if (!biblioteca.has(c.clave)) biblioteca.set(c.clave, c);
  pintarCanciones();
}).catch(() => $('error').textContent = 'Este navegador no deja guardar canciones: habrá que importarlas cada vez.');
