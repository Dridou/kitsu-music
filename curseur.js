// Le curseur de volume de YouTube Music, réglable depuis un autre programme du PC (une barre d'outils, un raccourci…)
// par un tuyau local. Deux commandes, une par connexion : « GET » et « SET 0-100 ».
// Réponse : « OK <volume> <muet 0|1> », ou « NONE » si la page YouTube Music n'est pas ouverte.
// C'est le curseur de la page elle-même : le volume envoyé sur Discord ne change pas (voir robinet.js).
import { createServer } from 'node:net';
import { runInPage } from './robinet.js';

export const PIPE = '\\\\.\\pipe\\KitsuMusic';

/** S'exécute dans la page. target = null pour lire seulement. */
function pageVolume(target) {
  const player = document.getElementById('movie_player');
  if (!player?.getVolume) return null;
  if (target !== null) {
    const v = Math.max(0, Math.min(100, Math.round(target)));
    // On bouge le curseur de la page comme le ferait la souris, pour qu'il reste d'accord avec le son.
    const input = document.querySelector('[class*="Volume"] input[type=range], [class*="volume"] input[type=range]');
    const old = document.querySelector('#volume-slider'); // ancien lecteur
    if (input) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, String(v));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (old) {
      old.value = v;
      old.dispatchEvent(new CustomEvent('change', { bubbles: true }));
    }
    if (player.getVolume() !== v) player.setVolume(v); // la page n'a pas suivi : on règle au moins le son
    if (v > 0 && player.isMuted()) player.unMute();
  }
  return { volume: player.getVolume(), muted: player.isMuted() };
}

/** Rend la réponse à une ligne de commande. */
export async function answer(line, port) {
  const [, set, value] = /^(?:GET|(SET) (\d{1,3}))$/.exec(line.trim()) ?? [];
  if (set === undefined && line.trim() !== 'GET') return 'ERR';
  const state = await runInPage(port, pageVolume, [set ? Math.min(100, Number(value)) : null]).catch(() => null);
  return state ? `OK ${state.volume} ${state.muted ? 1 : 0}` : 'NONE';
}

/** Ouvre le tuyau. port : l'accès local au Firefox musique. */
export function serveVolume(port, pipe = PIPE) {
  const server = createServer((socket) => {
    let text = '';
    socket.setEncoding('utf8');
    socket.on('error', () => {});
    socket.on('data', async (part) => {
      text += part;
      if (!text.includes('\n') || text.length > 64) { if (text.length > 64) socket.destroy(); return; }
      const line = text;
      text = '';
      socket.end(`${await answer(line, port)}\n`);
    });
  });
  server.on('error', (e) => console.error('Curseur de volume :', e.message));
  server.listen(pipe);
  return server;
}
