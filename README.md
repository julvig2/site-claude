# Mon site de rediffs

Site simple pour regarder les rediffusions de mes streams, plus d'autres contenus (clips, projets, infos).
Il n'y a rien à installer : ce sont juste des fichiers HTML, CSS et JavaScript.

## Pages

| Page | Contenu |
|---|---|
| `index.html` | Accueil : la dernière rediff, les rediffs récentes, un aperçu du reste |
| `redifs.html` | Toutes les rediffs, avec une recherche et un filtre par catégorie |
| `video.html?id=...` | Le lecteur d'une rediff, la frise des chapitres (avec une image par chapitre), les likes et commentaires (connexion Twitch), et des suggestions |
| `autres.html` | « Info » : planning, setup, clips… (modifiable depuis l'espace admin) |
| `a-propos.html` | Présentation et liens vers les réseaux |
| `admin.html` | **Administration** (visible dans le menu seulement pour le propriétaire et les modérateurs) : tableau de bord, rediffs, Info, commentaires et bannissements, réglages du site, images, équipe, sauvegarde |
| `soutenir.html` | Page de dons avec le panneau Ko-fi intégré (carte bancaire ou PayPal) |

## Modifier le contenu

Le plus simple : **Connexion** (en haut à droite) avec ton compte Twitch, puis l'onglet **⚙ Administration**. Tu y gères les rediffs, les cartes Info, les commentaires, les réglages (slogan, À propos, chaînes, liens), les images, les modérateurs et les sauvegardes.

Les valeurs par défaut sont dans `assets/js/contenu.js` :

- ton pseudo, ton slogan et ta chaîne Twitch (pour le bouton « Le live ») ;
- ton lien de dons (bouton « Soutenir ») et ton invitation Discord (bloc « La commu » de l'accueil) ;
- tes réseaux sociaux ;
- la liste des rediffs ;
- les cartes « Info » par défaut (ensuite, elles se modifient depuis l'espace admin) ;
- le texte de la page « À propos ».

### Ajouter une rediff

Depuis l'onglet **Rediffs** de l'**Administration** (`admin.html`) : connecte-toi avec Twitch, colle le lien YouTube de ta rediff (mise en « non répertoriée ») et clique sur **Publier**.
Pour installer l'espace admin la première fois, suis le guide [`worker/INSTALLATION.md`](worker/INSTALLATION.md).

Tu peux aussi ajouter une rediff à la main dans la liste `redifs` de `assets/js/contenu.js` :

```js
{ id: "mon-stream", titre: "Titre", date: "2026-09-30", duree: "3h20",
  categorie: "Just Chatting", source: "youtube", video: "ID_YOUTUBE", description: "..." },
```

### Changer les couleurs

Dans `assets/css/style.css`, bloc « Thème moderne » : modifie `--accent` et `--accent-2` (les deux couleurs du dégradé), et `--accent-rgb` / `--accent-2-rgb` (les mêmes couleurs écrites « R, G, B », pour les halos). Actuellement : rouge `#ef4444` → orange `#f97316`.

## Bouton « Live »

Le bouton du menu affiche **Live OFF** (gris) quand tu ne streames pas et **EN LIVE** (rouge) quand tu es en live sur Twitch ou Kick. Pendant un live, ton stream s'affiche aussi en haut de l'accueil. Le statut est vérifié toutes les 2 minutes : Twitch via le service gratuit [DecAPI](https://decapi.me), Kick via le serveur Cloudflare.

## Likes et commentaires

Sur chaque rediff publiée depuis l'espace admin, les viewers peuvent se connecter avec Twitch pour liker et commenter (500 caractères max, un commentaire toutes les 15 secondes). Chacun peut supprimer ses commentaires. Dans l'Administration, l'onglet **Commentaires** liste tous les commentaires du site : tu peux les supprimer et **bannir** un compte (il ne peut plus liker ni commenter).

## Équipe

Le **propriétaire** est le pseudo Twitch de la variable `ADMIN_LOGIN` dans Cloudflare. Depuis l'onglet **Équipe**, il peut ajouter des **modérateurs** : ils ont accès à toute l'administration, sauf la gestion de l'équipe et la restauration d'une sauvegarde.

## Mettre le site en ligne (gratuit, avec Cloudflare)

Le site actuel est en ligne sur **https://julvig.julvig.workers.dev** (projet `julvig` dans Workers & Pages).

Le site est hébergé chez Cloudflare, comme le serveur. Seuls les fichiers du site sont envoyés : les pages `.html` et le dossier `assets/` (pas `tests/`, `worker/` ni ce README).

**Première fois :**
1. Sur https://dash.cloudflare.com, ouvre **Compute (Workers) → Workers & Pages → Créer → Pages → Importer des ressources** (« Upload assets »).
2. Donne un nom au projet, par exemple `julvig` : le site sera à l'adresse `https://julvig.pages.dev`.
3. Glisse le **dossier du site** (ou le fichier `site-julvig.zip`), puis clique sur **Déployer**.
4. Sur https://dev.twitch.tv/console/apps, ouvre l'application, puis **Gérer**, et ajoute l'URL de redirection `https://julvig.pages.dev/admin.html` (avec le nom choisi à l'étape 2). Sans ça, la connexion Twitch est refusée.

**À chaque mise à jour :** ouvre le projet Pages, puis **Créer un déploiement**, glisse le nouveau dossier ou zip du site et clique sur **Déployer**.

## Tests

Le dossier [`tests/`](tests/README.md) contient des tests automatiques qui vérifient tout le site dans un vrai navigateur.

## Voir le site sur ton ordinateur

Dans le dossier du site, lance :

```bash
python3 -m http.server
```

Ouvre ensuite http://localhost:8000. Le lecteur Twitch a besoin d'un vrai nom de domaine : sur ton ordinateur, les vidéos Twitch ne marcheront qu'avec `localhost`, pas en ouvrant directement le fichier.
