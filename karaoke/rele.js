/* Une los móviles con la pantalla a través de un servidor intermedio (MQTT por WSS), así vale cualquier
   red: 4G o wifi distintos. Todo va cifrado con una clave que sale del código de la sala (solo está en el QR),
   de modo que el intermediario no ve nombres ni datos. Imita la parte de PeerJS que usa el karaoke. */
const BROKERS = window.RELE || ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];

const Peer = (() => {
  const texto = new TextEncoder(), lee = new TextDecoder();
  const hash = s => crypto.subtle.digest('SHA-256', texto.encode(s));
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const azar = () => hex(crypto.getRandomValues(new Uint8Array(12)));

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
    cliente(url, alConectar, alRecibir, alFallar) {
      // Sonda cada 12 s aunque haya tráfico de salida: así se nota enseguida una conexión muerta (cambio de wifi, reposo).
      const c = mqtt.connect(url, {
        keepalive: 12, reschedulePings: false, reconnectPeriod: 3000, connectTimeout: 8000,
        queueQoSZero: false, resubscribe: false, timerVariant: 'native'
      });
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
      const fallidos = new Set();
      BROKERS.forEach((url, n) => this.cliente(url, c => c.subscribe(tema + '/p', e => {
        if (e) return;
        fallidos.delete(n);
        this.emit('open');
      }), (c, _, bruto) => {
        this.cola = (this.cola || Promise.resolve()).then(async () => {
          const m = await descifrar(clave, bruto);
          if (!/^[0-9a-f]{24}$/.test(m.c)) return;
          let con = this.enlaces.get(m.c);
          if (m.t === 'a' && !con) {
            const hablar = async (via, x) => via.publish(tema + '/c/' + m.c, await cifrar(clave, x));
            con = new Enlace(x => hablar(con.via, x));
            con.via = c;
            con.contestar = via => hablar(via, { t: 'ok' });
            con.alCerrar = () => this.enlaces.delete(m.c);
            this.enlaces.set(m.c, con);
            this.emit('connection', con);
            con.mandar({ t: 'ok' });
            con.abrir();
          } else if (m.t === 'a') await con.contestar(c);
          else if (m.t === 'd' && con) { con.via = c; con.emit('data', m.d); } // por donde habla el móvil se le responde
          else if (m.t === 'x') con?.close(false);
        }).catch(() => {});
      }, () => {
        fallidos.add(n);
        if (fallidos.size === BROKERS.length && !this.destroyed) this.emit('error', { type: 'network' });
      }));
    }
    // El móvil llama por todos los servidores a la vez y se queda con el primero por el que conteste la pantalla.
    connect(id) {
      const cid = azar(), clientes = [];
      let tema, clave, elegido = null, plazo, llamada;
      const publicar = async (c, x) => {
        const m = await cifrar(clave, { ...x, c: cid });
        if (c.connected) c.publish(tema + '/p', m);
      };
      const con = new Enlace(async x => { if (elegido) await publicar(elegido, x); });
      const llamar = c => { if (!con.open && !con.cerrado) publicar(c, { t: 'a' }).catch(() => {}); };
      con.alCerrar = () => { clearTimeout(plazo); clearInterval(llamada); };
      sala(id).then(s => {
        ({ tema, clave } = s);
        if (this.destroyed) return;
        // Si la pantalla se estaba recargando, la primera llamada se pierde: se repite.
        llamada = setInterval(() => clientes.forEach(llamar), 2000);
        for (const url of BROKERS) clientes.push(this.cliente(url, c => c.subscribe(tema + '/c/' + cid, e => {
          if (e || con.open || con.cerrado) return;
          llamar(c);
          clearTimeout(plazo);
          plazo = setTimeout(() => con.open || this.emit('error', { type: 'peer-unavailable' }), 7000);
        }), async (c, _, bruto) => {
          let m;
          try { m = await descifrar(clave, bruto); } catch { return; }
          if (con.cerrado || (elegido && c !== elegido)) return;
          if (!elegido) {
            elegido = c;
            clearTimeout(plazo); clearInterval(llamada);
            clientes.forEach(o => o !== c && o.end(true));
          }
          if (m.t === 'x') return con.close(false);
          con.abrir();
          if (m.t === 'd') con.emit('data', m.d);
        }));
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
