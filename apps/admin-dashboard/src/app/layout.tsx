import type { Metadata } from 'next';
import { Geist, Inter, JetBrains_Mono } from 'next/font/google';
import type { ReactNode } from 'react';

import './globals.css';

const geist = Geist({
  subsets: ['latin'],
  variable: '--font-geist',
  weight: ['500', '600', '700'],
});

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  weight: ['400', '500', '600', '700'],
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  weight: ['400', '500', '600'],
});

export const metadata: Metadata = {
  title: { default: 'Panel de Treetokens', template: '%s · Treetokens' },
  description: 'Panel del equipo de Saving The Amazon para las compensaciones de carbono.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html className={`${geist.variable} ${inter.variable} ${jetbrainsMono.variable}`} lang="es">
      <body className="bg-canvas font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
