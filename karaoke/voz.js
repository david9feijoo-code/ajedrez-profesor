// Detección de tono (autocorrelación normalizada) compartida por el móvil y el ordenador.
// Trabaja a unos 12 kHz: para una voz sobra y cuesta unas quince veces menos que a 48 kHz.
function detectarTono(buf, sr, umbral = 0.012) {
  let rms = 0;
  for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / buf.length);
  if (rms < umbral) return { m: null, v: rms };
  const k = Math.max(1, Math.round(sr / 12000)), x = new Float32Array(Math.floor(buf.length / k));
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    for (let j = 0; j < k; j++) s += buf[i * k + j];
    x[i] = s / k;
  }
  sr /= k;
  const min = Math.floor(sr / 1000), max = Math.ceil(sr / 75), n = x.length - max;
  const c = new Float32Array(max + 1);
  let mejor = 0;
  for (let t = min; t <= max; t++) {
    let a = 0, e = 0;
    for (let i = 0; i < n; i++) {
      const p = x[i], q = x[i + t];
      a += p * q;
      e += p * p + q * q;
    }
    c[t] = e ? 2 * a / e : 0;
    if (c[t] > mejor) mejor = c[t];
  }
  if (mejor < 0.6) return { m: null, v: rms };
  // Primer pico cercano al máximo: evita saltos de octava hacia abajo.
  for (let t = min + 1; t < max; t++) {
    if (c[t] >= 0.9 * mejor && c[t] >= c[t - 1] && c[t] >= c[t + 1]) {
      const d = c[t - 1] - 2 * c[t] + c[t + 1];
      const p = t + (d ? 0.5 * (c[t - 1] - c[t + 1]) / d : 0);
      return { m: 69 + 12 * Math.log2(sr / p / 440), v: rms };
    }
  }
  return { m: null, v: rms };
}

// Umbral que se adapta al ruido de la sala: la voz tiene que destacar sobre lo más flojo que se
// ha oído en los últimos 8 segundos, así la música de los altavoces o un zumbido no dan puntos.
function crearUmbral() {
  const minimos = [];
  let suave = null, n = 0;
  return v => {
    suave = suave === null ? v : suave + 0.25 * (v - suave);
    if (n++ % 20 === 0) { minimos.push(suave); if (minimos.length > 8) minimos.shift(); }
    const u = minimos.length - 1;
    minimos[u] = Math.min(minimos[u], suave);
    // El tope deja puntuar a quien canta fuerte sin parar a respirar.
    return minimos.length < 3 ? 0.012 : Math.min(0.06, Math.max(0.012, 2.5 * Math.min(...minimos)));
  };
}

async function abrirMicro(alMedir, alPerder) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false }
  });
  const ctx = new AudioContext(), pista = stream.getAudioTracks()[0];
  const fuente = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
  an.fftSize = 2048;
  fuente.connect(an);
  const buf = new Float32Array(an.fftSize), umbral = crearUmbral();
  let corte = 0.012, parado = 0;
  const cerrar = () => {
    clearInterval(reloj);
    fuente.disconnect();
    pista.stop();
    ctx.close().catch(() => {});
  };
  const reloj = setInterval(() => {
    // Al bloquear la pantalla o recibir una llamada, el móvil corta el micro o suspende el audio.
    if (pista.readyState === 'ended') { cerrar(); return alPerder?.(); }
    if (ctx.state !== 'running') {
      if (parado++ % 20 === 0) ctx.resume().catch(() => {});
      return alMedir({ m: null, v: 0 });
    }
    parado = 0;
    an.getFloatTimeDomainData(buf);
    const r = detectarTono(buf, ctx.sampleRate, corte);
    corte = umbral(r.v);
    alMedir(r);
  }, 50);
  return { cerrar };
}
