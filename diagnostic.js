// État du bot sur le serveur, sans rien modifier et sans afficher le token.
import { Client, Events, GatewayIntentBits, PermissionFlagsBits as P } from 'discord.js';
import { findMusicWindow, powershell } from './musique.js';
import { SERVER, TOKEN_FILE } from './config.js';
const token = await powershell(`$s = ConvertTo-SecureString (Get-Content -Raw -LiteralPath $env:TOKEN_FILE).Trim()
[Net.NetworkCredential]::new('', $s).Password`, { TOKEN_FILE });
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
client.once(Events.ClientReady, async () => {
  const g = client.guilds.cache.get(SERVER);
  console.log('serveurs :', client.guilds.cache.size, '| sur le bon serveur :', !!g);
  if (g) {
    console.log('commandes :', (await g.commands.fetch()).map((c) => c.name).join(', ') || 'aucune');
    const place = (id) => g.voiceStates.cache.get(id)?.channel?.name ?? 'aucun vocal';
    console.log('propriétaire :', place(g.ownerId), '| bot :', place(client.user.id));
    for (const c of g.channels.cache.filter((c) => c.isVoiceBased()).values()) {
      const p = c.permissionsFor(g.members.me);
      console.log(` ${c.name} : voir ${p.has(P.ViewChannel)}, connexion ${p.has(P.Connect)}, parler ${p.has(P.Speak)}`);
    }
  }
  console.log('fenêtre YouTube Music :', await findMusicWindow() ?? 'fermée');
  await client.destroy(); process.exit(0);
});
await client.login(token);
