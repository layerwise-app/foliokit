import { createIsomorphicFn } from '@tanstack/react-start';
import { getRequestUrl } from '@tanstack/react-start/server';
import { config, enabledTools } from '~/foliokit.config';

type Site = {
  name: string;
  description: string;
  /**
   * The address search engines should index, like `https://foliokit.app`.
   * Empty uses the address each visitor opened. Set it when a custom domain is
   * connected, so the layerwise.site address isn't indexed as a copy.
   */
  url: string;
  /** Default 1200×630 share image in `public/`. Tool pages set their own. */
  image: string;
  imageAlt: string;
  /** The `content` of Google Search Console's HTML tag, if it's used. */
  googleSiteVerification: string;
};

/** What search engines and link previews read about this site. */
export const site: Site = {
  name: config.name,
  description: config.description,
  url: '',
  image: '/og/home.png',
  imageAlt: `${config.name}: ${config.tagline}`,
  googleSiteVerification: ''
};

/** Public pages in `/sitemap.xml`: the home page and every visible tool. */
export function sitemapPaths(): string[] {
  return ['/', ...enabledTools().map((id) => `/${id}`)];
}

const requestOrigin = createIsomorphicFn()
  .server(() => getRequestUrl().origin)
  .client(() => window.location.origin);

/** Absolute URL for a path or a `public/` file on this site. */
export function siteUrl(path = '/'): string {
  return new URL(path, site.url || requestOrigin()).toString();
}
