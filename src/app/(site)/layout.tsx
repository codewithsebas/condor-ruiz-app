import { SiteFooter } from "@/components/site/footer";
import { SiteHeader } from "@/components/site/header";
import { SiteTheme, siteViewport } from "@/components/site/site-theme";

export function generateViewport() {
  return siteViewport();
}

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="site-page flex min-h-screen flex-col">
      <SiteTheme />
      <SiteHeader />
      <div className="site-light flex-1">{children}</div>
      {/* Con las mismas esquinas redondeadas que en la portada. */}
      <div className="mt-[clamp(32px,5vw,72px)] overflow-hidden rounded-t-lg text-on-dark">
        <SiteFooter />
      </div>
    </div>
  );
}
