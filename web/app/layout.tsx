import "./globals.css";
import type { ReactNode } from "react";
import { Shell } from "@/components/Shell";

export const metadata = { title: "V-Pie", description: "Agent squads that build together" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head>
    {/* The desktop app draws its own light title bar: mark the page before first paint so the top bar can make room for the window buttons. */}
    <script dangerouslySetInnerHTML={{ __html: `if(/VPieDesktop/.test(navigator.userAgent))document.documentElement.classList.add("desktop")` }} />
  </head><body><Shell>{children}</Shell></body></html>;
}
