import { Link } from '@tanstack/react-router';
import { enabledTools } from '~/foliokit.config';
import { catalog } from '~/tools/catalog';
import { SiteFooter } from './site/SiteFooter';
import { SiteHeader } from './site/SiteHeader';

export function NotFound() {
  return (
    <div className='flex min-h-dvh flex-col'>
      <SiteHeader />
      <main className='mx-auto w-full max-w-[1180px] flex-1 px-5 py-16 sm:px-8 sm:py-24'>
        <p className='num text-[13px] text-ink-soft'>404</p>
        <h1 className='mt-2 text-3xl tracking-[-0.03em] sm:text-4xl'>This page doesn’t exist.</h1>
        <p className='mt-3 max-w-md text-[15px] leading-6 text-ink-soft'>Pick a tool instead. Every one runs in your browser, with no upload.</p>
        <ul className='mt-8 grid max-w-xl gap-x-8 gap-y-2 text-[15px] sm:grid-cols-2'>
          {enabledTools().map((id) => (
            <li key={id}>
              <Link to={catalog[id].path} className='underline-offset-3 hover:underline'>
                {catalog[id].name}
              </Link>
            </li>
          ))}
        </ul>
      </main>
      <SiteFooter />
    </div>
  );
}
