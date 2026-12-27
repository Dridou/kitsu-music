# Kitsu Music 🎵

Un petit bot Discord qui diffuse **ton** YouTube Music dans ton salon vocal, en direct depuis ton PC Windows.

- **Toi seul le commandes** : il n'obéit qu'au propriétaire du serveur.
- **Deux volumes indépendants** : ton curseur YouTube Music ne règle que ce que tu entends. Même en muet, les autres continuent d'écouter.
- **Il te suit** d'un vocal à l'autre, et part quand tu pars.
- **Rien que la musique** : il ne prend que le son de YouTube Music, jamais celui du reste du PC.

## Commandes

| Commande | Effet |
| --- | --- |
| `/musique` | Le bot rejoint ton vocal et diffuse |
| `/volume 0-200` | Volume pour les autres : 100 = curseur à moitié, 200 = à fond |
| `/stop` | Coupe et s'en va |

## Installation

Il faut Windows, [Firefox](https://www.mozilla.org/firefox/) à son emplacement habituel et [Node.js](https://nodejs.org) (pour `npm`).

1. Crée une application sur le [portail Discord](https://discord.com/developers/applications). Dans la page **Bot**, décoche **Public Bot**.
2. Dans ce dossier, lance `npm install`.
3. Copie `config.exemple.json` en `config.json` et mets-y l'identifiant de ton serveur.
4. Ouvre `1 - Mettre le token.bat` et colle le token du bot.
5. Ouvre `2 - Lancer le bot.bat`. La première fois, il affiche le lien pour inviter le bot. Il ne demande que trois droits : voir les salons, se connecter, parler.
6. Va dans un vocal et tape `/musique`. Une fenêtre Firefox à part s'ouvre : connecte-toi à YouTube Music et lance un titre.

Pour ne pas entendre la musique en double : clic droit sur le bot dans Discord, puis **Muet**.

## Comment ça marche

Le bot ouvre un Firefox avec son propre profil et s'y branche par WebDriver BiDi. Un script dans la page YouTube Music prend le son **avant** le curseur de volume, l'envoie au bot, et le rejoue chez toi au volume du curseur. Le bot l'encode en Opus et l'envoie à Discord.

| Fichier | Rôle |
| --- | --- |
| `bot.js` | Commandes et connexion au vocal |
| `robinet.js` | Prise du son dans la page |
| `audio.js` | Volume, tampon, encodage Opus |
| `musique.js` | Ouverture du Firefox musique |
| `curseur.js` | Ton curseur YouTube Music, réglable depuis un autre programme du PC |
| `diagnostic.js` | Montre les vocaux auxquels le bot a accès |

Tests : `npm test`. GitHub les lance à chaque changement, avec la recherche de secrets, CodeQL et l'audit des dépendances.

## Sécurité

- Le token est chiffré par Windows (DPAPI) dans `token.dpapi` : seul ton compte, sur ce PC, peut le lire.
- `token.dpapi`, `config.json` et `profil-youtube-music/` ne vont jamais dans git. **Ne partage jamais ce dernier dossier** : il contient ta connexion YouTube.
- Tant que la fenêtre musique est ouverte, Firefox écoute sur le port local 18092, sans mot de passe. Il n'est pas joignable depuis le réseau, mais un programme lancé sur ton PC pourrait piloter cette fenêtre. N'y ouvre que YouTube Music.

- Tant que le bot tourne, le tuyau local `\\.\pipe\KitsuMusic` accepte deux commandes : `GET` et `SET 0-100`. Il ne fait que lire et bouger le curseur de volume de la page YouTube Music.

## Limites

- Si le bot est arrêté brutalement, ferme aussi la fenêtre YouTube Music avant de relancer.
- Un bot Discord ne peut pas diffuser de vidéo.
- Projet personnel, sans lien avec Discord, YouTube ou Mozilla. Respecte leurs conditions d'utilisation et les droits d'auteur : elles limitent la rediffusion.

## Licence

[MIT](LICENSE)
