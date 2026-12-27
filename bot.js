import { join } from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Client, Events, GatewayIntentBits, MessageFlags, SlashCommandBuilder } from 'discord.js';
import {
  createAudioPlayer, createAudioResource, entersState, joinVoiceChannel,
  NoSubscriberBehavior, StreamType, VoiceConnectionStatus,
} from '@discordjs/voice';
import { LiveBuffer, opusStream, setLevel } from './audio.js';
import { openMusicWindow, PORT, powershell } from './musique.js';
import { openTap } from './robinet.js';
import { serveVolume } from './curseur.js';
import { SERVER, TOKEN_FILE } from './config.js';


const commands = [
  new SlashCommandBuilder().setName('musique').setDescription('Diffuse mon YouTube Music dans mon salon vocal'),
  new SlashCommandBuilder().setName('stop').setDescription('Arrête la musique et fait partir le bot'),
  new SlashCommandBuilder().setName('volume').setDescription('Volume de la musique pour les autres (le tien ne change pas)')
    .addIntegerOption((o) => o.setName('pourcent').setDescription('0 à 200, 100 = normal').setMinValue(0).setMaxValue(200).setRequired(true)),
].map((c) => c.setDefaultMemberPermissions(0).toJSON());

const VOLUME_FILE = join(import.meta.dirname, 'volume.json');
let volume = 100;
try { volume = JSON.parse(readFileSync(VOLUME_FILE, 'utf8')).pourcent; } catch { /* pas encore réglé */ }

let session = null;

async function stop() {
  const old = session;
  session = null;
  if (!old) return;
  const closed = old.tap?.close();
  old.player.stop(true);
  if (old.connection.state.status !== VoiceConnectionStatus.Destroyed) old.connection.destroy();
  await closed;
}

async function start(channel) {
  if (!channel.joinable) throw new Error("ton vocal est privé (ou plein) et je n'y ai pas accès. Essaie dans un vocal ouvert, ou ajoute-moi à ce salon.");
  if (!channel.speakable) throw new Error(`je n'ai pas le droit de parler dans « ${channel.name} ».`);
  await openMusicWindow();
  await stop();

  const connection = joinVoiceChannel({
    channelId: channel.id, guildId: channel.guild.id,
    adapterCreator: channel.guild.voiceAdapterCreator, selfDeaf: true, selfMute: false,
  });
  const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
  const current = { connection, player, tap: null };
  session = current;
  const stopThis = () => { if (session === current) stop(); };

  connection.on('error', (e) => { console.error('Vocal :', e.message); stopThis(); });
  player.on('error', (e) => { console.error('Lecture :', e.message); stopThis(); });
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    // Déplacé de salon : ça se reconnecte tout seul. Expulsé : on s'arrête.
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5000),
      ]);
    } catch { stopThis(); }
  });

  try { await entersState(connection, VoiceConnectionStatus.Ready, 20000); }
  catch { stopThis(); throw new Error("je n'arrive pas à entrer dans le vocal."); }
  if (session !== current) return;

  const live = new LiveBuffer();
  try {
    current.tap = await openTap(PORT, (pcm) => live.push(setLevel(pcm, volume)), (reason) => {
      console.log('Musique arrêtée :', reason);
      stopThis();
    });
  } catch (e) { stopThis(); throw e; }
  if (session !== current) { await current.tap.close(); return; }
  player.play(createAudioResource(opusStream(live), { inputType: StreamType.Opus }));
  connection.subscribe(player);
  console.log(`Musique en direct dans « ${channel.name} ».`);
}

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

client.once(Events.ClientReady, async () => {
  const guild = client.guilds.cache.get(SERVER);
  if (!guild) {
    console.log("Le bot n'est pas encore sur le serveur. Ouvre ce lien pour l'inviter :");
    // Voir les salons + se connecter + parler, rien d'autre
    console.log(`https://discord.com/oauth2/authorize?client_id=${client.user.id}&permissions=3146752&scope=bot+applications.commands`);
    return;
  }
  await ready(guild);
});
client.on(Events.GuildCreate, (guild) => { if (guild.id === SERVER) return ready(guild); });

async function ready(guild) {
  await guild.commands.set(commands);
  console.log('Prêt. Va dans un vocal et tape /musique.');
  // Après une mise à jour : reprend dans le vocal du propriétaire, sans retaper la commande.
  if (process.argv.includes('--reprendre')) {
    const channel = guild.voiceStates.cache.get(guild.ownerId)?.channel;
    if (channel) await start(channel).catch((e) => console.error('Reprise :', e.message));
  }
}

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  // Seul le propriétaire du serveur commande, même si d'autres sont admins.
  if (interaction.guildId !== SERVER || interaction.user.id !== interaction.guild.ownerId) {
    await interaction.reply({ content: 'Seul le propriétaire du serveur peut lancer la musique 🎵', flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    if (interaction.commandName === 'stop') {
      stop();
      await interaction.editReply('Musique coupée.');
      return;
    }
    if (interaction.commandName === 'volume') {
      volume = interaction.options.getInteger('pourcent', true);
      writeFileSync(VOLUME_FILE, JSON.stringify({ pourcent: volume }));
      await interaction.editReply(`🔊 Musique à **${volume} %** pour les autres. Ton volume à toi ne change pas.`);
      return;
    }
    const channel = interaction.guild.voiceStates.cache.get(interaction.user.id)?.channel;
    if (!channel) { await interaction.editReply("Va d'abord dans un salon vocal."); return; }
    await start(channel);
    await interaction.editReply(`🎵 C'est parti dans **${channel.name}**. Lance un titre dans la fenêtre YouTube Music.\nPour ne pas l'entendre en double : clic droit sur le bot > Muet.`);
  } catch (e) {
    console.error(e);
    await interaction.editReply(`Raté : ${e.message}`);
  }
});

// Le bot suit le propriétaire d'un vocal à l'autre, et part avec lui.
client.on(Events.VoiceStateUpdate, (before, after) => {
  if (!session || after.guild.id !== SERVER || after.id !== after.guild.ownerId) return;
  if (before.channelId === after.channelId) return;
  const channel = after.channel;
  if (!channel || !channel.joinable || !channel.speakable) { stop(); return; }
  session.connection.rejoin({ channelId: channel.id, selfDeaf: true, selfMute: false });
});

client.on(Events.Error, (e) => console.error('Discord :', e.message));
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, async () => { await stop(); client.destroy(); process.exit(0); });

if (!existsSync(TOKEN_FILE)) {
  console.error('Pas de token. Lance d\'abord « 1 - Mettre le token.bat ».');
  process.exit(1);
}
const token = await powershell(
  `$s = ConvertTo-SecureString (Get-Content -Raw -LiteralPath $env:TOKEN_FILE).Trim()
   [Net.NetworkCredential]::new('', $s).Password`, { TOKEN_FILE });
await client.login(token).catch((e) => { console.error('Connexion refusée :', e.message); process.exit(1); });
serveVolume(PORT); // mon curseur YouTube Music, réglable depuis un autre programme du PC
