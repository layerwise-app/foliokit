import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { Button } from './kit/button';

export function DefaultCatchBoundary({ error }: ErrorComponentProps) {
  const router = useRouter();
  console.error(error);
  return (
    <main className='mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-6'>
      <p className='num text-[13px] text-ink-soft'>Something went wrong</p>
      <h1 className='mt-2 text-3xl tracking-[-0.03em]'>This page hit an error.</h1>
      <p className='mt-3 text-[15px] leading-6 text-ink-soft'>
        Your files never left this device, so nothing was lost elsewhere. Reload the page to start again.
      </p>
      <div className='mt-6 flex gap-2'>
        <Button variant='ink' onClick={() => router.invalidate()}>
          Try again
        </Button>
        <Button variant='outline' onClick={() => router.navigate({ to: '/' })}>
          All tools
        </Button>
      </div>
    </main>
  );
}
