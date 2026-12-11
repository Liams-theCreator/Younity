import { Link, NavLink } from 'react-router'
import PortalFooter from '../components/PortalFooter'
import styles from './PublicInformationPage.module.css'

const pages = {
  terms: {
    title: 'Terms of Service',
    introduction: 'Guidelines for using Younity to discover, organize and attend campus events.',
    sections: [
      ['Your account', 'Provide accurate registration information, keep your sign-in details private and use your own account. Students complete verification and onboarding; organizers must receive approval before publishing events.'],
      ['Respectful use', 'Do not impersonate others, submit misleading information, upload material you are not entitled to share or attempt to access another person’s private information. Do not bypass booking limits, permissions or ticket checks.'],
      ['Events and reservations', 'Organizers are responsible for the event information and material they publish. Review the dates, location, registration method and availability before booking. Reservations through Younity are subject to eligibility, capacity and deadlines. External registration takes place on the linked service.'],
      ['Tickets and attendance', 'Use the ticket associated with your own confirmed booking. A reservation and an attendance check-in are different records. Organizers validate tickets at check-in; cancelled or otherwise ineligible tickets cannot be used.'],
      ['Review and moderation', 'Administrators review organizer applications and can request corrections, reject applications, remove events or manage account access. An organizer application does not itself authorize event publication. Check your application status and notifications for updates.'],
      ['Other services', 'Event registration and online meeting links may lead to services outside Younity. Review their terms before using them. Availability and event arrangements can change; check the current event details and booking status.'],
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    introduction: 'An overview of the information used by Younity’s current features.',
    sections: [
      ['Account and profile information', 'Younity stores account details such as your name, email address, role, verification state and a password hash. Student profiles can include university, academic details, interests, preferences and an avatar. Organizer applications include organization and representative details, a contact phone number and submitted proof.'],
      ['Activity and its purpose', 'Bookings, cancellations, ticket check-ins, friendships and notifications support the corresponding features. Event and booking activity also feeds the organizer dashboard. Application decisions and event moderation records support review and access control.'],
      ['Who can see information', 'Published event information is public. Student social features expose profile information and online presence to other students. Organizers can see guest details and attendance for their own events. Administrators can review applications and proof and use authorized account and event management features.'],
      ['Cookies and browser storage', 'A session cookie keeps you signed in. The browser also stores verification-flow context in session storage and notification-seen state in local storage. Signing out ends your authenticated session; clearing browser storage does not delete records held by the application.'],
      ['Email and external links', 'Verification and other enabled email notices are sent through the deployment’s configured email provider. Following an external registration or meeting link takes you to another service with its own data practices. Avoid including unnecessary personal information in event descriptions or uploaded documents.'],
      ['Managing your information', 'You can edit available profile fields and preferences, manage friendships and cancel eligible bookings using the application. These actions do not imply deletion of all account or historical records.'],
    ],
  },
  help: {
    title: 'Help Center',
    introduction: 'Quick guidance for accounts, campus events and tickets.',
    sections: [
      ['Discover events', 'Browse events without signing in. Use the available filters to narrow results, then open an event for its dates, location and registration details. If loading fails, use Retry. If no results appear, clear your filters.'],
      ['Verify your account', 'Enter the code sent to your registration email. Check your spam folder and confirm the email address is correct. If the code expires, use the resend action when its cooldown ends, then enter the newest code. Continue the onboarding step shown after verification.'],
      ['Manage your profile', 'Sign in and use the account menu to open your profile. Students can update their details and discovery preferences there without repeating registration. If your session expires, sign in again.'],
      ['Book an event or get a ticket', 'For eligible events using Younity registration, reserve from the event details page. Open My bookings to check your status, download an available ticket or cancel an eligible booking. For external registration, follow the event’s registration link. Online meeting access appears only when eligible.'],
      ['Organizer review and publishing', 'Submit your organization details and proof during registration. Follow your application status after email verification. If changes are requested, use the correction action and resubmit. Approved organizers can save drafts and publish once required event details are complete.'],
      ['Scan tickets', 'In My events, open Scan tickets for an eligible event and allow camera access. Use HTTPS and display the guest’s ticket QR clearly on another device or on paper. A successful scan confirms check-in; a repeat scan reports that the guest is already checked in. Refresh Bookings to see saved attendance.'],
      ['When an action is unavailable', 'An event may be full, closed, ended or removed, or your account may not have permission. Read the displayed message and refresh the relevant page. A confirmed reservation is not proof of attendance; check-in is recorded separately.'],
    ],
  },
} as const

type Props = { page: keyof typeof pages }

export default function PublicInformationPage({ page }: Props) {
  const content = pages[page]
  return (
    <>
      <main className={styles.main}>
        <Link className={styles.back} to="/events">← Back to events</Link>
        <nav className={styles.navigation} aria-label="Information pages">
          <NavLink to="/terms">Terms of Service</NavLink>
          <NavLink to="/privacy">Privacy Policy</NavLink>
          <NavLink to="/help">Help Center</NavLink>
        </nav>
        <article className={styles.card}>
          <header>
            <h1>{content.title}</h1>
            <p className={styles.introduction}>{content.introduction}</p>
          </header>
          {content.sections.map(([title, text]) => (
            <section key={title}>
              <h2>{title}</h2>
              <p>{text}</p>
            </section>
          ))}
        </article>
      </main>
      <PortalFooter description="Campus events, connected." />
    </>
  )
}
