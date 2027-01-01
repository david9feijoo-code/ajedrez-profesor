// Sonido sintetizado: efectos y una marcha propia. No carga ningún archivo.
let audio = null, salidaSonido = null, ruidoBlanco = null, musicaActiva = localStorage.getItem('musica-tanques') !== 'no';
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => {
  if (!audio) {
    audio = new AudioContext();
    salidaSonido = audio.createDynamicsCompressor();
    salidaSonido.connect(audio.destination);
    ruidoBlanco = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const d = ruidoBlanco.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  audio.resume();
});
addEventListener('keydown', e => {
  if (e.key.toLowerCase() !== 'm') return;
  musicaActiva = !musicaActiva;
  localStorage.setItem('musica-tanques', musicaActiva ? 'si' : 'no');
});
function envolvente(t, vol, dur) {
  const g = audio.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(salidaSonido);
  return g;
}
function nota(t, f, dur, vol, tipo = 'square', hasta = f) {
  const o = audio.createOscillator();
  o.type = tipo;
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, hasta), t + dur);
  o.connect(envolvente(t, vol, dur));
  o.start(t); o.stop(t + dur + 0.02);
}
function ruido(t, dur, vol, filtro, f, hasta = f) {
  const s = audio.createBufferSource(), b = audio.createBiquadFilter();
  s.buffer = ruidoBlanco; s.loop = true;
  b.type = filtro;
  b.frequency.setValueAtTime(f, t);
  b.frequency.exponentialRampToValueAtTime(Math.max(20, hasta), t + dur);
  s.connect(b).connect(envolvente(t, vol, dur));
  s.start(t); s.stop(t + dur + 0.02);
}
const EFECTOS = {
  tiro: t => { ruido(t, 0.09, 0.18, 'lowpass', 3000, 500); nota(t, 240, 0.11, 0.14, 'square', 70); },
  cohete: t => { ruido(t, 0.3, 0.16, 'bandpass', 600, 3200); nota(t, 520, 0.18, 0.08, 'sawtooth', 130); },
  rebote: t => nota(t, 1500, 0.07, 0.07, 'triangle', 700),
  choque: t => ruido(t, 0.06, 0.1, 'highpass', 2500),
  explosion: t => { ruido(t, 0.6, 0.5, 'lowpass', 1800, 80); nota(t, 110, 0.45, 0.35, 'sine', 35); },
  mina: t => { nota(t, 420, 0.06, 0.12, 'square'); nota(t + 0.07, 300, 0.08, 0.12, 'square'); },
  pitido: t => nota(t, 1900, 0.05, 0.08, 'square'),
  nivel: t => [392, 392, 523, 659, 784].forEach((f, i) => nota(t + [0, 0.14, 0.28, 0.46, 0.64][i], f, i > 3 ? 0.4 : 0.16, 0.12, 'square')),
  superado: t => [523, 659, 784, 1047].forEach((f, i) => nota(t + i * 0.11, f, i === 3 ? 0.55 : 0.14, 0.14, 'triangle')),
  caidos: t => [392, 330, 262, 196].forEach((f, i) => nota(t + i * 0.2, f, 0.3, 0.14, 'triangle')),
  vida: t => [660, 880, 1320].forEach((f, i) => nota(t + i * 0.08, f, 0.16, 0.12, 'square')),
  ya: t => nota(t, 880, 0.25, 0.14, 'square')
};
function fx(nombre) { if (audio?.state === 'running') EFECTOS[nombre](audio.currentTime); }

// Marcha en la menor, 8 compases: caja, bombo, bajo y una melodía corta. Se programa con medio segundo de margen.
const MELODIA = [69, 0, 72, 69, 76, 0, 74, 72, 71, 0, 74, 71, 67, 0, 0, 0, 69, 0, 72, 69, 76, 0, 79, 76, 74, 72, 71, 72, 69, 0, 0, 0];
const BAJO = [45, 40, 43, 38, 45, 40, 41, 40];
let pulso = 0, siguiente = 0;
const hz = n => 440 * 2 ** ((n - 69) / 12);
setInterval(() => {
  if (audio?.state !== 'running' || !musicaActiva || typeof fase === 'undefined' || fase !== 'juego' || pausa) { siguiente = 0; return; }
  const corchea = 60 / 116 / 2;
  if (!siguiente) { siguiente = audio.currentTime + 0.05; pulso = 0; }
  while (siguiente < audio.currentTime + 0.5) {
    const t = siguiente, i = pulso % 64, enCompas = i % 8;
    if (enCompas === 0 || enCompas === 4) { nota(t, 95, 0.12, 0.12, 'sine', 40); nota(t, hz(BAJO[i / 8 | 0] + (enCompas ? 7 : 0)), 0.22, 0.07, 'triangle'); }
    ruido(t, 0.05, [2, 6].includes(enCompas) ? 0.07 : 0.022, 'highpass', 2000);
    if (enCompas === 7) ruido(t + corchea / 2, 0.04, 0.03, 'highpass', 2000);
    if (i >= 32 && MELODIA[i - 32]) nota(t, hz(MELODIA[i - 32]), 0.2, 0.028, 'square');
    siguiente += corchea; pulso++;
  }
}, 100);
