// Prend le son directement dans la page YouTube Music, avant le curseur de volume et avant Windows :
// le volume (ou le muet) de celui qui écoute ici ne peut donc pas toucher le stream.

/** S'exécute dans la page. Envoie du PCM 16 bits stéréo 48 kHz en base64. */
function pageTap(send) {
  // Jamais sur un autre site. (Écrit en toutes lettres : cette fonction part telle quelle dans la page.)
  if (window.top !== window || location.origin !== 'https://music.youtube.com') return;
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

const ORIGIN = 'https://music.youtube.com';

/** Ouvre la connexion au Firefox musique (sans branchement encore), ou rend null s'il ne répond pas. */
async function connect(port, tries, onEvent) {
  let socket;
  for (let i = 1; ; i++) { // Firefox qui vient de s'ouvrir met quelques secondes à écouter
    socket = new WebSocket(`ws://127.0.0.1:${port}/session`);
    if (await new Promise((ok) => { socket.onopen = () => ok(true); socket.onerror = () => ok(false); })) break;
    if (i >= tries) return null;
    await new Promise((ok) => setTimeout(ok, 500));
  }
  const waiting = new Map();
  let id = 0;
  const call = (method, params) => new Promise((ok, no) => {
    waiting.set(++id, { ok, no });
    socket.send(JSON.stringify({ id, method, params }));
  });
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.type === 'event') { onEvent?.(m); return; }
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.type === 'success') w?.ok(m.result); else w?.no(new Error(`${m.error} : ${m.message}`));
  };
  const drop = () => { for (const w of waiting.values()) w.no(new Error('fenêtre fermée')); waiting.clear(); };
  return { socket, call, drop };
}

// Firefox n'accepte qu'un branchement à la fois : tout passe par celui du bot quand il diffuse,
// sinon par un branchement court, et jamais deux ouvertures en même temps.
let tapCall = null;
let turn = Promise.resolve();
const inTurn = (job) => {
  const mine = turn.then(job);
  turn = mine.catch(() => {});
  return mine;
};

/**
 * Exécute fn(...args) dans la page YouTube Music et rend son résultat (passé en JSON).
 * Rend null si la page n'est pas ouverte ou si le branchement est pris par un autre programme.
 */
export function runInPage(port, fn, args = []) {
  const script = `(json) => location.origin === 'https://music.youtube.com' ? JSON.stringify((${fn})(...JSON.parse(json)) ?? null) : 'null'`;
  const run = async (call) => {
    const { contexts } = await call('browsingContext.getTree', { maxDepth: 0 });
    for (const c of contexts) {
      if (new URL(c.url).origin !== ORIGIN) continue; // l'adresse exacte, pas seulement son début
      const r = await call('script.callFunction', {
        functionDeclaration: script, arguments: [{ type: 'string', value: JSON.stringify(args) }],
        target: { context: c.context }, awaitPromise: false,
      });
      const value = r.type === 'success' && r.result.type === 'string' ? JSON.parse(r.result.value) : null;
      if (value !== null) return value;
    }
    return null;
  };
  return inTurn(async () => {
    if (tapCall) return run(tapCall);
    const link = await connect(port, 1);
    if (!link) return null;
    link.socket.onclose = link.drop;
    try {
      await link.call('session.new', { capabilities: {} });
      try { return await run(link.call); } finally { await link.call('session.end', {}).catch(() => {}); }
    } catch { return null; } finally { link.socket.close(); }
  });
}

/** Se branche sur le Firefox musique. onSound reçoit le PCM, onEnd est appelé si la fenêtre se ferme. */
export async function openTap(port, onSound, onEnd) {
  const script = `(send) => (${pageTap})(send)`;
  const link = await connect(port, 21, (m) => {
    if (m.method === 'script.message' && m.params.channel === 'son' && typeof m.params.data.value === 'string') onSound(Buffer.from(m.params.data.value, 'base64'));
  });
  if (!link) throw new Error('la fenêtre YouTube Music ne répond pas.');
  const { socket, call } = link;
  let stopped = false;
  socket.onclose = () => {
    link.drop();
    if (tapCall === call) tapCall = null;
    if (!stopped) { stopped = true; onEnd('fenêtre fermée'); }
  };
  const channel = [{ type: 'channel', value: { channel: 'son' } }];
  // Firefox garde le branchement d'un bot tué brutalement jusqu'à la fermeture de la fenêtre.
  await inTurn(() => call('session.new', { capabilities: {} })).catch(() => {
    stopped = true;
    socket.close();
    throw new Error('ferme la fenêtre YouTube Music, puis retape /musique.');
  });
  tapCall = call;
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
      if (tapCall === call) tapCall = null;
      // Après un réglage en cours, pour ne pas lui retirer le branchement sous les pieds.
      await inTurn(() => call('session.end', {})).catch(() => {});
      socket.close();
    },
  };
}
