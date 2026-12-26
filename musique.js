import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = import.meta.dirname;
export const PROFILE = join(ROOT, 'profil-youtube-music');
const FIREFOX = 'C:\\Program Files\\Mozilla Firefox\\firefox.exe';
export const PORT = 18092; // accès local au Firefox musique, voir robinet.js

export async function powershell(script, env = {}) {
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
    { windowsHide: true, // Sans PSModulePath : hérité de PowerShell 7, il empêche de déchiffrer le token.
      env: { ...process.env, ...env, PSModulePath: '' } });
  return stdout.trim();
}

/** { pid, branchable } du Firefox réservé à la musique, ou null s'il est fermé. */
export async function findMusicWindow() {
  const out = await powershell(`
    $all = @(Get-CimInstance Win32_Process -Filter "Name='firefox.exe'")
    $mine = @($all | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:MUSIC_PROFILE) -and $_.CommandLine -notmatch '-contentproc' })
    $ids = $mine.ProcessId
    $mine | Where-Object { $ids -notcontains $_.ParentProcessId } | Select-Object -First 1 | ForEach-Object { "$($_.ProcessId) $($_.CommandLine.Contains('-remote-debugging-port'))" }`,
    { MUSIC_PROFILE: PROFILE });
  if (!out) return null;
  const [pid, branchable] = out.split(' ');
  return { pid: Number(pid), branchable: branchable === 'True' };
}

/** Ouvre YouTube Music dans son Firefox à part, si ce n'est pas déjà fait. */
export async function openMusicWindow() {
  const open = await findMusicWindow();
  if (open?.branchable) return;
  if (open) throw new Error('ferme la fenêtre YouTube Music, puis retape /musique : elle doit se rouvrir avec le nouveau réglage.');
  if (!existsSync(PROFILE)) mkdirSync(PROFILE);
  writeFileSync(join(PROFILE, 'user.js'), [
    'user_pref("browser.aboutwelcome.enabled", false);',
    'user_pref("browser.shell.checkDefaultBrowser", false);',
    'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
    'user_pref("termsofuse.bypassNotification", true);',
    '',
  ].join('\n'));
  spawn(FIREFOX, ['-no-remote', '-profile', PROFILE, '-remote-debugging-port', String(PORT), 'https://music.youtube.com'],
    { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await findMusicWindow()) return;
  }
  throw new Error("La fenêtre YouTube Music ne s'est pas ouverte.");
}
