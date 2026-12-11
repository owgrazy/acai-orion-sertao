import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Açaí Órion Sertão",
  description: "Delivery online do Açaí Órion Sertão",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">
        {children}
      </body>
    </html>
  );
}
