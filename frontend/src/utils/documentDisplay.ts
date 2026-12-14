import type { DocumentKind, DocumentStudentRef } from '../types';
import { formatMalaysiaDate, formatMalaysiaDateTimeCompact } from './malaysiaDateTime';

export const KIND_SHORT: Record<DocumentKind, string> = {
  PDF: 'PDF',
  DOCX: 'DOC',
  IMAGE: 'IMG',
  XLSX: 'XLS',
  PPTX: 'PPT',
};

export const KIND_CLASSES: Record<DocumentKind, string> = {
  PDF: 'bg-rose-100 text-rose-700',
  DOCX: 'bg-blue-100 text-blue-700',
  IMAGE: 'bg-violet-100 text-violet-700',
  XLSX: 'bg-emerald-100 text-emerald-700',
  PPTX: 'bg-orange-100 text-orange-700',
};

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const megabytes = bytes / (1024 * 1024);
  return `${megabytes.toFixed(1).replace(/\.0$/, '')} MB`;
}

/** "Ali Hassan" / "Ali Hassan and 2 more", with the IDs or remaining names underneath. */
export function studentsLine(students: DocumentStudentRef[]): { main: string; sub: string } {
  if (!students.length) return { main: 'Staff file', sub: '' };
  const [first, ...rest] = students;
  if (!rest.length) return { main: first.name, sub: first.matric };
  return { main: `${first.name} and ${rest.length} more`, sub: rest.map(student => student.name).join(', ') };
}


export function uploadedLine(name: string, isMe: boolean): string {
  return isMe ? 'Uploaded by you' : `Uploaded by ${name}`;
}

export const shortDocumentDate = (value: string | null | undefined): string => (value ? formatMalaysiaDate(value) : '');

/** "14 Oct 2026, 10:05 am" in Malaysia time. */
export const historyTime = (value: string): string => {
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? formatMalaysiaDateTimeCompact(parsed.toISOString()) : '';
};

type SubmissionLink = { title: string; dueAt: string; version: number | null; open: boolean; student: string };

/** ", version 1, due 20 Nov 2026, 11:59 pm", with "(closed)" once the submission takes no more files.
 *  A file with one version needs no number. */
export const submissionDueLine = (link: Pick<SubmissionLink, 'dueAt' | 'open' | 'version'>, versions = 1): string =>
  `${versions > 1 ? `, ${link.version ? `version ${link.version}` : 'version not confirmed'}` : ''}, due ${historyTime(link.dueAt)}${link.open ? '' : ' (closed)'}`;

/** What archiving does to each submission the file was sent for, one line each. */
export const archiveWarnings = (links: SubmissionLink[] | undefined): string[] =>
  (links ?? []).map(link => (link.open
    ? `This file was sent for "${link.title}", due ${historyTime(link.dueAt)}. The submission record for ${link.student} is kept, and ${link.student} can send a new file before the due date.`
    : `This file was sent for "${link.title}", which is closed. The submission record for ${link.student} is kept.`));
