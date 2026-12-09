import type { FormErrors } from "../form";
import { ErrorSummary, Field } from "./fields";
import { Layout } from "./Layout";

/** What the Owner types to confirm Account deletion; matched trimmed and ignoring case. */
export const CONFIRM_WORD = "delete";

/**
 * The confirm page for Account deletion: what goes, the download first, and a box to type the confirm word
 * into. `wrongWord` marks the box; `failed` says the deletion itself failed and nothing was deleted.
 * `analytics` lists the PostHog usage data among what goes, when any was sent.
 */
export function DeleteAccount({
  analytics,
  typed = "",
  wrongWord = false,
  failed = false,
}: {
  analytics: boolean;
  typed?: string;
  wrongWord?: boolean;
  failed?: boolean;
}) {
  const errors: FormErrors = wrongWord ? { confirm: CONFIRM_WORD_WRONG } : {};
  return (
    <Layout title="Delete my account" signedIn tab="profile">
      <h1>Delete my account</h1>
      <ErrorSummary errors={errors} />
      {failed && (
        <p class="error" role="alert">
          {DELETE_FAILED}
        </p>
      )}
      <section class="sheet">
        <p>This deletes, at once and for good:</p>
        <ul>
          <li>every vehicle, archived ones too, with its services, service lines, odometer readings, schedule and renewals</li>
          <li>every receipt photo and vehicle photo</li>
          <li>your own categories and your reminder settings, so this phone and your others get no more reminders</li>
          <li>your email and Google sign-in{analytics && ", and the usage data Lejar sent to PostHog"}</li>
        </ul>
        <p>It can't be undone. Signing in again with the same Google account starts a new, empty account.</p>
        <div class="sheet-actions">
          <a class="secondary" href="/data-export" download>
            Download my data first
          </a>
        </div>
      </section>
      <form method="post" action="/account/delete" class="sheet">
        <Field label={`Type ${CONFIRM_WORD} to confirm`} name="confirm" value={typed} errors={errors} autocomplete="off" />
        <div class="sheet-actions">
          <a href="/profile">Cancel</a>
          <button type="submit" class="secondary danger">
            Delete my account
          </button>
        </div>
      </form>
    </Layout>
  );
}

/** Shown once the account is gone. The analytics loader resets the browser's PostHog id on this page. */
export function Goodbye() {
  return (
    <Layout title="Account deleted">
      <section class="login">
        <h1>Account deleted</h1>
        <p>Your account and everything in it are gone. Thanks for using Lejar.</p>
        <a class="button" href="/login">
          Sign in again
        </a>
      </section>
    </Layout>
  );
}

/** Shown when the confirmation box doesn't hold the confirm word. */
const CONFIRM_WORD_WRONG = `Type ${CONFIRM_WORD} to confirm, or cancel.`;

/** Shown when the deletion failed and nothing was deleted. */
const DELETE_FAILED = "Something went wrong and nothing was deleted. Please try again.";
