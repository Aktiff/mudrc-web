"use client";

import { usePathname } from "next/navigation";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";

export default function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const hide =
    pathname.startsWith("/zasadacie") ||
    pathname.startsWith("/pay") ||
    pathname.startsWith("/tipy");
  return (
    <>
      {hide ? null : <Navbar />}
      <main className={hide ? "min-h-[100dvh]" : undefined}>{children}</main>
      {hide ? null : <Footer />}
    </>
  );
}
