import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** L'identifiant du seul serveur où le bot accepte de travailler. */
function readServer() {
  try {
    const { serveur } = JSON.parse(readFileSync(join(import.meta.dirname, 'config.json'), 'utf8'));
    if (/^\d{17,20}$/.test(serveur)) return serveur;
  } catch { /* message ci-dessous */ }
  console.error('Copie config.exemple.json en config.json, et mets-y l\'identifiant de ton serveur Discord, entre guillemets.');
  process.exit(1);
}
export const SERVER = readServer();
export const TOKEN_FILE = join(import.meta.dirname, 'token.dpapi');
