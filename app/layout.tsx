import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import { CryptoPolyfill } from '@/components/crypto-polyfill'
import { ErrorBoundary } from '@/components/error-boundary'
import { Toaster } from '@/components/ui/sonner'
import { DeepLinkRegistrar } from '@/components/messenger/deep-link-registrar'
import './globals.css'

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0a0a0a' },
  ],
};

export const metadata: Metadata = {
  title: 'Jimmix — Encrypted Messenger',
  description: 'Secure, encrypted peer-to-peer messaging with end-to-end encryption via WebRTC.',
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/icon-light-32x32.png', media: '(prefers-color-scheme: light)' },
      { url: '/icon-dark-32x32.png', media: '(prefers-color-scheme: dark)' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-icon.png',
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en">
      <body className={`${inter.variable} font-sans antialiased`}>
        <ErrorBoundary>
          <CryptoPolyfill>
            <DeepLinkRegistrar />
            {children}
          </CryptoPolyfill>
          <Toaster />
        </ErrorBoundary>
      </body>
    </html>
  )
}
