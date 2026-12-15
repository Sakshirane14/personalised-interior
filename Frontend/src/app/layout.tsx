import type { Metadata } from 'next'
import { Inter, Playfair_Display } from 'next/font/google'
import Providers from './providers'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const playfair = Playfair_Display({ subsets: ['latin'], variable: '--font-playfair' })

export const metadata: Metadata = {
  title: 'AntarAalay.ai | AI Interior Design & Vastu',
  description: 'Thoughtful interior design inspired by your space and guided by Vastu principles.',
  keywords: ['Vastu', 'AI Interior Design', 'Room Design', 'Architecture', 'Harmony'],
  authors: [{ name: 'AntarAalay.ai' }],
  openGraph: {
    title: 'AntarAalay.ai | AI Interior Design & Vastu',
    description: 'Thoughtful interior design inspired by your space and guided by Vastu principles.',
    type: 'website',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${playfair.variable} font-sans antialiased`}>
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  )
}
