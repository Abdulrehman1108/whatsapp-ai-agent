import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "QuickShip Dashboard — WhatsApp AI Agent",
  description: "Business dashboard for monitoring QuickShip AI customer support conversations on WhatsApp.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
