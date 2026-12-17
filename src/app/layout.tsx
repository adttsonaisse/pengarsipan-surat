import type { Metadata } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'e-Arsip — Pengarsipan Surat',
  description:
    'Sistem pengarsipan surat masuk, surat keluar, disposisi, dan dokumen kantor terintegrasi.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="id"
      className={`${plusJakartaSans.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#f8fafc] font-sans text-[#0f172a]">
        {children}
      </body>
    </html>
  );
}
