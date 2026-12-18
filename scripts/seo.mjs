// Post-build: writes dist/robots.txt and dist/sitemap.xml.
// Set SITE_URL (e.g. SITE_URL=https://crm.example.com npm run build) or VITE_SITE_URL in .env.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';

let site = process.env.SITE_URL || process.env.VITE_SITE_URL || '';
if (!site && existsSync('.env')) {
  const m = readFileSync('.env', 'utf8').match(/^\s*(?:VITE_)?SITE_URL\s*=\s*(\S+)/m);
  if (m) site = m[1].replace(/^["']|["']$/g, '');
}
site = site.replace(/\/+$/, '');
if (!existsSync('dist')) mkdirSync('dist');

const priv = ['/dashboard', '/finder', '/leads', '/whatsapp-web', '/inbox', '/chat', '/social', '/meetings', '/proposals', '/followups', '/reports', '/console/', '/p/', '/room/', '/api/'];
let robots = `User-agent: *\nAllow: /login\nAllow: /$\n${priv.map((p) => `Disallow: ${p}`).join('\n')}\n`;

if (site) {
  const today = new Date().toISOString().slice(0, 10);
  writeFileSync(
    'dist/sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${site}/login</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>1.0</priority></url>\n</urlset>\n`
  );
  robots += `\nSitemap: ${site}/sitemap.xml\n`;
  console.log(`SEO: sitemap.xml + robots.txt written for ${site}`);
} else {
  console.log('SEO: SITE_URL not set -> robots.txt written without a sitemap (set SITE_URL to also get sitemap.xml)');
}
writeFileSync('dist/robots.txt', robots);
