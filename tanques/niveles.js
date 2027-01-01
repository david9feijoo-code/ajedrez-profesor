// Mapa de 22 × 13 casillas. m: [x, y, ancho, alto, tipo] con 1 = muro, 2 = bloque que rompen las minas.
// e: [tipo, x, y]. Los jugadores salen a la izquierda. Los 20 primeros están hechos a mano.
const NIVELES = [
  { m: [[10, 4, 2, 5, 1]], e: [['torreta', 18.5, 6.5]] },
  { m: [[7, 0, 1, 4, 1], [7, 9, 1, 4, 1], [13, 4, 1, 5, 2]], e: [['patrulla', 18.5, 3.5], ['torreta', 18.5, 9.5]] },
  { m: [[6, 3, 4, 1, 1], [12, 9, 4, 1, 1], [10, 5, 2, 3, 2]], e: [['patrulla', 18.5, 2.5], ['patrulla', 18.5, 10.5], ['torreta', 14.5, 6.5]] },
  { m: [[6, 2, 1, 5, 1], [10, 6, 1, 5, 1], [14, 2, 1, 5, 1]], e: [['torreta', 12.5, 2.5], ['torreta', 18.5, 9.5], ['patrulla', 17.5, 3.5]] },
  { m: [[8, 2, 1, 4, 1], [8, 8, 1, 3, 1], [14, 5, 1, 3, 1], [15, 5, 2, 1, 2]], e: [['cohete', 19.5, 3.5], ['patrulla', 19.5, 9.5], ['torreta', 12.5, 6.5]] },
  { m: [[6, 6, 3, 1, 2], [13, 6, 3, 1, 2], [10, 1, 2, 3, 2], [10, 9, 2, 3, 2]], e: [['minador', 19.5, 2.5], ['patrulla', 19.5, 10.5], ['patrulla', 17.5, 7.5]] },
  { m: [[5, 3, 1, 2, 1], [5, 8, 1, 2, 1], [9, 5, 4, 1, 1], [9, 7, 4, 1, 1], [16, 3, 1, 2, 1], [16, 8, 1, 2, 1]], e: [['cohete', 19.5, 3.5], ['cohete', 19.5, 9.5], ['torreta', 14.5, 6.5]] },
  { m: [[6, 8, 2, 1, 1], [8, 6, 2, 1, 1], [10, 4, 2, 1, 1], [12, 2, 2, 1, 1], [14, 8, 2, 2, 2]], e: [['minador', 19.5, 2.5], ['minador', 18.5, 10.5], ['patrulla', 15.5, 5.5]] },
  { m: [[5, 4, 5, 1, 1], [12, 8, 5, 1, 1], [11, 0, 1, 4, 1], [11, 9, 1, 4, 1]], e: [['franco', 20.5, 1.5], ['patrulla', 18.5, 6.5], ['patrulla', 16.5, 11.5]] },
  { m: [[6, 2, 2, 2, 1], [6, 9, 2, 2, 1], [10, 5, 2, 3, 1], [15, 2, 2, 2, 1], [15, 9, 2, 2, 1]], e: [['cazador', 19.5, 6.5], ['torreta', 13.5, 2.5], ['torreta', 13.5, 10.5]] },
  { m: [[6, 2, 1, 1, 1], [6, 6, 1, 1, 1], [6, 10, 1, 1, 1], [10, 4, 1, 1, 1], [10, 8, 1, 1, 1], [14, 2, 1, 1, 1], [14, 6, 1, 1, 1], [14, 10, 1, 1, 1]], e: [['patrulla', 18.5, 2.5], ['patrulla', 18.5, 6.5], ['patrulla', 18.5, 10.5], ['cohete', 20.5, 4.5]] },
  { m: [[7, 3, 1, 7, 2], [14, 3, 1, 7, 1], [10, 6, 2, 1, 1]], e: [['cohete', 19.5, 2.5], ['cohete', 19.5, 10.5], ['minador', 17.5, 5.5], ['torreta', 12.5, 3.5]] },
  { m: [[5, 6, 4, 1, 1], [13, 6, 4, 1, 1], [10, 2, 2, 2, 2], [10, 9, 2, 2, 2]], e: [['franco', 20.5, 1.5], ['cohete', 17.5, 9.5], ['cohete', 17.5, 4.5], ['patrulla', 20.5, 11.5]] },
  { m: [[6, 0, 1, 5, 1], [6, 8, 1, 5, 1], [11, 3, 1, 7, 2], [15, 2, 1, 3, 1], [15, 8, 1, 3, 1]], e: [['cazador', 19.5, 6.5], ['minador', 18.5, 2.5], ['minador', 18.5, 10.5]] },
  { m: [[10, 3, 2, 7, 1], [7, 6, 3, 1, 2], [12, 6, 3, 1, 2]], e: [['franco', 20.5, 1.5], ['franco', 20.5, 11.5], ['patrulla', 17.5, 6.5]] },
  { m: [[8, 0, 1, 5, 1], [8, 8, 1, 5, 1], [13, 4, 1, 5, 1], [16, 6, 3, 1, 2]], e: [['cazador', 20.5, 3.5], ['cohete', 20.5, 9.5], ['minador', 11.5, 2.5], ['torreta', 15.5, 7.5]] },
  { m: [[5, 2, 4, 1, 1], [8, 3, 1, 3, 1], [13, 10, 4, 1, 1], [13, 7, 1, 3, 1], [9, 9, 2, 2, 2], [12, 2, 2, 2, 2]], e: [['cazador', 19.5, 3.5], ['patrulla', 19.5, 9.5], ['cohete', 16.5, 6.5]] },
  { m: [[7, 2, 8, 1, 1], [7, 10, 8, 1, 1], [7, 5, 1, 3, 1], [14, 5, 1, 3, 1], [10, 6, 2, 1, 2]], e: [['franco', 20.5, 6.5], ['cohete', 18.5, 2.5], ['cohete', 18.5, 10.5], ['minador', 16.5, 4.5]] },
  { m: [[6, 4, 1, 5, 2], [10, 2, 3, 1, 1], [10, 10, 3, 1, 1], [16, 4, 1, 5, 1]], e: [['cazador', 19.5, 2.5], ['cazador', 19.5, 10.5], ['torreta', 14.5, 6.5]] },
  { m: [[5, 3, 3, 1, 1], [5, 9, 3, 1, 1], [10, 5, 2, 3, 1], [14, 3, 1, 2, 2], [14, 8, 1, 2, 2]], e: [['cazador', 18.5, 6.5], ['franco', 20.5, 1.5], ['cohete', 20.5, 9.5], ['patrulla', 16.5, 3.5], ['minador', 16.5, 10.5]] }
];

// Del 21 al 100: la mitad izquierda de un mapa con la derecha de otro (a veces reflejadas) y cada vez más enemigos
// y más duros. El azar sale de una semilla fija, así que cada nivel es siempre igual. Las semillas están elegidas
// simulando partidas para que la dificultad suba poco a poco.
(() => {
  const COSTE = { torreta: 1, patrulla: 1.5, cohete: 2, minador: 2, franco: 3.5, cazador: 4 };
  const SEMILLAS = globalThis.PRUEBA || '04601252053660251141123514256536326504447507753142036502656346142564274322143005';
  const reja = m => {
    const r = Array.from({ length: 13 }, () => Array(22).fill(0));
    for (const [x, y, w, h, t] of m) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) r[j][i] = t;
    return r;
  };
  const MAPAS = NIVELES.slice(1).map(n => reja(n.m));
  const conectado = r => {
    const vistas = new Set([6 * 22 + 1]);
    for (const c of vistas) for (const d of [1, -1, 22, -22]) {
      const n = c + d, x = n % 22;
      if (n >= 0 && n < 286 && Math.abs(x - c % 22) < 2 && !r[n / 22 | 0][x]) vistas.add(n);
    }
    return vistas.size === r.flat().filter(v => !v).length;
  };
  for (let n = 21; n <= 100; n++) {
    let s = n * 7919 + SEMILLAS[n - 21] * 104729;
    const azar = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const mitad = () => {
      let r = MAPAS[azar() * MAPAS.length | 0];
      if (azar() < 0.5) r = [...r].reverse();
      return azar() < 0.5 ? r.map(f => [...f].reverse()) : r;
    };
    let r;
    do { const a = mitad(), b = mitad(); r = a.map((f, y) => [...f.slice(0, 11), ...b[y].slice(11)]); } while (!conectado(r) || r.flat().filter(Boolean).length < 9);
    const m = [], e = [];
    r.forEach((f, y) => f.forEach((t, x) => t && m.push([x, y, 1, 1, t])));
    const tope = { torreta: n > 50 ? 1 : 3, patrulla: 3, cohete: 3, minador: 2, cazador: 1 + n / 33 | 0, franco: 1 + n / 40 | 0 };
    let puntos = 7 + (n - 21) * 0.115;
    while (e.length < 9) {
      const valen = Object.keys(COSTE).filter(t => COSTE[t] <= puntos && e.filter(k => k[0] === t).length < tope[t]);
      if (!valen.length) break;
      const tipo = valen[azar() * valen.length | 0];
      let x, y;
      do { x = 12 + (azar() * 10 | 0); y = azar() * 13 | 0; } while (r[y][x] || e.some(o => Math.hypot(o[1] - x - 0.5, o[2] - y - 0.5) < 2.1));
      e.push([tipo, x + 0.5, y + 0.5]);
      puntos -= COSTE[tipo];
    }
    // Cada cierto número de niveles, uno de los enemigos es de un tipo especial.
    const cambia = (antes, por) => { const o = e.find(k => antes.includes(k[0])); if (o) o[0] = por; };
    if (n >= 25 && n % 5 === 0) cambia(['torreta', 'patrulla', 'minador', 'cohete'], 'fantasma');
    if (n >= 50 && n % 10 === 5) cambia(['patrulla', 'cohete', 'torreta', 'cazador'], 'sombra');
    NIVELES.push({ m, e });
  }
})();
