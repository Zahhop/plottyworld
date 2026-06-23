import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PlottyWorld | Claim Your Place on Earth",
  description:
    "Purchase and customize sections of a rotating 3D Earth in PlottyWorld.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
