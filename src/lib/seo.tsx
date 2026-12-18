import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * SEO for a login-protected CRM:
 *  - only the public entry (login) may be indexed
 *  - every private page, proposal link (/p/..) and meeting room (/room/..) is noindex
 *  - per-route <title>, canonical and Open Graph tags are kept in sync on navigation
 */

const DEFAULT_TITLE = 'Global Lead CRM | Lead Finder, Outreach & Meetings';
const DEFAULT_DESC =
  'Global Lead CRM: find local business leads, reach them on WhatsApp and email, run video meetings and track your pipeline in one workspace.';

const TITLES: Record<string, string> = {
  '/login': 'Sign in | Global Lead CRM',
  '/dashboard': 'Dashboard | Global Lead CRM',
  '/finder': 'Lead Finder | Global Lead CRM',
  '/leads': 'All Leads | Global Lead CRM',
  '/whatsapp-web': 'WhatsApp | Global Lead CRM',
  '/inbox': 'Unified Inbox | Global Lead CRM',
  '/chat': 'Team Chat | Global Lead CRM',
  '/social': 'Social Leads | Global Lead CRM',
  '/meetings': 'Meetings & Calls | Global Lead CRM',
  '/proposals': 'Proposals & Deals | Global Lead CRM',
  '/followups': 'Follow-ups | Global Lead CRM',
  '/reports': 'Analytics & Reports | Global Lead CRM',
};

const isIndexable = (path: string) => path === '/' || path === '/login';

function setMeta(selector: string, create: () => HTMLElement, attr: string, value: string) {
  let el = document.head.querySelector<HTMLElement>(selector);
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
}

const meta = (key: 'name' | 'property', name: string, content: string) =>
  setMeta(
    `meta[${key}="${name}"]`,
    () => {
      const m = document.createElement('meta');
      m.setAttribute(key, name);
      return m;
    },
    'content',
    content
  );

export const SeoManager: React.FC = () => {
  const { pathname } = useLocation();

  useEffect(() => {
    const path = pathname.replace(/\/+$/, '') || '/';
    const indexable = isIndexable(path);
    const title =
      TITLES[path] ||
      (path.startsWith('/leads/') ? 'Lead | Global Lead CRM' : path.startsWith('/console') ? 'Admin Console | Global Lead CRM' : null) ||
      (path.startsWith('/room/') ? 'Video Meeting | Global Lead CRM' : path.startsWith('/p/') ? 'Proposal | Global Lead CRM' : DEFAULT_TITLE);

    document.title = title;
    meta('name', 'robots', indexable ? 'index, follow' : 'noindex, nofollow, noarchive');
    meta('name', 'description', indexable ? DEFAULT_DESC : 'Private workspace');
    meta('property', 'og:title', title);
    meta('property', 'og:description', DEFAULT_DESC);
    meta('property', 'og:type', 'website');
    meta('name', 'twitter:card', 'summary');

    // canonical only for the public page(s); private pages have none
    const existing = document.head.querySelector('link[rel="canonical"]');
    if (indexable) {
      const href = `${window.location.origin}${path === '/' ? '/login' : path}`;
      if (existing) existing.setAttribute('href', href);
      else {
        const l = document.createElement('link');
        l.rel = 'canonical';
        l.href = href;
        document.head.appendChild(l);
      }
      meta('property', 'og:url', href);
    } else if (existing) {
      existing.remove();
    }
  }, [pathname]);

  return null;
};
