import type { Metadata } from 'next';
import { Geist, Inter, JetBrains_Mono } from 'next/font/google';
import React from 'react';
import { TreetokensStoreProvider } from '@/lib/store';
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
  title: 'Treetokens — Consola Operativa | Saving The Amazon',
  description:
    'Plataforma B2B de compensación de huella de carbono en bonos verificados para comercios aliados de Saving The Amazon y ClimateTrade.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      className={`${geist.variable} ${inter.variable} ${jetbrainsMono.variable}`}
      lang="es"
    >
      <body className="font-sans bg-[#F5F5F7] text-[#111315] antialiased">
        <TreetokensStoreProvider>{children}</TreetokensStoreProvider>
      </body>
    </html>
  );
}
