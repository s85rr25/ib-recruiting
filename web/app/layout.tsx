import type { ReactNode } from "react";

export const metadata = { title: "Coffee Chat Sourcer" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: 32, lineHeight: 1.5 }}>{children}</body>
    </html>
  );
}
