/* Canal directo entre el móvil y la pantalla por la red local (WebRTC), sin servidores: se presentan a través del
   relé cifrado. No ordena ni reintenta; si no se abre o se corta, los mensajes siguen yendo por el relé. */
class Directo {
  cola = Promise.resolve(); pc = null; dc = null; n = null; visto = 0; pendientes = [];
  constructor(senalar, recibir) { this.senalar = senalar; this.recibir = recibir; }
  vivo() { return this.dc?.readyState === 'open' && performance.now() - this.visto < 450; }
  enviar(x) { if (this.dc?.readyState === 'open' && this.dc.bufferedAmount < 2000) try { this.dc.send(JSON.stringify(x)); } catch {} }
  cerrar() { const pc = this.pc; this.pc = this.dc = this.n = null; this.pendientes = []; pc?.close(); }
  nuevo(n) {
    this.cerrar();
    const pc = this.pc = new RTCPeerConnection();
    this.n = n;
    pc.onicecandidate = e => { if (pc === this.pc && e.candidate?.candidate) this.senalar({ n, c: e.candidate.toJSON() }); };
    pc.ondatachannel = e => this.usar(e.channel);
    return pc;
  }
  usar(dc) {
    this.dc = dc;
    dc.onmessage = e => {
      if (dc !== this.dc || typeof e.data !== 'string' || e.data.length > 1000) return;
      this.visto = performance.now();
      try { this.recibir(JSON.parse(e.data)); } catch {}
    };
  }
  llamar() {
    if (!window.RTCPeerConnection) return;
    this.cola = this.cola.then(async () => {
      const n = crypto.getRandomValues(new Uint32Array(1))[0], pc = this.nuevo(n);
      this.usar(pc.createDataChannel('mando', { ordered: false, maxRetransmits: 0 }));
      await pc.setLocalDescription(await pc.createOffer());
      if (pc === this.pc) this.senalar({ n, d: pc.localDescription.toJSON() });
    }).catch(() => {});
  }
  senal({ n, d, c }) {
    if (!window.RTCPeerConnection) return;
    this.cola = this.cola.then(async () => {
      if (d?.type === 'offer' && n !== this.n) this.nuevo(n);
      const pc = this.pc;
      if (!pc || n !== this.n || (d && pc.remoteDescription)) return; // repetido o de un intento anterior
      if (c) return pc.remoteDescription ? pc.addIceCandidate(c) : void this.pendientes.push(c);
      await pc.setRemoteDescription(d);
      for (const k of this.pendientes.splice(0)) await pc.addIceCandidate(k).catch(() => {});
      if (d.type !== 'offer') return;
      await pc.setLocalDescription(await pc.createAnswer());
      if (pc === this.pc) this.senalar({ n, d: pc.localDescription.toJSON() });
    }).catch(() => {});
  }
}
