import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Poker Odds Calculator - Texas Hold'em Equity",
  description: "Calculate your Texas Hold'em poker odds with Monte Carlo simulation. Fast, visual card selection for equity calculation.",
  keywords: ["poker", "odds", "calculator", "texas hold'em", "equity", "monte carlo"],
  icons: {
    icon: "https://z-cdn.chatglm.cn/z-ai/static/logo.svg",
  },
  openGraph: {
    title: "Poker Odds Calculator",
    description: "Texas Hold'em equity calculator with Monte Carlo simulation",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Poker Odds Calculator",
    description: "Texas Hold'em equity calculator with Monte Carlo simulation",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        {children}
        <Toaster />
      </body>
    </html>
  );
}
