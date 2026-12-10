import { notFound } from '@tanstack/react-router';
import { SiteFooter } from '~/components/site/SiteFooter';
import { config, isToolEnabled, type ToolId } from '~/foliokit.config';
import { site, siteUrl } from '~/lib/site';
import { seo } from '~/utils/seo';
import { ToolWorkspace, type ToolHook } from '~/workspace/ToolWorkspace';
import { catalog } from './catalog';

/**
 * Route options shared by every tool page: 404 when the tool is hidden in the
 * config, plus its head tags. Each route file adds its own `component`, so
 * every tool's code loads only on its own page.
 */
export function toolRoute(id: ToolId) {
  const tool = catalog[id];
  return {
    beforeLoad: () => {
      if (!isToolEnabled(id)) throw notFound();
    },
    head: () =>
      seo({
        title: tool.seoTitle,
        description: tool.seoDescription,
        path: tool.path,
        image: `/og/${id}.png`,
        imageAlt: `${tool.heading} — ${config.name}`,
        jsonLd: [
          {
            '@context': 'https://schema.org',
            '@type': 'SoftwareApplication',
            name: `${tool.name} — ${site.name}`,
            url: siteUrl(tool.path),
            description: tool.seoDescription,
            applicationCategory: 'UtilitiesApplication',
            operatingSystem: 'Any modern web browser',
            isAccessibleForFree: true,
            offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
            image: siteUrl(`/og/${id}.png`)
          },
          {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: tool.faqs.map((f) => ({
              '@type': 'Question',
              name: f.q,
              acceptedAnswer: { '@type': 'Answer', text: f.a }
            }))
          }
        ]
      })
  };
}

export function ToolPage({ id, useTool }: { id: ToolId; useTool: ToolHook }) {
  const tool = catalog[id];
  return (
    <>
      <ToolWorkspace key={id} tool={tool} useTool={useTool} />
      <section id='about' aria-label={`About ${tool.name}`} className='border-t border-line bg-canvas'>
        <div className='mx-auto grid max-w-[1180px] gap-12 px-5 py-14 sm:px-8 lg:grid-cols-[1fr_1.4fr] lg:gap-20 lg:py-20'>
          <section aria-labelledby='how-heading'>
            <h2 id='how-heading' className='text-[22px] leading-tight tracking-[-0.02em]'>
              How to use {tool.name}
            </h2>
            <ol className='mt-6 space-y-5'>
              {tool.howTo.map((step, i) => (
                <li key={i} className='grid grid-cols-[2rem_1fr] gap-2'>
                  <span className='num pt-px text-[13px] text-ink-soft'>{String(i + 1).padStart(2, '0')}</span>
                  <p className='text-[15px] leading-6'>{step}</p>
                </li>
              ))}
            </ol>
          </section>
          <section aria-labelledby='faq-heading'>
            <h2 id='faq-heading' className='text-[22px] leading-tight tracking-[-0.02em]'>
              Questions
            </h2>
            <dl className='mt-6 divide-y divide-line border-y border-line'>
              {tool.faqs.map((f) => (
                <div key={f.q} className='py-5'>
                  <dt className='text-[15px] font-medium'>{f.q}</dt>
                  <dd className='mt-2 max-w-[62ch] text-[14px] leading-6 text-ink-soft'>{f.a}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </section>
      <SiteFooter />
    </>
  );
}
