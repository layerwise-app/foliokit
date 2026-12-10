import { Link } from '@tanstack/react-router';
import { config, enabledTools } from '~/foliokit.config';
import { catalog } from '~/tools/catalog';
import { LogoMark } from './Logo';

export function SiteFooter() {
  return (
    <footer className='border-t border-line bg-canvas'>
      <div className='mx-auto grid max-w-[1180px] gap-8 px-5 py-10 sm:grid-cols-[1.2fr_2fr] sm:px-8'>
        <div>
          <div className='flex items-center gap-2'>
            <LogoMark className='size-5' />
            <span className='text-sm font-semibold tracking-[-0.02em]'>{config.name}</span>
          </div>
          <p className='mt-3 max-w-xs text-[13px] leading-5 text-ink-soft'>
            Every tool runs in your browser. Files are read, changed, and saved on this device and never uploaded. No account, ever.
          </p>
          <a href='https://layerwise.app' target='_blank' rel='noopener noreferrer' className='mt-5 inline-block rounded-[4px]'>
            <img src='https://layerwise.app/powered-by.png' alt='Powered by Layerwise' width={174} height={28} loading='lazy' className='h-7 w-[174px]' />
          </a>
        </div>
        <nav aria-label='All tools'>
          <h2 className='text-[11px] font-medium uppercase tracking-[0.08em] text-ink-soft'>Tools</h2>
          <ul className='mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-3'>
            {enabledTools().map((id) => (
              <li key={id}>
                <Link to={catalog[id].path} className='text-ink underline-offset-3 hover:underline'>
                  {catalog[id].name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
