import { DocLink, LegalPage, type Section } from "./LegalPage";

const sections = (contactEmail: string): Section[] => [
  {
    title: "Parties and acceptance",
    clauses: [
      <>
        Lejar is a digital service book for cars and motorbikes, made available through this website (the “
        <strong>Service</strong>”). The Service is operated by Luqman Haqeem, an individual (the “
        <strong>Operator</strong>”), who may be contacted at <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
      </>,
      <>
        In these Terms of Use (the “<strong>Terms</strong>”), “<strong>you</strong>” or the “<strong>User</strong>”
        means any person who signs in to or uses the Service; “<strong>User Data</strong>” means all information and
        photographs that a User enters in or uploads to the Service; and “<strong>Privacy Notice</strong>” means the{" "}
        <DocLink doc="privacy" lang="en" /> of the Service.
      </>,
      <>
        By signing in to the Service, or by continuing to use it after these Terms take effect, you agree to be bound by
        these Terms. If you do not agree to these Terms, you must not use the Service.
      </>,
    ],
  },
  {
    title: "Free service",
    clauses: [
      <>The Service is provided to you free of charge.</>,
      <>
        The Operator shall give Users notice before introducing any charge for the Service. No charge shall be payable for
        any use of the Service made before such notice is given.
      </>,
    ],
  },
  {
    title: "User Data",
    clauses: [
      <>All rights in your User Data remain yours. Nothing in these Terms transfers ownership of User Data to the Operator.</>,
      <>
        You authorise the Operator to store, process and transmit your User Data solely for the purpose of operating the
        Service, as set out in the Privacy Notice.
      </>,
      <>You are responsible for the accuracy of the User Data that you enter in or upload to the Service.</>,
    ],
  },
  {
    title: "Receipt scanning",
    clauses: [
      <>
        The receipt scanning function uses artificial intelligence to read photographs of receipts. It may misread, omit or
        misattribute any detail appearing on a receipt.
      </>,
      <>
        You shall check every detail produced by the receipt scanning function against the receipt, and correct it where
        necessary, before saving it.
      </>,
    ],
  },
  {
    title: "Due dates and service intervals",
    clauses: [
      <>
        All due dates, due distances and current odometer figures calculated by the Service are estimates derived from the
        User Data that you have entered.
      </>,
      <>
        The service intervals supplied with the Service are general figures and have not been determined for your particular
        vehicle.
      </>,
      <>
        The vehicle manufacturer's manual and the advice of your workshop shall take precedence over any due date, due
        distance or service interval shown by the Service.
      </>,
    ],
  },
  {
    title: "Reminders",
    clauses: [
      <>
        The Service may, at your election, send notifications of matters falling due to your device (“
        <strong>Reminders</strong>”). Reminders may be delayed or may fail to be delivered.
      </>,
      <>
        You remain solely responsible for renewing your road tax and insurance on time, and for maintaining your vehicle,
        whether or not any Reminder is sent or received.
      </>,
    ],
  },
  {
    title: "Service histories",
    clauses: [
      <>
        Every service history shown, printed or exported from the Service consists of records entered by a User. The
        Operator does not verify those records and gives no assurance as to their accuracy or completeness to any person,
        including a prospective buyer of a vehicle.
      </>,
      <>You shall not enter any false record in the Service for the purpose of misleading a buyer of a vehicle.</>,
    ],
  },
  {
    title: "Acceptable use",
    clauses: [
      <>
        You shall not:
        <ol>
          <li>attack, disrupt or gain unauthorised access to the Service, or attempt to do so;</li>
          <li>circumvent, or attempt to circumvent, any limit on the number of receipt scans; or</li>
          <li>upload to the Service any material that is unlawful.</li>
        </ol>
      </>,
      <>The Operator may block the account of any User who contravenes this section.</>,
    ],
  },
  {
    title: "Availability and liability",
    clauses: [
      <>
        The Service is provided on an “as is” and “as available” basis. The Operator does not undertake that the Service
        will be uninterrupted, error-free or available at any particular time.
      </>,
      <>
        To the extent permitted by the laws of Malaysia, and only to that extent, the Operator shall not be liable for any
        loss or damage arising from the use of, or the inability to use, the Service, including any loss or damage arising
        from a misread receipt, an inaccurate estimate, a delayed or undelivered Reminder, or an inaccurate service history.
      </>,
      <>
        Nothing in these Terms excludes, restricts or modifies any right or liability that cannot lawfully be excluded,
        restricted or modified.
      </>,
      <>
        If the Operator discontinues the Service, the Operator shall aim to give Users not less than thirty (30) days'
        notice, so that Users may download their User Data.
      </>,
    ],
  },
  {
    title: "Changes to these Terms",
    clauses: [
      <>
        The Operator may amend these Terms from time to time. The date of the latest amendment is stated at the beginning of
        these Terms.
      </>,
      <>
        The Operator shall inform Users of any material amendment by a notice displayed on the dashboard of the Service.
        Minor corrections of wording may be made without such notice.
      </>,
      <>
        By continuing to use the Service after an amendment takes effect, you agree to the amended Terms. If you do not
        agree to them, you must cease using the Service, and you may delete your account from your Profile.
      </>,
    ],
  },
  {
    title: "Language and governing law",
    clauses: [
      <>
        These Terms and the Privacy Notice are made in English and in Malay. If there is any inconsistency between the two
        versions, the English version shall prevail.
      </>,
      <>These Terms are governed by and shall be construed in accordance with the laws of Malaysia.</>,
    ],
  },
];

/** The Terms in English, the version that prevails. Change TermsMs.tsx with it. */
export function Terms({ contactEmail }: { contactEmail: string }) {
  return <LegalPage doc="terms" lang="en" sections={sections(contactEmail)} />;
}
