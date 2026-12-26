// Prend le son directement dans la page YouTube Music, avant le curseur de volume et avant Windows :
// le volume (ou le muet) de celui qui écoute ici ne peut donc pas toucher le stream.

/** S'exécute dans la page. Envoie du PCM 16 bits stéréo 48 kHz en base64. */
function pageTap(send, origin) {
  if (window.top !== window || location.origin !== origin) return; // jamais sur un autre site
  // Déjà branché par un lancement précédent du bot : on change seulement de destinataire.
  if (window.robinetKitsu) { window.robinetKitsu.send = send; return; }
  const tap = window.robinetKitsu = { send };
  const seen = new WeakSet();
  let context;
  const attach = (element) => {
    if (seen.has(element)) return;
    seen.add(element);
    const stream = element.mozCaptureStream();
    let input, processor, local;
    // Firefox rend l'élément muet dès qu'on prend son son : on le rejoue ici, au volume du curseur.
    const follow = () => local?.gain.setTargetAtTime(element.muted ? 0 : element.volume, context.currentTime, 0.01);
    const connect = () => {
      input?.disconnect();
      input = null;
      if (!stream.getAudioTracks().some((t) => t.readyState === 'live')) return;
      context ??= new AudioContext({ sampleRate: 48000 });
      context.resume();
      processor ??= makeProcessor();
      if (!local) {
        local = context.createGain();
        local.gain.value = element.muted ? 0 : element.volume;
        local.connect(context.destination);
      }
      input = context.createMediaStreamSource(new MediaStream(stream.getAudioTracks().filter((t) => t.readyState === 'live').slice(-1)));
      input.connect(processor);
      input.connect(local);
    };
    stream.addEventListener('addtrack', connect);
    stream.addEventListener('removetrack', connect);
    element.addEventListener('volumechange', follow);
    element.addEventListener('playing', () => context?.resume());
    connect();
    // Branché en cours de titre, Firefox resterait muet plusieurs secondes : se replacer au même endroit l'évite.
    if (element.currentTime > 0.5) element.currentTime = element.currentTime;
  };
  const makeProcessor = () => {
    const node = context.createScriptProcessor(2048, 2, 2);
    node.onaudioprocess = ({ inputBuffer }) => {
      const left = inputBuffer.getChannelData(0), right = inputBuffer.getChannelData(1);
      const pcm = new Int16Array(left.length * 2);
      let sound = false;
      for (let i = 0; i < left.length; i++) {
        pcm[2 * i] = Math.max(-1, Math.min(1, left[i])) * 32767;
        pcm[2 * i + 1] = Math.max(-1, Math.min(1, right[i])) * 32767;
        sound ||= pcm[2 * i] !== 0 || pcm[2 * i + 1] !== 0;
      }
      if (!sound) return; // en pause : rien à envoyer
      const bytes = new Uint8Array(pcm.buffer);
      let text = '';
      for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      tap.send(btoa(text));
    };
    node.connect(context.destination); // sortie vide : sert seulement à le faire tourner
    return node;
  };
  document.addEventListener('playing', (e) => { if (e.target instanceof HTMLMediaElement) attach(e.target); }, true);
  const already = () => document.querySelectorAll('video, audio').forEach((m) => { if (!m.paused) attach(m); });
  already();
}

/** Se branche sur le Firefox musique. onSound reçoit le PCM, onEnd est appelé si la fenêtre se ferme. */
export async function openTap(port, onSound, onEnd, origin = 'https://music.youtube.com') {
  const script = `(send) => (${pageTap})(send, ${JSON.stringify(origin)})`;
  let socket;
  for (let i = 0; ; i++) { // Firefox qui vient de s'ouvrir met quelques secondes à écouter
    socket = new WebSocket(`ws://127.0.0.1:${port}/session`);
    if (await new Promise((ok) => { socket.onopen = () => ok(true); socket.onerror = () => ok(false); })) break;
    if (i === 20) throw new Error('la fenêtre YouTube Music ne répond pas.');
    await new Promise((ok) => setTimeout(ok, 500));
  }
  const waiting = new Map();
  let id = 0, stopped = false;
  const call = (method, params) => new Promise((ok, no) => {
    waiting.set(++id, { ok, no });
    socket.send(JSON.stringify({ id, method, params }));
  });
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.type === 'event') {
      if (m.method === 'script.message' && m.params.channel === 'son' && typeof m.params.data.value === 'string') onSound(Buffer.from(m.params.data.value, 'base64'));
      return;
    }
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.type === 'success') w?.ok(m.result); else w?.no(new Error(`${m.error} : ${m.message}`));
  };
  socket.onclose = () => {
    for (const w of waiting.values()) w.no(new Error('fenêtre fermée'));
    if (!stopped) { stopped = true; onEnd('fenêtre fermée'); }
  };
  const channel = [{ type: 'channel', value: { channel: 'son' } }];
  // Firefox n'accepte qu'un branchement, et garde celui d'un bot tué brutalement jusqu'à sa fermeture.
  await call('session.new', { capabilities: {} }).catch(() => {
    stopped = true;
    socket.close();
    throw new Error('ferme la fenêtre YouTube Music, puis retape /musique.');
  });
  await call('session.subscribe', { events: ['script.message'] });
  await call('script.addPreloadScript', { functionDeclaration: script, arguments: channel });
  const { contexts } = await call('browsingContext.getTree', { maxDepth: 0 });
  for (const c of contexts) {
    await call('script.callFunction', { functionDeclaration: script, arguments: channel, target: { context: c.context }, awaitPromise: false, userActivation: true });
  }
  return {
    call,
    async close() {
      stopped = true;
      await call('session.end', {}).catch(() => {});
      socket.close();
    },
  };
}
