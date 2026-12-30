import type { ReactNode } from 'react';

interface MessageProps {
  readonly title: string;
  readonly text: string;
  readonly children: ReactNode;
}

/** Full-page notice with a single way out. */
export function Message({ title, text, children }: MessageProps) {
  return (
    <main className="flex min-h-[70vh] flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="font-headline text-xl font-bold tracking-tight">{title}</h1>
      <p className="max-w-md text-sm text-ink-secondary">{text}</p>
      {children}
    </main>
  );
}
