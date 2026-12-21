// Cas difficiles : fichiers manquants, serveur en panne, vieux navigateurs, adresses invalides.
// Lancer : cd tests && npm install && node robustesse.test.mjs
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { RACINE, serveurSite, verificateur, lancerNavigateur } from './outils.mjs';

const ok = verificateur();
const site = await serveurSite();
const contenu = readFileSync(`${RACINE}/assets/js/contenu.js`, 'utf8');
const API_REELLE = contenu.match(/api: "([^"]+)"/)[1];

// 1. Fichiers référencés et liens internes
const pages = readdirSync(RACINE).filter((f) => f.endsWith('.html'));
const manquants = [];
for (const p of pages) {
  const html = readFileSync(`${RACINE}/${p}`, 'utf8');
  for (const [, ref] of html.matchAll(/(?:src|href)="([^"#?:]+)(?:[?#][^"]*)?"/g)) if (!existsSync(`${RACINE}/${ref}`)) manquants.push(`${p} → ${ref}`);
}
const js = ['main.js', 'admin.js', 'compte.js', 'contenu.js'].map((f) => readFileSync(`${RACINE}/assets/js/${f}`, 'utf8')).join('\n');
for (const [, ref] of js.matchAll(/href="([a-z-]+\.html)/g)) if (!existsSync(`${RACINE}/${ref}`)) manquants.push(`js → ${ref}`);
ok(manquants.length === 0, `${pages.length} pages : tous les fichiers et liens internes existent` + (manquants.length ? ' ' + manquants.join(', ') : ''));
ok(pages.every((p) => readFileSync(`${RACINE}/${p}`, 'utf8').includes('<meta name="viewport"')), 'toutes les pages sont prévues pour téléphone');
ok(!/BOT_SECRET\s*[:=]\s*["'][^"']/.test(js), 'aucun secret dans le code public du site');
ok(/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(API_REELLE), `adresse du serveur bien formée (${API_REELLE})`);

const b = await lancerNavigateur();
const bloquer = (ctx) => ctx.route(/decapi|ytimg|youtube|ko-fi|twitch\.tv|kick\.com|jtvnw/, (r) => r.abort());

// 2. Serveur Cloudflare en panne
for (const panne of ['erreur 500', 'injoignable']) {
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
  await bloquer(ctx);
  await ctx.route(API_REELLE + '/**', (r) => (panne === 'injoignable' ? r.abort() : r.fulfill({ status: 500, body: 'oups' })));
  const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  for (const p of ['index.html', 'redifs.html', 'autres.html', 'a-propos.html', 'soutenir.html']) {
    await pg.goto(`${site.url}/${p}`); await pg.waitForSelector('#pied p', { timeout: 8000 });
  }
  await pg.goto(`${site.url}/index.html`); await pg.waitForSelector('#hero-titre');
  ok((await pg.textContent('#hero-titre')) === 'Julvig' && (await pg.textContent('#apercu-autres')).length > 0, `serveur ${panne} : le site s'affiche quand même`);
  await pg.goto(`${site.url}/admin.html`); await pg.waitForSelector('#connexion');
  await pg.evaluate(() => localStorage.setItem('julvig_jeton_twitch', 'jeton-test')); await pg.reload();
  await pg.waitForSelector('#admin .message-erreur', { timeout: 8000 });
  ok((await pg.textContent('#admin')).includes('Impossible de joindre le serveur'), `serveur ${panne} : l'Administration l'explique`);
  ok((await pg.evaluate(() => localStorage.getItem('julvig_jeton_twitch'))) === 'jeton-test', `serveur ${panne} : la connexion est gardée`);
  ok(errs.length === 0, `serveur ${panne} : aucune erreur JavaScript ${errs.length ? JSON.stringify(errs) : ''}`);
  await ctx.close();
}

// 3. Vieux Safari (sans AbortSignal.timeout) : les réglages se chargent quand même (bug n°5)
{
  const ctx = await b.newContext();
  await bloquer(ctx);
  await ctx.addInitScript(() => { delete AbortSignal.timeout; });
  await ctx.route(API_REELLE + '/**', (r) => {
    const u = r.request().url();
    const corps = u.endsWith('/parametres') ? JSON.stringify({ slogan: 'Slogan depuis le serveur' }) : u.includes('/redifs') ? '[]' : 'null';
    r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: corps });
  });
  const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto(`${site.url}/index.html`); await pg.waitForSelector('#hero-slogan');
  ok((await pg.textContent('#hero-slogan')) === 'Slogan depuis le serveur' && errs.length === 0, 'navigateur sans AbortSignal.timeout : réglages chargés (bug n°5)');
  // 4. Rediff inexistante / sans identifiant
  await pg.goto(`${site.url}/video.html?id=nexiste-pas`); await pg.waitForSelector('#video .vide');
  ok((await pg.textContent('#video')).includes("n'existe pas") && (await pg.isHidden('#section-suggestions')), 'rediff inexistante : message clair, pas de « À voir aussi » vide');
  await pg.goto(`${site.url}/video.html`); await pg.waitForSelector('#video .vide');
  ok(errs.length === 0, 'page vidéo sans identifiant : pas de plantage');
  await ctx.close();
}

// 5. Connexion Twitch qui échoue (ce qu'on voyait dans la vidéo)
for (const [cas, reponseMoi, attendu] of [
  ['serveur en panne (500)', { status: 500, body: '{"erreur":"Erreur du serveur"}' }, 'ne répond pas (erreur 500)'],
  ['jeton refusé (401)', { status: 401, body: '{"erreur":"Non connecté."}' }, "n'a pas été acceptée"],
  ['serveur injoignable', null, 'ne répond pas'],
  ['tout va bien', { status: 200, body: '{"login":"julvig2","admin":true,"proprietaire":true,"version":10}' }, null],
]) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.route(/decapi|ko-fi|ytimg/, (r) => r.abort());
  await ctx.route(API_REELLE + '/**', (r) => {
    const u = r.request().url();
    if (u.endsWith('/moi')) return reponseMoi ? r.fulfill({ ...reponseMoi, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' } }) : r.abort();
    return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: u.includes('/redifs') ? '[]' : 'null' });
  });
  await ctx.route('https://id.twitch.tv/oauth2/authorize**', (r) => {
    const u = new URL(r.request().url());
    r.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_uri')}#access_token=jeton&scope=&state=${u.searchParams.get('state')}&token_type=bearer` } });
  });
  const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto(`${site.url}/a-propos.html`); await pg.waitForSelector('.btn-connexion');
  await pg.click('.btn-connexion');
  await pg.waitForURL(/\/a-propos(\.html)?$/); await pg.waitForTimeout(1500);
  if (attendu) ok(!!(await pg.$('.btn-connexion')) && (await pg.textContent('.bandeau-erreur')).includes(attendu), `connexion, ${cas} : message « …${attendu}… »`);
  else ok(!(await pg.$('.bandeau-erreur')) && (await pg.textContent('.compte-nom')) === 'julvig2' && !!(await pg.$('.lien-administration')), `connexion, ${cas} : connecté, onglet Administration`);
  ok(errs.length === 0, `connexion, ${cas} : aucune erreur JavaScript`);
  await ctx.close();
}

ok.bilan();
await b.close();
site.fermer();
