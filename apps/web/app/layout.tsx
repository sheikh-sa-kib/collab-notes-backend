import type { Metadata } from 'next';
import Link from 'next/link';
import { HeaderUser } from '@/components/HeaderUser';
import { karla, newsreader, plexMono } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: 'Marginalia — Collaborative Notes',
  description: 'A shared manuscript with a living margin, local-first sync, and CRDT conflict resolution.',
};

export default function RootLayout({
  children,
  modal,
}: {
  children: React.ReactNode;
  modal: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${newsreader.variable} ${karla.variable} ${plexMono.variable}`}>
      <body className="bg-[#FCFCFD] text-[#14161A] antialiased min-h-screen flex flex-col selection:bg-[rgba(44,75,216,0.14)]">
        <header className="h-12 border-b border-[#E3E5EA] px-6 flex items-center justify-between text-[0.9375rem] select-none sticky top-0 bg-[#FCFCFD]/90 backdrop-blur-xs z-30 transition-opacity duration-300">
          <div className="flex items-center gap-6">
            <Link
              href="/"
              className="font-bold text-[#14161A] tracking-tight hover:text-[#2C4BD8] transition-colors"
            >
              Marginalia
            </Link>
            <nav className="flex items-center gap-4 text-[#4A4F58]">
              <Link href="/" className="hover:text-[#14161A] transition-colors">
                Your notes
              </Link>
              <Link href="/search" className="hover:text-[#14161A] transition-colors">
                Search
              </Link>
              <Link
                href="/lab"
                className="hover:text-[#14161A] transition-colors font-mono text-[0.8125rem] bg-[#F4F5F7] px-2 py-0.5 rounded-[4px]"
              >
                /lab
              </Link>
            </nav>
          </div>
          <div id="header-user-slot" className="flex items-center gap-3">
            <HeaderUser />
          </div>
        </header>

        <main className="flex-1 flex flex-col relative">{children}</main>

        {modal}
      </body>
    </html>
  );
}
