// Construit site-worker.js : tout le site (pages, style, scripts, image) dans un seul
// fichier JavaScript à coller dans l'éditeur de code d'un Worker Cloudflare.
// Utilisation : node outils/site-en-worker.mjs  (depuis la racine du dépôt)
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const fichiers = execSync("git ls-files '*.html' 'assets/*'", { encoding: 'utf8' }).trim().split('\n');
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', jpg: 'image/jpeg', png: 'image/png', svg: 'image/svg+xml' };
const texte = (f) => /\.(html|css|js|svg)$/.test(f);

const entrees = fichiers.map((f) => {
  const ext = f.split('.').pop();
  const contenu = texte(f) ? readFileSync(f, 'utf8') : readFileSync(f).toString('base64');
  return `  ${JSON.stringify('/' + f)}: { type: ${JSON.stringify(TYPES[ext] || 'application/octet-stream')}, base64: ${!texte(f)}, contenu: ${JSON.stringify(contenu)} },`;
});

const code = `// Site de Julvig, en un seul fichier pour un Worker Cloudflare.
// Fichier généré automatiquement par outils/site-en-worker.mjs : ne pas le modifier à la main.
// Généré le ${new Date().toISOString().slice(0, 10)}.

const FICHIERS = {
${entrees.join('\n')}
};

function decoder(base64) {
  const binaire = atob(base64);
  const octets = new Uint8Array(binaire.length);
  for (let i = 0; i < binaire.length; i++) octets[i] = binaire.charCodeAt(i);
  return octets;
}

export default {
  async fetch(requete) {
    const url = new URL(requete.url);
    if (requete.method !== 'GET' && requete.method !== 'HEAD') return new Response('Méthode non autorisée', { status: 405 });
    let chemin = decodeURIComponent(url.pathname);
    if (chemin === '/' || chemin === '') chemin = '/index.html';
    // Les adresses sans .html marchent aussi : /admin -> /admin.html
    if (!FICHIERS[chemin] && FICHIERS[chemin + '.html']) chemin += '.html';
    const f = FICHIERS[chemin];
    if (!f) return new Response('Page introuvable', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    const corps = f.base64 ? decoder(f.contenu) : f.contenu;
    return new Response(requete.method === 'HEAD' ? null : corps, {
      headers: {
        'Content-Type': f.type,
        // Les pages sont toujours relues ; les styles et scripts portent un numéro de version (?v=...)
        'Cache-Control': chemin.endsWith('.html') ? 'no-cache' : 'public, max-age=3600',
      },
    });
  },
};
`;
writeFileSync('site-worker.js', code);
console.log(`site-worker.js : ${fichiers.length} fichiers, ${(code.length / 1024).toFixed(0)} Ko`);
