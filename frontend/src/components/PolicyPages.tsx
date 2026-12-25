import React from 'react';
import { PageHeader, PortalButton, PortalCard } from './PortalPrimitives';
import { OFFICE_CONTACT } from '../constants/office';
import { SIDEBAR_ITEMS, SIDEBAR_MENU_ORDER, STUDENT_SIDEBAR_LABELS, SidebarItemId } from '../constants/navigation';
import { allowedModulesFor } from '../auth/permissions';

export type PolicyKind = 'privacy' | 'terms';

interface Section {
  heading: string;
  text?: string[];
  points?: string[];
  after?: string;
}

const UPDATED = 'Last updated 21 December 2026';

const PRIVACY: Section[] = [
  {
    heading: 'About this policy',
    text: [
      'This policy explains how the FSKTM Postgraduate Management System handles your personal data. The portal is run by the Postgraduate Office of the Faculty of Computer Science and Information Technology (FSKTM), Universiti Malaya.',
      'It adds to, and does not replace, the personal data protection notices of Universiti Malaya.',
    ],
  },
  {
    heading: 'Data the portal keeps',
    points: [
      'Account details: your name, university email address, phone number, role and account status. Your password is stored only in a protected, one-way form.',
      'Identity and address: your NRIC or passport number and your address, for your supervisor application.',
      'Student records: matric number, programme, intake, semesters, academic status, project stage and graduation details.',
      'Research and supervision: supervisor applications, research titles and abstracts, supervisor and panel appointments, and changes to your research.',
      'Evaluation: marks and comments entered by your evaluators.',
      'Files you upload, and a history of what happened to each file.',
      'Letters you request and letters issued to you, including the details the office fills in.',
      'Announcements and notifications sent to you, and your notification preferences.',
      'A record of important changes, such as who changed a status and when.',
    ],
  },
  {
    heading: 'Why the portal uses your data',
    points: [
      'To manage your postgraduate studies, from registration to graduation.',
      'To arrange supervisors, panels and evaluations.',
      'To receive your documents and issue your letters.',
      'To send you notifications, reminders and announcements.',
      'To keep the portal secure and to show who made each change.',
    ],
  },
  {
    heading: 'Who can see your data',
    points: [
      'Students see their own records.',
      'Lecturers and Programme Coordinators see the records of students in the programmes they are linked to, and of the students they supervise or evaluate.',
      'Postgraduate Office staff see all records, as they run the office.',
      'Your identity number and address are seen only by the Postgraduate Office, and by the lecturers and coordinators who review your supervisor application.',
      'The technical administrator has access to the system for maintenance only.',
    ],
    after: 'The portal does not sell your data or share it for marketing.',
  },
  {
    heading: 'Services outside the portal',
    points: [
      'Email: notifications and account links are sent to your university email address.',
      'FAQ Chatbot: when the office turns on AI replies, the question you type and the related FAQ entries are sent to an AI service to write the reply. Your name and matric number are not sent, and the request asks for services that do not keep the data.',
    ],
  },
  {
    heading: 'Cookies and browser storage',
    text: [
      'The portal uses one cookie to keep you signed in. Scripts on the page cannot read it. Each browser tab also stores a short tab name, so every tab keeps its own sign-in.',
      'The portal does not use advertising or tracking cookies.',
    ],
  },
  {
    heading: 'How long data is kept',
    points: [
      'Student records are kept for eight years after graduation or the end of studies. The office then confirms and removes the personal details.',
      'Chatbot questions are kept without your name or matric number and are deleted after 12 months.',
    ],
  },
  {
    heading: 'Your choices',
    points: [
      'Check your details in the portal. Students can open My Profile.',
      'Ask the Postgraduate Office to correct details that are wrong.',
      'Choose which email alerts you receive in Settings.',
    ],
  },
];

const TERMS: Section[] = [
  {
    heading: 'Who may use the portal',
    text: [
      'The portal is for postgraduate students and staff of FSKTM, Universiti Malaya. Accounts are created by the Postgraduate Office. By signing in, you agree to these terms.',
    ],
  },
  {
    heading: 'Your account',
    points: [
      'Keep your password private and do not share your account.',
      'Sign out when you use a shared computer.',
      'Tell the Postgraduate Office at once if you think someone else has used your account.',
    ],
  },
  {
    heading: 'Proper use',
    points: [
      'Use the portal only for postgraduate matters.',
      'Upload only the official documents that are requested, and make sure they are your own and correct.',
      'Do not upload harmful files or try to open records that are not yours.',
      'Do not try to get around the portal’s security or access rules.',
    ],
  },
  {
    heading: 'Accuracy of records',
    text: [
      'Check your details and tell the Postgraduate Office if anything is wrong. Decisions are made on the records held in the portal.',
    ],
  },
  {
    heading: 'Letters and documents',
    text: [
      'Letters issued through the portal are records of the Faculty. Do not change them. A letter that has been revoked is no longer valid.',
    ],
  },
  {
    heading: 'FAQ Chatbot',
    text: [
      'Chatbot answers are general guidance. The regulations of Universiti Malaya and the decisions of the Postgraduate Office take priority.',
    ],
  },
  {
    heading: 'Availability',
    text: [
      'The portal may be closed for maintenance. A notice is shown on the sign-in page while it is closed.',
    ],
  },
  {
    heading: 'Activity records and misuse',
    text: [
      'Important actions are recorded with the name of the person who made them. Misuse may lead to the account being suspended.',
    ],
  },
  {
    heading: 'Changes to these terms',
    text: ['The Faculty may update these terms. The date at the top shows the latest version.'],
  },
];

type Role = 'Office Staff/Admin' | 'Programme Coordinator' | 'Lecturer' | 'Student';

const MANUAL: Record<Role, Partial<Record<SidebarItemId, string[]>>> = {
  Student: {
    [SIDEBAR_ITEMS.DASHBOARD]: [
      'See your semester, project stage, deadlines and anything that needs your action.',
      'Open My Profile to see your record.',
    ],
    [SIDEBAR_ITEMS.FAQ_CHATBOT]: [
      'Ask about postgraduate procedures. Answers come from the Postgraduate Office FAQ.',
      'Contact the office if the answer does not cover your case.',
    ],
    [SIDEBAR_ITEMS.FILE_MANAGEMENT]: [
      'Upload each document your programme requires before its deadline.',
      'See which documents are done, waiting for a check or still missing.',
    ],
    [SIDEBAR_ITEMS.SUPERVISOR_APPOINTMENTS]: [
      'Apply for a supervisor while applications are open, and follow the decision.',
      'See your current supervisor and research details.',
    ],
    [SIDEBAR_ITEMS.LETTER_GENERATION]: [
      'Request a letter, follow the request and download the letter once it is issued.',
      'Your appointment letters are also listed here.',
    ],
    [SIDEBAR_ITEMS.PANEL_APPOINTMENTS]: ['See the panel members appointed for your research.'],
  },
  Lecturer: {
    [SIDEBAR_ITEMS.DASHBOARD]: [
      'See your tasks and the faculty timeline.',
      'Set your availability for supervision.',
    ],
    [SIDEBAR_ITEMS.REGISTRY]: ['View the records of students in your programme.'],
    [SIDEBAR_ITEMS.FILE_MANAGEMENT]: ['View the documents of your students that are shared with lecturers.'],
    [SIDEBAR_ITEMS.SUPERVISOR_APPOINTMENTS]: [
      'Accept or decline supervision requests.',
      'See your supervisees and their research details.',
      'Submit changes to a supervisee’s research details.',
    ],
    [SIDEBAR_ITEMS.ANNOUNCEMENTS]: ['Send announcements to the students you supervise.'],
    [SIDEBAR_ITEMS.MARKS_ENTRY]: ['Enter marks for the evaluations assigned to you before each deadline.'],
    [SIDEBAR_ITEMS.PANEL_APPOINTMENTS]: [
      'Recommend panel members for your supervisees.',
      'Accept or decline invitations to serve on a panel.',
    ],
  },
  'Programme Coordinator': {
    [SIDEBAR_ITEMS.DASHBOARD]: ['See your programme’s tasks, deadlines and the faculty timeline.'],
    [SIDEBAR_ITEMS.REGISTRY]: [
      'View the records of students in your programme.',
      'Review the project stages of your programme’s students.',
    ],
    [SIDEBAR_ITEMS.FILE_MANAGEMENT]: [
      'Check documents from your programme’s students, and archive or restore them.',
      'Set the file types, required documents and submission deadlines.',
      'View the appointment letters of your programme’s students.',
    ],
    [SIDEBAR_ITEMS.SUPERVISOR_APPOINTMENTS]: ['Review and approve supervisor appointments for your programme.'],
    [SIDEBAR_ITEMS.ANNOUNCEMENTS]: ['Send announcements to the students of your programme.'],
    [SIDEBAR_ITEMS.PANEL_APPOINTMENTS]: ['Review and approve panel recommendations for your programme.'],
  },
  'Office Staff/Admin': {
    [SIDEBAR_ITEMS.DASHBOARD]: [
      'Monitor the work that needs attention.',
      'Manage academic semesters, the faculty timeline and application periods.',
      'Export reports and review workflow issues.',
    ],
    [SIDEBAR_ITEMS.REGISTRY]: [
      'Register students one by one or import them from the office extract.',
      'Manage staff accounts, programme rules and acting coordinators.',
      'Update semesters, record graduations and remove data that has passed its retention period.',
    ],
    [SIDEBAR_ITEMS.FAQ_CHATBOT]: [
      'Write FAQ entries and upload reference documents.',
      'Review the questions students asked and test the chatbot.',
    ],
    [SIDEBAR_ITEMS.FILE_MANAGEMENT]: ['Upload and view documents, and see the history of each file.'],
    [SIDEBAR_ITEMS.SUPERVISOR_APPOINTMENTS]: ['Follow supervisor applications and appointments across all programmes.'],
    [SIDEBAR_ITEMS.LETTER_GENERATION]: [
      'Review letter requests, fill in the office details and issue the letters.',
      'Manage letter types and the lists used in letters.',
    ],
    [SIDEBAR_ITEMS.ANNOUNCEMENTS]: ['Send announcements to any group of students or staff.'],
    [SIDEBAR_ITEMS.MARKS_ENTRY]: ['Set up evaluation periods, rubrics and tasks, and follow the mark records.'],
    [SIDEBAR_ITEMS.PANEL_APPOINTMENTS]: ['Follow panel appointments and panel workload across all programmes.'],
  },
};

const EVERYONE: Section[] = [
  {
    heading: 'Notifications',
    points: ['The bell at the top opens your notifications and announcements.'],
  },
  {
    heading: 'Settings',
    points: [
      'Open Settings from your name at the top.',
      'Update your contact details, change your password and choose your email alerts.',
    ],
  },
  {
    heading: 'Need help?',
    points: [`Contact the Postgraduate Office at ${OFFICE_CONTACT.email} or ${OFFICE_CONTACT.phone}.`],
  },
];

const SectionBlock: React.FC<{ section: Section }> = ({ section }) => (
  <section className="space-y-2">
    <h2 className="section-heading">{section.heading}</h2>
    {section.text?.map(line => (
      <p key={line} className="text-[13px] leading-relaxed text-slate-700">{line}</p>
    ))}
    {section.points && (
      <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-slate-700">
        {section.points.map(point => <li key={point}>{point}</li>)}
      </ul>
    )}
    {section.after && <p className="text-[13px] leading-relaxed text-slate-700">{section.after}</p>}
  </section>
);

const ContactSection: Section = {
  heading: 'Contact',
  text: [`Postgraduate Office, FSKTM: ${OFFICE_CONTACT.email} or ${OFFICE_CONTACT.phone}.`],
};

const PolicyBody: React.FC<{ kind: PolicyKind }> = ({ kind }) => {
  const sections = [...(kind === 'privacy' ? PRIVACY : TERMS), ContactSection];
  return (
    <PortalCard className="space-y-6">
      <p className="text-[12px] font-semibold text-slate-500">{UPDATED}</p>
      {sections.map(section => <SectionBlock key={section.heading} section={section} />)}
    </PortalCard>
  );
};

export const POLICY_TITLES: Record<PolicyKind, string> = {
  privacy: 'Privacy Policy',
  terms: 'Terms of Use',
};

export const PolicyPage: React.FC<{ kind: PolicyKind }> = ({ kind }) => (
  <div className="space-y-6">
    <PageHeader title={POLICY_TITLES[kind]} />
    <PolicyBody kind={kind} />
  </div>
);

export const PublicPolicyPage: React.FC<{ kind: PolicyKind; onBack: () => void }> = ({ kind, onBack }) => (
  <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-10 md:py-14">
    <PageHeader
      title={POLICY_TITLES[kind]}
      subtitle="FSKTM Postgraduate Management System"
      actions={<PortalButton onClick={onBack}>Back to sign in</PortalButton>}
    />
    <PolicyBody kind={kind} />
  </div>
);

const moduleLabel = (role: string, id: SidebarItemId) =>
  (role === 'Student' && STUDENT_SIDEBAR_LABELS[id]) || id;

export const manualSections = (role: string): Section[] => {
  const guide = MANUAL[role as Role] ?? {};
  const modules = allowedModulesFor(role, SIDEBAR_MENU_ORDER).filter(id => guide[id]);
  return [...modules.map(id => ({ heading: moduleLabel(role, id), points: guide[id] })), ...EVERYONE];
};

export const SystemManualPage: React.FC<{ role: string }> = ({ role }) => {
  const sections = manualSections(role);
  return (
    <div className="space-y-6">
      <PageHeader title="System Manual" subtitle={`What you can do in each part of the portal as ${role === 'Office Staff/Admin' ? 'Office Staff' : role}.`} />
      <PortalCard className="space-y-6">
        {sections.map(section => <SectionBlock key={section.heading} section={section} />)}
      </PortalCard>
    </div>
  );
};
