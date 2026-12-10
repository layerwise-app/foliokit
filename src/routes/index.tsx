import { createFileRoute, Link } from '@tanstack/react-router';
import { SiteFooter } from '~/components/site/SiteFooter';
import { SiteHeader } from '~/components/site/SiteHeader';
import { config, enabledTools } from '~/foliokit.config';
import { site, siteUrl } from '~/lib/site';
import { catalog } from '~/tools/catalog';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/')({
  head: () =>
    seo({
      title: `${config.name} — ${config.tagline}`,
      description: config.description,
      path: '/',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: site.name,
        url: siteUrl('/'),
        description: config.description
      }
    }),
  component: Home
});

function Home() {
  const tools = enabledTools();
  return (
    <div className='flex min-h-dvh flex-col'>
      <SiteHeader />
      <main className='mx-auto w-full max-w-[1180px] flex-1 px-5 sm:px-8'>
        <section className='pt-14 pb-12 sm:pt-24 sm:pb-16'>
          <p className='num text-[12px] text-ink-soft'>
            {tools.length} tools · runs in your browser · no upload · no account
          </p>
          <h1 className='mt-4 max-w-[15ch] text-[40px] leading-[1.02] tracking-[-0.04em] sm:text-[64px]'>
            {config.tagline}.
          </h1>
          <p className='mt-5 max-w-[56ch] text-[16px] leading-[1.6] text-ink-soft sm:text-[17px]'>
            Pick a tool, drop a file, and see every page. Make the change and download the result. Your PDF is read and written on this
            device, and nothing is sent anywhere.
          </p>
        </section>

        <section aria-labelledby='tools-heading' className='pb-20'>
          <h2 id='tools-heading' className='sr-only'>
            Tools
          </h2>
          <ol className='border-t border-ink'>
            {tools.map((id, i) => {
              const tool = catalog[id];
              return (
                <li key={id} className='border-b border-line'>
                  <Link
                    to={tool.path}
                    className='group grid grid-cols-[2rem_1fr_auto] items-baseline gap-x-3 px-1 py-4 outline-offset-[-2px] hover:bg-paper sm:grid-cols-[3rem_13rem_1fr_auto] sm:gap-x-4 sm:px-3 sm:py-[18px]'
                  >
                    <span className='num text-[12px] text-ink-soft'>{String(i + 1).padStart(2, '0')}</span>
                    <span className='text-[17px] font-semibold tracking-[-0.02em] sm:text-[18px]'>{tool.name}</span>
                    <span className='col-start-2 mt-1 text-[14px] leading-5 text-ink-soft sm:col-start-3 sm:mt-0 sm:text-[15px]'>
                      {tool.summary}
                    </span>
                    <span
                      aria-hidden
                      className='col-start-3 row-start-1 self-center text-ink-soft transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-ink sm:col-start-4'
                    >
                      →
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>

          <dl className='mt-14 grid gap-x-10 gap-y-6 text-[14px] leading-6 sm:grid-cols-3'>
            <div>
              <dt className='font-semibold'>Nothing is uploaded</dt>
              <dd className='mt-1 text-ink-soft'>
                pdf.js and pdf-lib run inside your browser. The strip under every workspace counts network requests since you opened a file.
              </dd>
            </div>
            <div>
              <dt className='font-semibold'>No account, ever</dt>
              <dd className='mt-1 text-ink-soft'>Open a tool and start. There is nothing to sign up for and nothing to log in to.</dd>
            </div>
            <div>
              <dt className='font-semibold'>Only settings are kept</dt>
              <dd className='mt-1 text-ink-soft'>
                Tool settings and your last few signatures stay in this browser until you clear them in Settings.
              </dd>
            </div>
          </dl>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
