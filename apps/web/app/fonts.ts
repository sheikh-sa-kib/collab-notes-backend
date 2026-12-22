import { IBM_Plex_Mono, Karla, Newsreader } from 'next/font/google';

// Design §4: a manuscript serif for the writing, a quiet sans for the interface, mono for machine text
export const newsreader = Newsreader({ subsets: ['latin'], axes: ['opsz'], style: ['normal', 'italic'], variable: '--font-newsreader', display: 'swap' });
export const karla = Karla({ subsets: ['latin'], variable: '--font-karla', display: 'swap' });
export const plexMono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400'], variable: '--font-plex-mono', display: 'swap' });
