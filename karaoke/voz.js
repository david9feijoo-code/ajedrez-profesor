// Detección de tono (autocorrelación normalizada) compartida por el móvil y el ordenador.
function detectarTono(buf, sr) {
  let rms = 0;
  for (const x of buf) rms += x * x;
  rms = Math.sqrt(rms / buf.length);
  if (rms < 0.012) return { m: null, v: rms };
  const min = Math.floor(sr / 1000), max = Math.ceil(sr / 75), n = buf.length - max;
  const c = new Float32Array(max + 1);
  let mejor = 0;
  for (let t = min; t <= max; t++) {
    let a = 0, e = 0;
    for (let i = 0; i < n; i++) {
      a += buf[i] * buf[i + t];
      e += buf[i] * buf[i] + buf[i + t] * buf[i + t];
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

async function abrirMicro(alMedir) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false }
  });
  const ctx = new AudioContext();
  await ctx.resume();
  const an = ctx.createAnalyser();
  an.fftSize = 2048;
  ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Float32Array(an.fftSize);
  return setInterval(() => {
    an.getFloatTimeDomainData(buf);
    alMedir(detectarTono(buf, ctx.sampleRate));
  }, 50);
}
