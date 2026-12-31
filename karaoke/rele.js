/* Une los móviles con la pantalla a través de un servidor intermedio (MQTT por WSS), así vale cualquier
   red: 4G o wifi distintos. Todo va cifrado con una clave que sale del código de la sala (solo está en el QR),
   de modo que el intermediario no ve nombres ni datos. Imita la parte de PeerJS que usa el karaoke. */
const BROKERS = window.RELE || ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];

const Peer = (() => {
  const texto = new TextEncoder(), lee = new TextDecoder();
  const hash = s => crypto.subtle.digest('SHA-256', texto.encode(s));
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const azar = () => hex(crypto.getRandomValues(new Uint8Array(12)));
  let turno = 0; // el móvil alterna de servidor en cada intento

  async function sala(id) {
    const clave = await crypto.subtle.importKey('raw', await hash('clave:' + id), 'AES-GCM', false, ['encrypt', 'decrypt']);
    return { tema: 'ktab/' + hex(await hash('tema:' + id)).slice(0, 32), clave };
  }
  async function cifrar(clave, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, clave, texto.encode(JSON.stringify(obj))));
    const m = new Uint8Array(12 + c.length);
    m.set(iv); m.set(c, 12);
    return m;
  }
  async function descifrar(clave, m) {
    if (m.length > 4096) throw new Error('grande');
    return JSON.parse(lee.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: m.slice(0, 12) }, clave, m.slice(12))));
  }

  class Emisor {
    oyentes = {};
    on(e, f) { (this.oyentes[e] ||= []).push(f); return this; }
    emit(e, ...a) { for (const f of this.oyentes[e] || []) f(...a); }
  }

  class Enlace extends Emisor {
    open = false; cerrado = false; cola = Promise.resolve();
    constructor(enviar) { super(); this.enviar = enviar; }
    abrir() { if (this.cerrado || this.open) return; this.open = true; this.emit('open'); }
    send(d) { if (this.open) this.mandar({ t: 'd', d }); }
    mandar(m) { this.cola = this.cola.then(() => this.enviar(m)).catch(() => {}); }
    close(avisar = true) {
      if (this.cerrado) return;
      if (avisar) this.mandar({ t: 'x' });
      this.cerrado = true; this.open = false;
      this.alCerrar?.();
      this.emit('close');
    }
  }

  return class extends Emisor {
    destroyed = false; clientes = []; enlaces = new Map();
    constructor(id) {
      super();
      if (typeof id === 'string') this.anfitrion(id);
      else setTimeout(() => this.destroyed || this.emit('open'));
    }
    reconnect() {}
    cliente(url, alConectar, alRecibir, alFallar) {
      const c = mqtt.connect(url, { reconnectPeriod: 3000, connectTimeout: 8000, queueQoSZero: false, timerVariant: 'native' });
      c.on('connect', () => alConectar(c));
      c.on('message', (tema, m) => alRecibir(c, tema, m));
      c.on('error', () => {});
      if (alFallar) c.on('close', alFallar);
      this.clientes.push(c);
      return c;
    }
    // La pantalla escucha en todos los servidores a la vez: si uno está caído, vale el otro.
    async anfitrion(id) {
      const { tema, clave } = await sala(id);
      if (this.destroyed) return;
      let abierto = false;
      const fallidos = new Set();
      BROKERS.forEach((url, n) => this.cliente(url, c => c.subscribe(tema + '/p', e => {
        if (e) return;
        fallidos.delete(n);
        if (!abierto) { abierto = true; this.emit('open'); }
        else this.emit('open');
      }), (c, _, bruto) => {
        this.cola = (this.cola || Promise.resolve()).then(async () => {
          const m = await descifrar(clave, bruto);
          if (!/^[0-9a-f]{24}$/.test(m.c)) return;
          let con = this.enlaces.get(m.c);
          if (m.t === 'a' && !con) {
            con = new Enlace(async x => c.publish(tema + '/c/' + m.c, await cifrar(clave, x)));
            con.alCerrar = () => this.enlaces.delete(m.c);
            this.enlaces.set(m.c, con);
            this.emit('connection', con);
            con.mandar({ t: 'ok' });
            con.abrir();
          } else if (m.t === 'd') con?.emit('data', m.d);
          else if (m.t === 'x') con?.close(false);
        }).catch(() => {});
      }, () => {
        fallidos.add(n);
        if (fallidos.size === BROKERS.length && !this.destroyed) this.emit('error', { type: 'network' });
      }));
    }
    connect(id) {
      const cid = azar(), url = BROKERS[turno++ % BROKERS.length];
      let tema, clave, c, plazo;
      const con = new Enlace(async x => {
        if (c?.connected) c.publish(tema + '/p', await cifrar(clave, { ...x, c: cid }));
      });
      con.alCerrar = () => clearTimeout(plazo);
      sala(id).then(s => {
        ({ tema, clave } = s);
        if (this.destroyed) return;
        this.cliente(url, cli => {
          c = cli;
          c.subscribe(tema + '/c/' + cid, e => {
            if (e || con.open) return;
            con.mandar({ t: 'a' });
            clearTimeout(plazo);
            plazo = setTimeout(() => con.open || this.emit('error', { type: 'peer-unavailable' }), 6000);
          });
        }, async (_, __, bruto) => {
          let m;
          try { m = await descifrar(clave, bruto); } catch { return; }
          if (m.t === 'ok') { clearTimeout(plazo); con.abrir(); }
          else if (m.t === 'd') { con.abrir(); con.emit('data', m.d); }
          else if (m.t === 'x') con.close(false);
        });
      });
      this.enlaces.set(cid, con);
      return con;
    }
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      const enlaces = [...this.enlaces.values()];
      for (const con of enlaces) con.close();
      const fin = () => this.clientes.forEach(c => c.end(true));
      Promise.all(enlaces.map(e => e.cola)).then(fin, fin);
    }
  };
})();
