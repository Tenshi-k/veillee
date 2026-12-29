# Veillée

Tes séries et tes films, rangés comme sur Netflix, à partir des vidéos déjà présentes sur ton PC Windows.

*A small local "Netflix" for the videos on your Windows PC: it sorts them, finds posters and summaries, and plays them. The interface is in French.*

![L'accueil de Veillée](captures/accueil.jpg)

<sub>Captures prises sur une vraie collection. Les affiches et les images appartiennent à leurs ayants droit. Aucune vidéo n'est fournie avec Veillée.</sub>

## Installer

**[Télécharger Veillee.zip](https://github.com/Tenshi-k/veillee/releases/latest/download/Veillee.zip)** (environ 148 Mo, tout est dedans, rien d'autre à installer).

1. Clic droit sur le fichier, puis « Extraire tout ». Mets le dossier où tu veux.
2. Ouvre `Veillee.exe`.
3. Si Windows affiche « Windows a protégé votre ordinateur », clique sur « Informations complémentaires », puis « Exécuter quand même ». L'appli n'a pas de signature payante, c'est pour ça.
4. Choisis le dossier où sont tes vidéos. Veillée fait le reste.

Il faut Windows 10 ou 11, en 64 bits.

**Mettre à jour** : ferme Veillée et remplace le dossier par le nouveau. Ta progression est gardée à part, dans `%LOCALAPPDATA%\Veillee`.

## Ce que ça fait

- **Range tout seul** : reconnaît séries, saisons, épisodes et films d'après les noms de fichiers et de dossiers. Tes fichiers ne sont ni déplacés, ni renommés.
- **Affiches et résumés** : trouvés sur TVmaze, AniList et Wikipédia, en français quand c'est possible, sans compte ni clé.
- **Toujours à jour** : tu ajoutes ou retires une vidéo dans un dossier surveillé, Veillée s'en rend compte toute seule.
- **Lecteur dans la même fenêtre** : MP4, MKV, TS, reprise là où tu t'es arrêté, épisode suivant, mini-fenêtre épinglée au-dessus des autres. Les formats rares s'ouvrent dans mpv.
- **Léger** : s'ouvre dans Chrome s'il est installé, sinon dans Edge.
- **Suivi** : épisodes vus, notes, favoris épinglés, recherche.
- **Espace privé** : les vidéos que tu ne veux pas montrer passent derrière un code à 4 chiffres et ne sont jamais cherchées en ligne. Le code cache, il ne chiffre pas : les fichiers restent visibles dans l'Explorateur.

Tout tourne sur ton PC. Seuls les titres de ta collection sont envoyés aux sites cités, pour trouver les infos. Aucune vidéo n'est fournie.

## En images

**Une série** : où tu en es, tes notes, un résumé court sans spoilers et le résumé complet si tu le demandes.

![La page d'une série](captures/serie.jpg)

**Le lecteur** : sauts de 10 ou 20 secondes, vitesse, langue, sous-titres, épinglage.

![Le lecteur](captures/lecteur.jpg)

**La collection** : séries et films, avec leurs affiches.

![La collection](captures/collection.jpg)

**L'espace privé** : ouvert avec ton code, refermé tout seul après 10 minutes sans rien faire.

![L'espace privé](captures/prive.png)

## Comment ça marche

1. **Il lit les noms** de fichiers et de dossiers pour deviner la série, la saison et l'épisode. Quand le nom ne suffit pas, il compare la durée des vidéos avec celle des épisodes connus.
2. **Il cherche les infos** sur TVmaze, AniList et Wikipédia, puis les garde sur ton PC. Ensuite, tout marche sans connexion.
3. **Il lit la vidéo dans la page** et note où tu t'arrêtes. Les MP4 passent tels quels. Les TS et les MKV sont réemballés à la volée par ffmpeg, sans toucher à l'image. Si le navigateur ne connaît pas le format, mpv prend le relais.

S'il se trompe d'épisode, « Corriger le classement » sur la page de la série permet de le remettre en place. Si un dossier mélange plusieurs choses, tu coches ce que tu veux voir, et le reste va dans l'espace privé.

## Lancer depuis le code

Pour modifier l'appli, il faut [Node.js](https://nodejs.org) 24 ou plus récent. Aucun paquet npm à installer.

1. Récupère le code : `git clone`, ou le bouton « Code » puis « Download ZIP ».
2. Télécharge [mpv pour Windows](https://mpv.io/installation/) et mets `mpv.exe` dans `outils/mpv/`.
3. Télécharge [FFmpeg pour Windows](https://www.gyan.dev/ffmpeg/builds/) (version « essentials ») et mets son dossier dans `outils/ffmpeg/`.
4. Lance `npm start`, ou double-clique sur `Veillee.vbs`.

```
outils/
  mpv/mpv.exe
  ffmpeg/ffmpeg-x.y-essentials_build/bin/ffmpeg.exe
  ffmpeg/ffmpeg-x.y-essentials_build/bin/ffprobe.exe
```

| Commande | Effet |
|---|---|
| `npm start` | lance l'appli |
| `npm test` | lance les tests, sur une base temporaire |
| `npm run paquet` | fabrique `partage/Veillee.zip`, prêt à donner à quelqu'un qui n'a pas Node |

## Touches du lecteur

| Touche | Effet |
|---|---|
| Flèches gauche et droite | 10 secondes (20 avec Maj) |
| Flèches haut et bas | volume |
| Espace, F, Échap | pause, plein écran, fermer |
| T | épingler au-dessus des autres fenêtres |
| N, P | épisode suivant, précédent |
| A, S | langue, sous-titres |

## Où est quoi

| Dossier | Contenu |
|---|---|
| `src/` | le serveur local : rangement, recherche d'infos, base SQLite, lecteur |
| `web/` | l'interface, en JavaScript simple |
| `lecteur/` | l'habillage de mpv, le lecteur de secours, en Lua |
| `partage-src/` | le lanceur Windows et la fabrication du paquet |
| `tests/` | les tests |

## Participer

Projet perso, fait en vibe coding. Tu peux l'utiliser, le modifier et le redistribuer. Les idées, bugs et améliorations sont les bienvenus dans les issues et les pull requests.

## Licence

Le code est sous licence [MIT](LICENSE). mpv et FFmpeg gardent leurs propres licences (GPL), voir [LICENCES.txt](partage-src/LICENCES.txt). Infos et images : TVmaze (CC BY-SA 4.0), AniList, Wikipédia (CC BY-SA 4.0). Projet sans lien avec Netflix.
