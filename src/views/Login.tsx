import { Layout } from "./Layout";
import { SignInAgreement } from "./SignInAgreement";

export function Login({ error, devLogin = false }: { error?: string; /** Offer the local dev sign-in (localhost only). */ devLogin?: boolean }) {
  return (
    <Layout title="Lejar">
      <section class="login">
        <h1>Lejar</h1>
        <p>Your vehicle service book: every service, receipt and renewal in one place.</p>
        {error && <p class="error">{error}</p>}
        <a class="button" href="/auth/google">
          Sign in with Google
        </a>
        <p class="agreement">
          <SignInAgreement />
        </p>
        {devLogin && (
          <form method="post" action="/auth/dev" class="dev-login">
            <button type="submit" class="secondary">
              Sign in as local dev user
            </button>
            <p class="muted">Local development only. Not available on the live site.</p>
          </form>
        )}
      </section>
    </Layout>
  );
}
