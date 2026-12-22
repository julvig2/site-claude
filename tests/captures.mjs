// Captures d'écran du site rempli d'exemples (pour vérifier le design). Ne teste rien.
// Lancer : cd tests && node captures.mjs <dossier de sortie>
import { mkdirSync } from 'node:fs';
import worker from '../worker/worker.js';
import { API, PNG, fauxKV, serveurSite, lancerNavigateur, brancherSurWorker } from './outils.mjs';

const sortie = process.argv[2] || 'captures';
mkdirSync(sortie, { recursive: true });
const { REDIFS } = fauxKV();
const env = { TWITCH_CLIENT_ID: 'cid123', ADMIN_LOGIN: 'julvig2', REDIFS };
const appel = (m, chemin, body) =>
  worker.fetch(new Request(API + chemin, { method: m, headers: { Authorization: 'Bearer jeton-admin' }, body: body && JSON.stringify(body) }), env);

// Contenu d'exemple
const exemples = [
  { titre: 'Soirée GTA RP : le casse de la banque', categorie: 'GTA V', duree: '4h12', date: '2026-12-14', chapitres: '0:00 Just Chatting\n25:00 Grand Theft Auto V\n3:40:00 Débrief' },
  { titre: 'On découvre Valorant avec la commu', categorie: 'Valorant', duree: '3h05', date: '2026-12-10' },
  { titre: 'Chill du dimanche', categorie: 'Just Chatting', duree: '2h20', date: '2026-12-07' },
  { titre: 'Speedrun Minecraft : record perso', categorie: 'Minecraft', duree: '1h48', date: '2026-12-03' },
  { titre: 'Horreur à minuit', categorie: 'Horreur', duree: '2h55', date: '2026-11-29' },
];
const ids = [];
for (const [i, e] of exemples.entries()) {
  const r = await (await appel('POST', '/redifs', { ...e, source: 'youtube', video: `abcdefghij${i}`, description: 'Une super soirée avec la commu, merci à tous !',
    imagesChapitres: e.chapitres ? { 'Just Chatting': 'https://static-cdn.jtvnw.net/ttv-boxart/509658-285x380.jpg', 'Grand Theft Auto V': 'https://static-cdn.jtvnw.net/ttv-boxart/32982-285x380.jpg' } : {} })).json();
  ids.push(r.id);
}
await worker.fetch(new Request(`${API}/likes/${ids[0]}`, { method: 'POST', headers: { Authorization: 'Bearer jeton-viewer' } }), env);
await worker.fetch(new Request(`${API}/commentaires/${ids[0]}`, { method: 'POST', headers: { Authorization: 'Bearer jeton-viewer' }, body: JSON.stringify({ texte: 'Le casse était incroyable 😂' }) }), env);

const site = await serveurSite();
const b = await lancerNavigateur();
const prendre = async (nom, largeur, chemin, jeton, enLive = false) => {
  const ctx = await b.newContext({ viewport: { width: largeur, height: largeur < 600 ? 860 : 900 }, deviceScaleFactor: 1 });
  // Miniatures et jaquettes remplacées par des images colorées (le réseau est coupé ici)
  await ctx.route(/i\.ytimg\.com/, (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: miniatureSvg(r.request().url()) }));
  await ctx.route(/static-cdn\.jtvnw\.net/, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await ctx.route(/decapi|youtube|ko-fi|player\.|kick\.com/, (r) => r.abort());
  // (la dernière règle ajoutée passe en premier)
  if (enLive) await ctx.route(/decapi/, (r) => r.fulfill({ status: 200, contentType: 'text/plain', body: '1 hour, 12 minutes' }));
  await brancherSurWorker(ctx, worker, env);
  const pg = await ctx.newPage();
  if (jeton) { await pg.goto(site.url + '/index.html'); await pg.evaluate((j) => localStorage.setItem('julvig_jeton_twitch', j), jeton); }
  await pg.goto(site.url + '/' + chemin.replace('{id}', ids[0]));
  await pg.waitForTimeout(1200);
  await pg.screenshot({ path: `${sortie}/${nom}.png`, fullPage: true });
  await ctx.close();
};
function miniatureSvg(url) {
  const n = Number(url.match(/abcdefghij(\d)/)?.[1] || 0);
  const couleurs = [['#7c3aed', '#db2777'], ['#0ea5e9', '#6366f1'], ['#f59e0b', '#ef4444'], ['#10b981', '#0ea5e9'], ['#111827', '#7c3aed']][n];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${couleurs[0]}"/><stop offset="1" stop-color="${couleurs[1]}"/></linearGradient></defs><rect width="480" height="360" fill="url(#g)"/><circle cx="360" cy="90" r="70" fill="#fff" opacity=".12"/></svg>`;
}

await prendre('accueil', 1280, 'index.html');
await prendre('accueil-mobile', 390, 'index.html');
await prendre('accueil-live', 1280, 'index.html', null, true);
await prendre('redifs', 1280, 'redifs.html');
await prendre('video', 1280, 'video.html?id={id}', 'jeton-viewer');
await prendre('info', 1280, 'autres.html');
await prendre('apropos', 1280, 'a-propos.html');
await prendre('soutenir', 1280, 'soutenir.html');
await prendre('admin', 1280, 'admin.html', 'jeton-admin');
await prendre('admin-rediffs', 1280, 'admin.html#rediffs', 'jeton-admin');
await b.close();
site.fermer();
console.log('captures dans', sortie);
