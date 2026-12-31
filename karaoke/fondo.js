/* Fotos de fondo de la portada: solo las guardadas en este navegador. */
let fotos = [], turno = -1;

async function guardadas() {
  const [claves, blobs] = await Promise.all([
    enBD('fotos', 'readonly', s => s.getAllKeys()), enBD('fotos', 'readonly', s => s.getAll())]);
  return claves.map((k, i) => ({ k, blob: blobs[i] }));
}

async function cargarFotos() {
  let mias = [];
  try { mias = await guardadas(); } catch {}
  fotos.forEach(u => URL.revokeObjectURL(u));
  fotos = mias.map(f => URL.createObjectURL(f.blob));
  $('minis').innerHTML = mias.map((f, i) =>
    `<div><img loading="lazy" src="${fotos[i]}" alt="Foto ${i + 1}"><button data-k="${f.k}" aria-label="Quitar la foto ${i + 1}">Quitar</button></div>`).join('');
  $('quitarFotos').disabled = !mias.length;
  $('fotos').replaceChildren();
  $('menu').classList.toggle('confotos', !!fotos.length);
  turno = -1;
  pasarFoto();
}

async function pasarFoto() {
  if (!fotos.length || $('menu').classList.contains('oculto') || document.hidden || pendiente) return;
  if (fotos.length === 1 && turno === 0) return;
  const lista = fotos, img = new Image();
  turno = (turno + 1) % fotos.length;
  img.src = fotos[turno];
  try { await img.decode(); } catch { return; }
  if (lista !== fotos) return;
  const fig = document.createElement('figure');
  // Si llenar la pantalla obligara a cortar mucho (fotos verticales), se ve entera sobre su propio desenfoque.
  const r = img.naturalWidth / img.naturalHeight / (innerWidth / innerHeight);
  if (Math.min(r, 1 / r) < 0.7) { fig.className = 'entera'; fig.append(img.cloneNode()); }
  fig.append(img);
  $('fotos').append(fig);
  fig.offsetWidth; // fija la opacidad inicial para que haya fundido
  fig.classList.add('ve');
  setTimeout(() => { while (fig.previousSibling) fig.previousSibling.remove(); }, 2000);
}
setInterval(pasarFoto, 8000);

// Se guardan reducidas a tamaño de proyector: ocupan poco y pasan sin tirones.
async function reducir(f) {
  const b = await createImageBitmap(f), e = Math.min(1, 1920 / Math.max(b.width, b.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(b.width * e); cv.height = Math.round(b.height * e);
  cv.getContext('2d').drawImage(b, 0, 0, cv.width, cv.height);
  b.close();
  return new Promise((ok, mal) => cv.toBlob(x => x ? ok(x) : mal(new Error()), 'image/jpeg', 0.85));
}

$('abrirFotos').onclick = () => { $('avisoFotos').textContent = ''; $('dlgFotos').showModal(); };
$('dlgFotos').querySelector('[data-cerrar]').onclick = () => $('dlgFotos').close();
$('elegirFotos').onclick = () => $('ficherosFoto').click();
$('ficherosFoto').onchange = async e => {
  const fs = [...e.target.files], malas = [];
  e.target.value = '';
  let aviso = '';
  navigator.storage?.persist?.().catch(() => {});
  for (const [k, f] of fs.entries()) {
    $('avisoFotos').textContent = `Guardando ${k + 1} de ${fs.length}`;
    let b;
    try { b = await reducir(f); } catch { malas.push(f.name); continue; }
    try { await enBD('fotos', 'readwrite', s => s.add(b)); }
    catch (err) {
      aviso = err?.name === 'QuotaExceededError' ? 'No caben más fotos en este navegador.' : 'Este navegador no deja guardar fotos.';
      break;
    }
  }
  if (malas.length) aviso += ` No se pueden abrir: ${malas.join(', ')}. Prueba a pasarlas a JPG.`;
  $('avisoFotos').textContent = aviso.trim();
  cargarFotos();
};
$('minis').onclick = async e => {
  if (!e.target.dataset.k) return;
  await enBD('fotos', 'readwrite', s => s.delete(+e.target.dataset.k)).catch(() => {});
  cargarFotos();
};
$('quitarFotos').onclick = async () => { await enBD('fotos', 'readwrite', s => s.clear()).catch(() => {}); cargarFotos(); };
cargarFotos();
