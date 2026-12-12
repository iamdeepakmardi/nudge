import type { Metadata } from "next";
import { DM_Sans, JetBrains_Mono } from "next/font/google";
import { QueryProvider } from "@/components/query-provider";
import "./globals.css";

const dmSans = DM_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Motivecho — Meeting Intelligence",
  description: "Real-time AI transcription, summaries, and action items.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${dmSans.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans bg-white text-stone-900 selection:bg-orange-100 selection:text-orange-900">
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
