# Tests du site

Vérifient tout le site dans un vrai navigateur (Chromium), avec un serveur Cloudflare **simulé** :
rien n'est envoyé au vrai serveur ni à Twitch.

```bash
cd tests
npm install
node site.test.mjs         # parcours complet : visiteur, connexion, Administration, téléphone
node robustesse.test.mjs   # cas difficiles : serveur en panne, vieux navigateurs, liens cassés…
node captures.mjs captures # captures d'écran du site rempli d'exemples (pour vérifier le design)
```

Chromium est cherché dans `/opt/pw-browsers/chromium` ; sinon, indique son chemin avec la variable `CHROMIUM`.
