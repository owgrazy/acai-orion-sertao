import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Açaí Órion — o açaí que te leva às estrelas",
  description: "Peça açaí, sorvetes e milkshakes pelo delivery Órion.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body className="antialiased">
        {children}
      </body>
    </html>
  );
}
