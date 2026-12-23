# Veillée

Tes séries et tes films, rangés comme sur Netflix, à partir des vidéos déjà présentes sur ton PC Windows.

*A small local "Netflix" for the videos on your Windows PC: it sorts them, finds posters and summaries, and plays them. The interface is in French.*

## Ce que ça fait

- **Range tout seul** : reconnaît séries, saisons, épisodes et films d'après les noms de fichiers et de dossiers. Tes fichiers ne sont ni déplacés, ni renommés.
- **Affiches et résumés** : trouvés sur TVmaze, AniList et Wikipédia, en français quand c'est possible, sans compte ni clé.
- **Lecteur intégré** (mpv) : MP4, MKV, TS et les autres, reprise là où tu t'es arrêté, épisode suivant, petite fenêtre épinglée au-dessus des autres.
- **Suivi** : épisodes vus, notes, favoris épinglés, recherche.
- **Espace privé** : les vidéos que tu ne veux pas montrer passent derrière un code à 4 chiffres et ne sont jamais cherchées en ligne. Le code cache, il ne chiffre pas : les fichiers restent visibles dans l'Explorateur.

Tout tourne sur ton PC. Seuls les titres de ta collection sont envoyés aux sites cités, pour trouver les infos. Aucune vidéo n'est fournie.

## Lancer depuis le code

Il faut Windows 10 ou 11 (64 bits) et [Node.js](https://nodejs.org) 24 ou plus récent. Aucun paquet npm à installer.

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
| `lecteur/` | l'habillage de mpv, en Lua |
| `partage-src/` | le lanceur Windows et la fabrication du paquet |
| `tests/` | les tests |

## Participer

Projet perso, fait en vibe coding. Tu peux l'utiliser, le modifier et le redistribuer. Les idées, bugs et améliorations sont les bienvenus dans les issues et les pull requests.

## Licence

Le code est sous licence [MIT](LICENSE). mpv et FFmpeg gardent leurs propres licences (GPL), voir [LICENCES.txt](partage-src/LICENCES.txt). Infos et images : TVmaze (CC BY-SA 4.0), AniList, Wikipédia (CC BY-SA 4.0). Projet sans lien avec Netflix.
