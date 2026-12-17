import type { Child } from "hono/jsx";
import { HomeIcon, ProfileIcon, ScanIcon } from "./icons";

/** The languages pages come in. */
export type Lang = "en" | "ms";

export type Tab = "home" | "scan" | "profile";

/**
 * Text size and theme are per-device choices (Profile → Appearance), kept in localStorage. Applied in
 * <head> before first paint so pages never flash the wrong theme or size.
 */
const PREFS_SCRIPT = `(function(){var d=document.documentElement;try{var t=localStorage.getItem("lejar-theme"),s=localStorage.getItem("lejar-text-size");if(t)d.dataset.theme=t;if(s)d.dataset.textSize=s}catch(e){}var m=window.matchMedia&&matchMedia("(prefers-color-scheme: dark)");function a(){var t=d.dataset.theme;d.dataset.scheme=t==="dark"||(t!=="light"&&m&&m.matches)?"dark":"light"}a();if(m&&m.addEventListener)m.addEventListener("change",a);window.lejarScheme=a})();`;

function TabBar({ tab }: { tab?: Tab }) {
  const current = (t: Tab) => (tab === t ? "page" : undefined);
  return (
    <nav class="tabbar" aria-label="Main">
      <a href="/" aria-current={current("home")}>
        <HomeIcon />
        <span>Home</span>
      </a>
      <a href="/scan" class="tab-scan" aria-current={current("scan")}>
        <span class="scan-disc">
          <ScanIcon />
        </span>
        <span>Scan receipt</span>
      </a>
      <a href="/profile" aria-current={current("profile")}>
        <ProfileIcon />
        <span>Profile</span>
      </a>
    </nav>
  );
}

export function Layout({
  title,
  lang = "en",
  signedIn = false,
  tab,
  stylesheet,
  description,
  bare = false,
  children,
}: {
  title: string;
  /** The language the page is written in: the app is in English, the legal pages in Malay too. */
  lang?: Lang;
  signedIn?: boolean;
  /** The tab this page is, if it is one; deeper pages leave it unset. */
  tab?: Tab;
  /** An extra stylesheet for this page, after app.css. */
  stylesheet?: string;
  /** For search results and link previews; public pages only. */
  description?: string;
  /** The page brings its own <main>, for one wider than the app's column. */
  bare?: boolean;
  children: Child;
}) {
  return (
    <html lang={lang}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <title>{title === "Lejar" ? title : `${title} · Lejar`}</title>
        {description && (
          <>
            <meta name="description" content={description} />
            <meta property="og:title" content={title} />
            <meta property="og:description" content={description} />
          </>
        )}
        <script dangerouslySetInnerHTML={{ __html: PREFS_SCRIPT }} />
        <meta name="theme-color" content="#24305e" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#1d2650" media="(prefers-color-scheme: dark)" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="icon" href="/favicon-32.png" type="image/png" media="(prefers-color-scheme: light)" />
        <link rel="icon" href="/favicon-32-dark.png" type="image/png" media="(prefers-color-scheme: dark)" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Lejar" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <link rel="preload" href="/fonts/barlow-600-latin.woff2" as="font" type="font/woff2" crossorigin="" />
        <link rel="stylesheet" href="/app.css" />
        {stylesheet && <link rel="stylesheet" href={stylesheet} />}
      </head>
      <body class={signedIn ? "app" : undefined}>
        {bare ? children : <main>{children}</main>}
        {signedIn && <TabBar tab={tab} />}
      </body>
    </html>
  );
}
