import type { Child } from "hono/jsx";
import { type Lang, Layout } from "../Layout";

type Doc = "terms" | "privacy";

/**
 * The day each document last changed, in either language. A big change to the Terms also needs a notice on
 * the dashboard (Terms 10.2; the one for their launch is in PR #60); a small wording fix only needs this.
 */
const LAST_UPDATED: Record<Doc, Date> = {
  terms: new Date("2026-12-18T00:00:00Z"),
  privacy: new Date("2026-12-25T00:00:00Z"),
};

/** One numbered part of the document: clause 2 of section 3 is numbered 3.2. */
export type Section = { title: string; clauses: Child[] };

const PATHS: Record<Doc, Record<Lang, string>> = {
  terms: { en: "/terms", ms: "/ms/terms" },
  privacy: { en: "/privacy", ms: "/ms/privacy" },
};

const WORDS = {
  en: { locale: "en-GB", updated: "Last updated", titles: { terms: "Terms of Use", privacy: "Privacy Notice" } },
  ms: { locale: "ms-MY", updated: "Kemas kini terakhir", titles: { terms: "Terma Penggunaan", privacy: "Notis Privasi" } },
} as const;

/** The other language's own name for itself, as the switch shows it. */
const SWITCH_TO = { en: { lang: "ms", name: "Bahasa Melayu" }, ms: { lang: "en", name: "English" } } as const;

/** "18 December 2026" or "18 Disember 2026" */
const longDate = (date: Date, lang: Lang) =>
  date.toLocaleDateString(WORDS[lang].locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** A link from one legal document to another, in the same language. */
export function DocLink({ doc, lang }: { doc: Doc; lang: Lang }) {
  return <a href={PATHS[doc][lang]}>{WORDS[lang].titles[doc]}</a>;
}

/**
 * A public legal page: Terms or Privacy, in English or Malay. Formal numbered clauses, the one exception to the app's
 * plain voice (PRODUCT.md). The two languages must keep the same clauses under the same numbers.
 */
export function LegalPage({ doc, lang, sections }: { doc: Doc; lang: Lang; sections: Section[] }) {
  const words = WORDS[lang];
  const other = SWITCH_TO[lang];
  return (
    <Layout title={words.titles[doc]} lang={lang}>
      <article class="prose legal">
        <p class="crumb legal-top">
          <a href="/">← Lejar</a>
          <a href={PATHS[doc][other.lang]} lang={other.lang} hreflang={other.lang}>
            {other.name}
          </a>
        </p>
        <h1>{words.titles[doc]}</h1>
        <p class="muted">
          {words.updated}: {longDate(LAST_UPDATED[doc], lang)}
        </p>
        {sections.map((section, s) => (
          <section>
            <h2>
              {s + 1}. {section.title}
            </h2>
            {section.clauses.map((clause, c) => (
              <div class="clause">
                <span class="clause-no">{`${s + 1}.${c + 1}`}</span>
                <div>{clause}</div>
              </div>
            ))}
          </section>
        ))}
        <p class="footer-links">
          <DocLink doc={doc === "terms" ? "privacy" : "terms"} lang={lang} />
        </p>
      </article>
    </Layout>
  );
}
