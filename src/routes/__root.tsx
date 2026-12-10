/// <reference types="vite/client" />
import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router';
import { useEffect, type ReactNode } from 'react';
import { DefaultCatchBoundary } from '~/components/DefaultCatchBoundary';
import { NotFound } from '~/components/NotFound';
import { config } from '~/foliokit.config';
import { startNetworkMonitor } from '~/engine/network';
import { site } from '~/lib/site';
import { seo } from '~/utils/seo';
import '~/styles/app.css';

/** Brand colors and fonts from the config, as CSS variables. */
const brandCss = `:root{--fk-canvas:${config.colors.canvas};--fk-paper:${config.colors.paper};--fk-ink:${config.colors.ink};--fk-ink-soft:${config.colors.inkSoft};--fk-line:${config.colors.line};--fk-signal:${config.colors.signal};--fk-font:${config.fonts.interface};--fk-mono:${config.fonts.mono};}`;

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'theme-color', content: config.colors.canvas },
      ...(site.googleSiteVerification ? [{ name: 'google-site-verification', content: site.googleSiteVerification }] : []),
      ...seo({ title: `${config.name} — ${config.tagline}`, description: site.description }).meta
    ],
    links: [
      { rel: 'icon', href: '/favicon.ico', sizes: '48x48' },
      { rel: 'icon', href: '/logo.svg', type: 'image/svg+xml' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      { rel: 'manifest', href: '/site.webmanifest' },
      // Loaded with the page, so the footer badge never fetches after a
      // file is opened (the privacy strip counts every request).
      { rel: 'preload', as: 'image', href: 'https://layerwise.app/powered-by.png' }
    ],
    styles: [{ children: brandCss }]
  }),
  errorComponent: (props) => (
    <RootDocument>
      <DefaultCatchBoundary {...props} />
    </RootDocument>
  ),
  notFoundComponent: () => <NotFound />,
  component: RootComponent
});

function RootComponent() {
  return (
    <RootDocument>
      <Outlet />
    </RootDocument>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  useEffect(() => {
    startNetworkMonitor();
  }, []);
  return (
    <html lang='en'>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
