import { MAX_DEVICES } from "../../reminder-devices";
import { SESSION_DAYS } from "../../session";
import { DocLink, LegalPage, type Section } from "./LegalPage";

const sections = (contactEmail: string): Section[] => [
  {
    title: "Introduction",
    clauses: [
      <>
        “<strong>Lejar</strong>” is a personal vehicle service book operated by Luqman Haqeem, an individual
        (the “<strong>Operator</strong>”). This Privacy Notice states what Lejar stores about you and for what
        purpose. “<strong>You</strong>” or the “<strong>User</strong>” means any person who signs in to or uses Lejar.
        The use of Lejar is subject to the <DocLink doc="terms" lang="en" />.
      </>,
      <>
        Lejar is made available at lejar.simpanresit.com but is separate from Simpan Resit. It has its own sign-in,
        keeps its own data and has this Privacy Notice of its own. No data is shared between the two.
      </>,
    ],
  },
  {
    title: "Data stored",
    clauses: [
      <>
        Lejar stores the following data:
        <ol>
          <li>
            your <strong>Google email</strong> address and Google account identifier, obtained when you sign in. Lejar
            requests nothing else from Google, and in particular does not request your name, contacts or files;
          </li>
          <li>
            the <strong>vehicles</strong> that you add, namely the name, plate, make, model, year, road tax and insurance
            dates, insurer and service schedule of each;
          </li>
          <li>
            the <strong>services</strong> that you record, namely their dates, odometer readings, workshops, costs, line
            items and notes, and any other odometer readings that you add;
          </li>
          <li>
            the <strong>receipt photos</strong> that you attach or scan and, if you add one, a{" "}
            <strong>photo of each vehicle</strong>. These are stored privately and are visible only to you;
          </li>
          <li>a count of your receipt scans, and of the photos that you attach, for each day; and</li>
          <li>the data relating to Reminders described in section 4.</li>
        </ol>
      </>,
      <>
        Lejar places on your device a sign-in cookie, which keeps you signed in for {SESSION_DAYS} days, and a further
        short-lived cookie while you sign in with Google.
      </>,
    ],
  },
  {
    title: "Receipt scanning",
    clauses: [
      <>
        When you use the <strong>Scan receipt</strong> function, the photo is stored and is sent to{" "}
        <strong>OpenRouter</strong>, which passes it to an artificial intelligence model in order to read the date, odometer
        reading, workshop, amounts and part details.
      </>,
      <>
        You check those details before the service is saved. If you do not save the service, the photo is deleted within about
        a day.
      </>,
      <>Photos that you attach without scanning, and vehicle photos, are not sent elsewhere.</>,
    ],
  },
  {
    title: "Reminders",
    clauses: [
      <>
        If you turn on reminders of matters falling due (“<strong>Reminders</strong>”) on a device, Lejar stores the{" "}
        <strong>push address</strong> of that device, the <strong>encryption keys</strong> issued by its browser for that
        address, and the date on which Reminders were turned on.
      </>,
      <>
        Each Reminder is sent to your device through the <strong>push service</strong> operated by the maker of your browser,
        such as Apple or Google. The contents of the Reminder, which may name your vehicle and the matter falling due, are
        encrypted before they are sent and can be decrypted only by your device.
      </>,
      <>
        The push address and keys of a device are deleted when you turn off Reminders on that device, when you sign out on any
        device (signing out turns Reminders off on all your devices), when you turn Reminders on for more than{" "}
        {MAX_DEVICES} devices (the one added longest ago is removed), when the push service reports that
        the address is no longer valid or the address is not on a push service Lejar sends to, or when your account is deleted.
      </>,
      <>
        For each of your vehicles, Lejar also keeps a record of the due statuses already shown or sent to you, so that
        you are not reminded of the same matter twice.
      </>,
    ],
  },
  {
    title: "Disclosure of data",
    clauses: [
      <>
        Your data is visible only to you. It is <strong>never sold or shared</strong>, except that receipt photos which you
        choose to scan are sent to OpenRouter as described in section 3, Reminders which you turn on are sent through a push
        service as described in section 4, and usage counts are sent to PostHog as described in section 6.
      </>,
      <>Lejar carries no advertising.</>,
      <>Lejar is hosted on Cloudflare, where your vehicles, services and photos are stored.</>,
    ],
  },
  {
    title: "Usage counts",
    clauses: [
      <>
        In order to ascertain how Lejar is used and what should be improved, Lejar sends usage counts to{" "}
        <strong>PostHog</strong>, in the United States. PostHog receives:
        <ol>
          <li>
            an identifier generated for this purpose from your account, which is neither your email address nor your account
            number and cannot be converted back into either of them;
          </li>
          <li>the pages that you open;</li>
          <li>the places on the screen that you tap, with the text on the screen hidden;</li>
          <li>
            the fact that you have signed up, added a vehicle, saved a service (and whether it came from a scan and had an
            odometer reading), scanned a receipt (and whether it could be read), reached the daily scan limit or downloaded
            your data;
          </li>
          <li>
            the number of details that a scan filled in, and the number of them that you corrected, but not the details
            themselves;
          </li>
          <li>anything that you type into the “Report a problem / suggest something” form; and</li>
          <li>
            your approximate state, derived from your internet connection. The internet address itself is not retained.
          </li>
        </ol>
      </>,
      <>
        PostHog is never sent your email address, plates, workshops, amounts, notes or receipt photos.
      </>,
    ],
  },
  {
    title: "Deletion of data",
    clauses: [
      <>You may delete any service, receipt photo or vehicle photo yourself at any time.</>,
      <>
        You may delete your entire account, and everything in it, by using <strong>Delete my account</strong> on your
        Profile. Deletion cannot be undone. Before deleting your account, you may use <strong>Download my data</strong>, also
        on your Profile, to keep a copy of your vehicles, services and photos.
      </>,
      <>
        Upon deletion, your account is removed from Lejar immediately. Your usage counts held by{" "}
        <strong>PostHog</strong> are removed within a few days of deletion. A count of that day's receipt
        scans, which does not contain your name or email address, is kept until the next morning to enforce the daily limit.
      </>,
      <>
        If you are unable to sign in, you may send a request to{" "}
        <a href={`mailto:${contactEmail}?subject=Lejar%20account%20deletion`}>{contactEmail}</a> from the Google address with
        which you sign in, and your account will be deleted on your behalf.
      </>,
    ],
  },
  {
    title: "Contact",
    clauses: [
      <>
        Any question concerning this Privacy Notice may be sent to the Operator at{" "}
        <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
      </>,
    ],
  },
];

/**
 * The privacy policy in English, the version that prevails. Google's consent screen links to its URL, /privacy. Change
 * PrivacyMs.tsx with it.
 */
export function Privacy({ contactEmail }: { contactEmail: string }) {
  return <LegalPage doc="privacy" lang="en" sections={sections(contactEmail)} />;
}
