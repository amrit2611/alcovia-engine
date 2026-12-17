import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Alcovia Engine",
  description: "Zero-touch student onboarding and engagement",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
