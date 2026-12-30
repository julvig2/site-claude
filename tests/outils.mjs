// Outils communs aux tests : serveur local du site, faux Cloudflare KV, faux Twitch, navigateur.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export const RACINE = fileURLToPath(new URL('..', import.meta.url));
export const API = 'https://api.test';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };

// Sert les fichiers du site sur http://localhost:<port>
export async function serveurSite() {
  const serveur = createServer(async (req, res) => {
    const adresse = new URL(req.url, 'http://x');
    let chemin = normalize(decodeURIComponent(adresse.pathname)).replace(/^(\.\.[/\\])+/, '');
    // PAGES=1 : imite Cloudflare Pages (/page.html -> 308 /page, et /page sert page.html)
    if (process.env.PAGES === '1' && chemin.endsWith('.html')) {
      const propre = chemin === '/index.html' ? '/' : chemin.slice(0, -5);
      res.writeHead(308, { Location: propre + adresse.search }); res.end(); return;
    }
    if (chemin === '/') chemin = '/index.html';
    else if (process.env.PAGES === '1' && !extname(chemin)) chemin += '.html';
    try {
      const contenu = await readFile(join(RACINE, chemin));
      res.writeHead(200, { 'Content-Type': TYPES[extname(chemin)] || 'application/octet-stream' });
      res.end(contenu);
    } catch {
      res.writeHead(404); res.end('introuvable');
    }
  });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${serveur.address().port}`, fermer: () => serveur.close() };
}

// Faux stockage Cloudflare KV en mémoire
export function fauxKV() {
  const kv = new Map();
  const meta = new Map();
  return {
    kv,
    REDIFS: {
      get: async (k, t) => (!kv.has(k) ? null : t === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)),
      put: async (k, v, o) => { kv.set(k, v); if (o?.metadata) meta.set(k, o.metadata); },
      delete: async (k) => kv.delete(k),
      getWithMetadata: async (k) => ({ value: kv.get(k) ?? null, metadata: meta.get(k) ?? null }),
      list: async ({ prefix }) => ({ keys: [...kv.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
    },
  };
}

// Comptes Twitch simulés (jeton -> compte)
export const JETONS = {
  'jeton-admin': { client_id: 'cid123', login: 'julvig2' },
  'jeton-modo': { client_id: 'cid123', login: 'unmodo' },
  'jeton-viewer': { client_id: 'cid123', login: 'unviewer' },
  'jeton-autre-appli': { client_id: 'AUTRE', login: 'julvig2' },
};

// Remplace fetch() pour le Worker : faux Twitch, YouTube et Kick
export const reseauSimule = { twitchEnPanne: false, kickLive: false };
const vraiFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  if (url.startsWith('https://id.twitch.tv/oauth2/validate')) {
    if (reseauSimule.twitchEnPanne) return new Response('panne', { status: 502 });
    const j = JETONS[(opts.headers?.Authorization || '').replace('OAuth ', '')];
    return new Response(JSON.stringify(j || { status: 401 }), { status: j ? 200 : 401 });
  }
  if (url.startsWith('https://www.youtube.com/oembed')) return new Response(JSON.stringify({ title: 'Mon super stream Minecraft' }));
  if (url.startsWith('https://kick.com/api/v2/channels/')) return new Response(JSON.stringify({ livestream: reseauSimule.kickLive ? { is_live: true } : null }));
  return vraiFetch(url, opts);
};

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

// Compteur de vérifications
export function verificateur() {
  let nbOk = 0, nbKo = 0;
  const ok = (cond, msg) => { console.log((cond ? '✔ ' : '✘ ') + msg); cond ? nbOk++ : nbKo++; if (!cond) process.exitCode = 1; };
  ok.bilan = () => console.log(`\n${nbOk} vérification(s) réussie(s), ${nbKo} échec(s)`);
  return ok;
}

export const lancerNavigateur = () => chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });

// Le site parle au Worker simulé au lieu du vrai serveur Cloudflare
export async function brancherSurWorker(ctx, worker, env) {
  await ctx.route((u) => u.pathname.endsWith('/assets/js/contenu.js'), async (r) => {
    const rep = await r.fetch(); let body = await rep.text();
    body = body.replace(/api: "[^"]*"/, `api: "${API}"`).replace(/twitchClientId: "[^"]*"/, 'twitchClientId: "cid123"');
    r.fulfill({ response: rep, body });
  });
  await ctx.route(API + '/**', async (r) => {
    const req = r.request();
    const estJson = (req.headers()['content-type'] || '').includes('json');
    const body = estJson ? req.postData() : (req.postDataBuffer() || undefined);
    const rep = await worker.fetch(new Request(req.url(), { method: req.method(), headers: req.headers(), body }), env);
    r.fulfill({ status: rep.status, headers: Object.fromEntries(rep.headers), body: Buffer.from(await rep.arrayBuffer()) });
  });
}
