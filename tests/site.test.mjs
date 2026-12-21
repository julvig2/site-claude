// Parcours complet du site, comme un visiteur puis comme le propriétaire, avec un Worker simulé.
// Lancer : cd tests && npm install && node site.test.mjs
import { readFileSync } from 'node:fs';
import worker from '../worker/worker.js';
import { API, PNG, fauxKV, serveurSite, verificateur, lancerNavigateur, brancherSurWorker, reseauSimule } from './outils.mjs';

const ok = verificateur();
const { kv, REDIFS } = fauxKV();
const env = { TWITCH_CLIENT_ID: 'cid123', ADMIN_LOGIN: 'julvig2', BOT_SECRET: 'secret-du-bot-de-test', REDIFS };
const appel = (m, chemin, jeton, body, brut) =>
  worker.fetch(new Request(API + chemin, { method: m, headers: jeton ? { Authorization: 'Bearer ' + jeton } : {}, body: brut ?? (body && JSON.stringify(body)) }), env);
const site = await serveurSite();

// =================== Serveur (Worker) ===================
console.log('— Serveur —');
const moi = await (await appel('GET', '/moi', 'jeton-admin')).json();
ok(moi.version === 10 && moi.proprietaire && moi.admin, '/moi : propriétaire, serveur version 10');
ok((await appel('GET', '/moi', 'jeton-autre-appli')).status === 401, "jeton d'une autre appli Twitch refusé");
ok((await appel('POST', '/redifs', 'jeton-viewer', { titre: 'x', source: 'youtube', video: 'abcdefghijk' })).status === 403, 'un viewer ne peut pas publier');
ok((await appel('POST', '/redifs', 'jeton-admin', { titre: 'x', source: 'youtube', video: '"><script>' })).status === 400, 'identifiant vidéo piégé refusé');
ok((await appel('PUT', '/infos', 'jeton-admin', [{ titre: 'x', lien: 'javascript:alert(1)' }])).status === 400, 'lien javascript: refusé dans les cartes Info');
ok((await appel('PUT', '/infos', 'jeton-admin', [{ titre: 'x', lien: 'https://x.com/"onmouseover="alert(1)' }])).status === 400, 'lien avec guillemets refusé dans les cartes Info (bug n°1)');
ok((await appel('PUT', '/parametres', 'jeton-admin', { don: 'javascript:alert(1)' })).status === 400, 'lien piégé refusé dans les réglages');
ok((await appel('GET', '/admin/stats', 'jeton-viewer')).status === 403, "un viewer n'a pas accès à l'administration");
ok((await appel('POST', '/redifs', 'jeton-admin', null, '{pas du json')).status === 400, 'données illisibles : erreur 400 claire au lieu de 500 (bug n°3)');
ok((await appel('PUT', '/infos', 'jeton-admin', null, 'pas du json')).status === 400, 'cartes Info illisibles : erreur 400 (bug n°3)');
ok((await worker.fetch(new Request(API + '/redifs/%E0%A4%A'), env)).status === 400, 'adresse mal formée : erreur 400 au lieu de planter (bug n°3)');
reseauSimule.twitchEnPanne = true;
const panne = await appel('GET', '/moi', 'jeton-admin');
ok(panne.status === 503 && (await panne.json()).erreur.includes('Twitch'), 'Twitch en panne : erreur 503, PAS « non connecté » (bug n°2)');
reseauSimule.twitchEnPanne = false;
ok((await appel('GET', '/live?kick=julvig')).status === 200, 'route /live?kick= (live Kick)');
ok((await worker.fetch(new Request(API + '/bot/sync', { headers: { Authorization: 'Bot mauvais' } }), env)).status === 401, 'routes du bot protégées par le secret');

// =================== Navigateur ===================
const b = await lancerNavigateur();
const ctx = await b.newContext({ viewport: { width: 1100, height: 1000 }, acceptDownloads: true });
const errs = [];
let twitchLive = false;
await ctx.route(/i\.ytimg\.com|youtube|ko-fi|player\.twitch|player\.kick|discordapp/, (r) => r.abort());
await ctx.route('https://decapi.me/**', (r) => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: twitchLive ? '1 hour, 2 minutes' : 'julvig2 is offline' }));
await ctx.route('https://static-cdn.jtvnw.net/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
await ctx.route('https://api.twitch.tv/helix/search/categories**', (r) => {
  const q = new URL(r.request().url()).searchParams.get('query').toLowerCase();
  const cats = { 'just chatting': 509658, 'grand theft auto v': 32982, valorant: 516575 };
  const data = Object.entries(cats).filter(([n]) => n.includes(q)).map(([n, id]) => ({ id: String(id), name: n.replace(/\b\w/g, (c) => c.toUpperCase()), box_art_url: `https://static-cdn.jtvnw.net/ttv-boxart/${id}-52x72.jpg` }));
  r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ data }) });
});
await brancherSurWorker(ctx, worker, env);
// Faux écran de connexion Twitch : renvoie vers le site avec le jeton choisi (ou un refus)
let jetonConnexion = 'jeton-admin';
await ctx.route('https://id.twitch.tv/oauth2/authorize**', (r) => {
  const u = new URL(r.request().url());
  const fin = jetonConnexion === 'annule'
    ? `?error=access_denied&error_description=The+user+denied+you+access&state=${u.searchParams.get('state')}`
    : `#access_token=${jetonConnexion}&scope=&state=${u.searchParams.get('state')}&token_type=bearer`;
  r.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_uri')}${fin}` } });
});
// Tests seulement : l'en-tête fixe peut recouvrir le bouton à cliquer
await ctx.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
  const st = document.createElement('style'); st.textContent = '#entete{position:static!important}'; document.head.append(st);
}));
const pg = await ctx.newPage();
pg.on('pageerror', (e) => errs.push(e.message));
let PROMPT = '';
pg.on('dialog', (d) => d.accept(PROMPT));
const texte = async (sel) => (await pg.textContent(sel)).replace(/\s+/g, ' ');
const aller = async (chemin, attendre) => { await pg.goto('about:blank'); await pg.goto(site.url + '/' + chemin); if (attendre) await pg.waitForSelector(attendre); };
const seConnecterComme = (jeton) => pg.evaluate((j) => { localStorage.clear(); if (j) localStorage.setItem('julvig_jeton_twitch', j); }, jeton);

// ---------- Visiteur ----------
console.log('— Visiteur —');
await aller('index.html', '#hero-titre');
ok((await texte('#hero-titre')) === 'Julvig', 'accueil : titre');
ok(!!(await pg.$('.btn-connexion')) && !(await pg.$('.lien-administration')), "accueil : bouton Connexion, pas d'onglet Administration");
ok((await texte('#derniere')).includes('Aucune rediff'), 'accueil vide : « Aucune rediff pour l’instant »');
await pg.waitForFunction(() => document.querySelector('.btn-direct')?.textContent.includes('Live OFF'));
ok(true, 'bouton Live OFF quand personne ne streame');
for (const [page, sel] of [['redifs.html', '#grille'], ['autres.html', '#liste-autres'], ['a-propos.html', '#texte-a-propos'], ['soutenir.html', '#panneau-don']]) await aller(page, sel);
ok((await pg.getAttribute('#kofiframe', 'src')).startsWith('https://ko-fi.com/julvig/'), 'page Soutenir : panneau Ko-fi intégré');

// Connexion annulée sur Twitch depuis « À propos » (bug n°4)
jetonConnexion = 'annule';
await aller('a-propos.html', '.btn-connexion');
await pg.click('.btn-connexion');
await pg.waitForURL(/\/a-propos(\.html)?$/); await pg.waitForSelector('.bandeau-erreur');
ok((await texte('.bandeau-erreur')).includes('Connexion annulée'), 'connexion annulée sur Twitch : le message s’affiche sur la page de départ (bug n°4)');

// ---------- Connexion admin ----------
console.log('— Administration —');
jetonConnexion = 'jeton-admin';
await aller('admin.html', '#connexion');
await pg.click('#connexion');
await pg.waitForSelector('.onglets');
ok(!pg.url().includes('access_token'), 'connexion Twitch : jeton retiré de la barre d’adresse');
const onglets = await pg.$$eval('[data-onglet]', (l) => l.map((x) => x.textContent));
ok(onglets.join('|') === '📊 Tableau de bord|🎬 Rediffs|ℹ️ Info|💬 Commentaires|⚙ Réglages du site|🖼 Images|👥 Équipe|💾 Sauvegarde', 'les 8 onglets de l’Administration');
ok(!(await texte('#admin')).includes("n'est pas à jour"), "pas d'alerte « serveur pas à jour » (version 10 = attendue)");
await pg.waitForSelector('.tuile');
ok((await texte('.lien-administration')).includes('Administration') && (await texte('.compte-nom')) === 'julvig2', 'menu : onglet Administration + pseudo');

// Rediffs
await pg.click('[data-onglet=rediffs]'); await pg.waitForSelector('#formulaire');
const d = new Date(); const aujourdhui = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
ok((await pg.inputValue('[name=date]')) === aujourdhui, `date par défaut = aujourd'hui en heure locale (${aujourdhui}) (bug n°7)`);
await pg.fill('[name=lien]', 'https://youtu.be/abcdefghijk?si=xyz');
await pg.waitForFunction(() => document.querySelector('[name=titre]').value !== '');
ok((await pg.inputValue('[name=titre]')) === 'Mon super stream Minecraft', 'rediff : titre rempli depuis YouTube');
await pg.fill('[name=titre]', 'Le "gros" stream du soir'); await pg.fill('[name=duree]', '8:41:59');
await pg.fill('[name=categorie]', 'Variété "spéciale"');
await pg.fill('[name=chapitres]', '0:00 Just Chatting\n47:00 Grand Theft Auto V\n5:34:00 VALORANT\n8:00:00 Le "débrief"');
ok((await texte('#nb-chapitres')).includes('4 chapitres reconnus'), 'chapitres : « 4 chapitres reconnus »');
await pg.waitForFunction(() => document.querySelectorAll('.ligne-image img').length === 3, null, { timeout: 5000 });
ok(true, 'chapitres : jaquettes Twitch trouvées automatiquement (3 jeux)');
ok((await pg.getAttribute('.ligne-image:nth-of-type(4)', 'data-titre')) === 'Le "débrief"', 'chapitre avec guillemets : son nom reste entier (bug n°1)');
const [chooser] = await Promise.all([pg.waitForEvent('filechooser'), pg.click('.ligne-image:nth-of-type(4) [data-image=fichier]')]);
await chooser.setFiles({ name: 'debrief.png', mimeType: 'image/png', buffer: PNG });
await pg.waitForSelector('.ligne-image:nth-of-type(4) img');
ok(true, 'chapitre avec guillemets : envoi de ma propre image (bug n°1)');
await pg.click('#envoyer'); await pg.waitForSelector('#retour-formulaire .message-ok');
const r1 = JSON.parse(kv.get('redifs'))[0];
ok(r1.titre === 'Le "gros" stream du soir' && Object.keys(r1.imagesChapitres).length === 4 && r1.imagesChapitres['Le "débrief"'], 'rediff publiée avec ses 4 images (titre et chapitre avec guillemets)');
ok(r1.date === aujourdhui, 'rediff publiée avec la date du jour');
await pg.click(`[data-modifier="${r1.id}"]`);
ok((await pg.inputValue('[name=titre]')) === 'Le "gros" stream du soir', 'Modifier : titre avec guillemets intact dans le formulaire (bug n°1)');
await pg.click('#envoyer'); await pg.waitForSelector('text=Rediff modifiée');
ok(JSON.parse(kv.get('redifs'))[0].titre === 'Le "gros" stream du soir', 'réenregistrer ne coupe plus le titre (bug n°1)');

// Info
await pg.click('[data-onglet=info]'); await pg.waitForSelector('#liste-infos .ligne-admin');
await pg.fill('#formulaire-info [name=titre]', 'Planning'); await pg.fill('#formulaire-info [name=description]', 'Mardi et jeudi 21h');
await pg.fill('#formulaire-info [name=lien]', 'https://www.twitch.tv/julvig2/schedule');
await pg.click('#envoyer-info'); await pg.waitForSelector('text=Carte ajoutée');
ok(JSON.parse(kv.get('infos')).length === 4, 'Info : ajouter une carte');

// Réglages : slogan avec guillemets
await pg.click('[data-onglet=reglages]'); await pg.waitForSelector('#form-reglages');
await pg.fill('#form-reglages [name=slogan]', 'Le "QG" des rediffs de Julvig');
await pg.click('#form-reglages button[type=submit]'); await pg.waitForSelector('#form-reglages .message-ok');
ok((await pg.inputValue('#form-reglages [name=slogan]')) === 'Le "QG" des rediffs de Julvig', 'Réglages : slogan avec guillemets intact après enregistrement (bug n°1)');
await pg.click('#form-reglages button[type=submit]'); await pg.waitForSelector('#form-reglages .message-ok');
ok(JSON.parse(kv.get('parametres')).slogan === 'Le "QG" des rediffs de Julvig', 'Réglages : réenregistrer ne coupe plus le slogan (bug n°1)');

// Équipe
await pg.click('[data-onglet=equipe]'); await pg.waitForSelector('#form-modo');
await pg.fill('#form-modo [name=login]', 'UnModo'); await pg.click('#form-modo button');
await pg.waitForSelector('[data-retirer-modo="unmodo"]');
ok(JSON.parse(kv.get('moderateurs')).includes('unmodo'), 'Équipe : ajouter un modérateur');

// Twitch en panne : on reste connecté (bug n°2)
reseauSimule.twitchEnPanne = true;
await pg.evaluate(() => localStorage.removeItem('julvig_moi'));
await aller('index.html', '#hero-titre'); await pg.waitForSelector('.bandeau-erreur');
ok((await pg.evaluate(() => localStorage.getItem('julvig_jeton_twitch'))) === 'jeton-admin' && (await texte('.bandeau-erreur')).includes('erreur 503'), 'Twitch en panne : message clair et connexion GARDÉE (bug n°2)');
reseauSimule.twitchEnPanne = false;

// ---------- Visiteur : affichage des contenus avec guillemets ----------
console.log('— Site public —');
await seConnecterComme(null);
await aller('index.html', '#derniere h2');
ok((await texte('#hero-slogan')) === 'Le "QG" des rediffs de Julvig', 'accueil : slogan avec guillemets');
ok((await texte('#derniere h2')).includes('Le "gros" stream du soir'), 'accueil : dernière rediff');
await aller('redifs.html', '.carte');
await pg.click('.puce[data-cat]:not([data-cat=""])');
ok((await pg.$$('#grille .carte')).length === 1, 'page Rediffs : filtre sur une catégorie avec guillemets (bug n°1)');
await aller(`video.html?id=${r1.id}`, '.frise');
ok((await pg.isHidden('#section-suggestions')), '« À voir aussi » caché quand il n’y a rien à suggérer (bug n°6)');
ok((await pg.getAttribute('.frise .segment >> nth=3', 'title')).includes('Le "débrief"'), 'frise : bulle du chapitre avec guillemets intacte (bug n°1)');
await pg.waitForFunction(() => [...document.querySelectorAll('.cartes-chapitres img')].filter((i) => i.naturalWidth).length === 4);
ok(true, 'vidéo : les 4 images de chapitres se chargent');
await pg.click('.frise .segment >> nth=2');
ok((await pg.getAttribute('#video iframe', 'src')).includes('start=20040'), 'vidéo : clic sur un chapitre → bon moment');
jetonConnexion = 'jeton-viewer';
await pg.click('#connexion-com');
await pg.waitForURL((u) => /\/video(\.html)?$/.test(u.pathname) && u.searchParams.get('id') === r1.id); await pg.waitForSelector('#form-com');
ok((await texte('.compte-nom')) === 'unviewer' && !(await pg.$('.lien-administration')), 'viewer connecté depuis la rediff : revient dessus, pas d’onglet Administration');
await pg.click('#like'); await pg.waitForFunction(() => document.querySelector('#nb-likes').textContent === '1');
ok(true, 'viewer : like');
await pg.fill('#form-com textarea', 'Le boss <script>alert(1)</script> était "fou"');
await pg.click('#form-com button[type=submit]'); await pg.waitForSelector('.commentaire');
ok((await texte('.commentaire p')).includes('<script>alert(1)</script> était "fou"'), 'viewer : commentaire (code affiché comme du texte)');
await pg.fill('#form-com textarea', 'encore'); await pg.click('#form-com button[type=submit]'); await pg.waitForSelector('#retour-com .message-erreur');
ok((await texte('#retour-com')).includes('Doucement'), 'viewer : anti-spam');

// Live
twitchLive = true;
await aller('index.html', '#bandeau-live iframe');
ok((await texte('.btn-direct')).includes('EN LIVE') && (await pg.getAttribute('#bandeau-live iframe', 'src')).includes('player.twitch.tv'), 'live Twitch : bouton EN LIVE + lecteur');
twitchLive = false; reseauSimule.kickLive = true;
await aller('index.html', '#bandeau-live iframe');
ok((await pg.getAttribute('#bandeau-live iframe', 'src')).startsWith('https://player.kick.com/julvig'), 'live Kick : lecteur Kick');
reseauSimule.kickLive = false;

// Dons désactivés (bug n°8)
await appel('PUT', '/parametres', 'jeton-admin', { ...JSON.parse(kv.get('parametres')), don: '' });
await pg.evaluate(() => localStorage.removeItem('julvig_parametres'));
await aller('soutenir.html', '#panneau-don .vide');
ok((await texte('#panneau-don')).includes('pas ouverts') && !(await texte('#panneau-don')).includes('contenu.js') && !(await pg.$('.btn-don')), 'dons désactivés : message clair, bouton Soutenir caché (bug n°8)');

// ---------- Admin : tableau, commentaires, images, sauvegarde ----------
console.log('— Administration (suite) —');
await seConnecterComme('jeton-admin');
await aller('admin.html', '.tuile');
const tuiles = await pg.$$eval('.tuile', (l) => l.map((t) => t.textContent.replace(/\s+/g, ' ').trim()));
ok(tuiles.join('|') === 'Rediffs 1|Likes 1|Commentaires 1|Viewers actifs 1|Images envoyées 1|Comptes bannis 0', 'tableau de bord : ' + tuiles.join(' | '));
await pg.click('[data-onglet=commentaires]'); await pg.waitForSelector('[data-bannir]');
await pg.click('[data-bannir="unviewer"]'); await pg.waitForSelector('#panneau-commentaires .message-ok');
ok(JSON.parse(kv.get('bannis'))[0].login === 'unviewer', 'Commentaires : bannir');
await pg.click('[data-debannir="unviewer"]'); await pg.waitForSelector("text=Personne n'est banni");
ok(JSON.parse(kv.get('bannis')).length === 0, 'Commentaires : débannir');
await pg.click('[data-onglet=images]'); await pg.waitForSelector('.carte-image');
ok((await texte('.carte-image')).includes('Le "débrief"'), 'Images : image listée avec son utilisation');
await pg.click('[data-onglet=sauvegarde]'); await pg.waitForSelector('#exporter');
const [telechargement] = await Promise.all([pg.waitForEvent('download'), pg.click('#exporter')]);
const sauvegarde = JSON.parse(readFileSync(await telechargement.path(), 'utf8'));
ok(sauvegarde.redifs.length === 1, 'Sauvegarde : téléchargement');
await appel('DELETE', '/redifs/' + r1.id, 'jeton-admin');
const [chooser2] = await Promise.all([pg.waitForEvent('filechooser'), pg.click('#importer')]);
await chooser2.setFiles({ name: 'sauvegarde.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(sauvegarde)) });
await pg.waitForSelector('.onglets'); await pg.waitForTimeout(500);
ok(JSON.parse(kv.get('redifs'))[0]?.titre === 'Le "gros" stream du soir' && JSON.parse(kv.get('likes:' + r1.id)).length === 1, 'Sauvegarde : restauration');

// Modérateur
await seConnecterComme('jeton-modo');
await aller('admin.html#equipe', '#panneau-equipe .badge-role');
ok((await texte('.badge-role')) === 'Modérateur' && !(await pg.$('#form-modo')), 'modérateur : pas de gestion de l’équipe');

// Téléphone
await pg.setViewportSize({ width: 390, height: 860 });
for (const page of ['index.html', 'redifs.html', `video.html?id=${r1.id}`, 'autres.html', 'a-propos.html', 'soutenir.html', 'admin.html']) {
  await aller(page, '#pied p'); await pg.waitForTimeout(300);
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= 390), `téléphone : ${page.split('?')[0]} sans défilement horizontal`);
}
await pg.click('.burger');
ok(await pg.isVisible('.nav .lien-administration'), 'téléphone : menu ☰ avec l’onglet Administration');

ok(errs.length === 0, 'aucune erreur JavaScript sur tout le parcours ' + (errs.length ? JSON.stringify(errs) : ''));
ok.bilan();
await b.close();
site.fermer();
