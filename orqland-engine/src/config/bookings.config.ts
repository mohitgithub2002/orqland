import { registerAs } from '@nestjs/config';

const num = (name: string, fallback: number) => {
  const raw = process.env[name];
  const value = raw === undefined || raw === '' ? NaN : Number(raw);
  return Number.isFinite(value) ? value : fallback;
};

/** Service bookings, sessions and rentals. */
export const bookingsConfig = {
  /** Confirmed bookings move from Upcoming to Today this many minutes before they start. */
  leadMinutes: num('BOOKING_LEAD_MINUTES', 60),
  /** Bookings must be requested at least this far ahead (1 hour before the service time). */
  minNoticeMinutes: num('BOOKING_MIN_NOTICE_MINUTES', 60),
  maxAdvanceDays: num('BOOKING_MAX_ADVANCE_DAYS', 90),
  /** Rounds of date/time proposals before the booking must be accepted, rejected or cancelled. */
  maxProposals: num('BOOKING_MAX_PROPOSALS', 6),
  /** Online sessions: the meeting link is mandatory this many minutes before start (and sent to participants then). */
  meetingLinkLeadMinutes: num('SESSION_MEETING_LINK_LEAD_MINUTES', 60),
  /** Participant reminders are sent automatically this many minutes before a session (unless already sent). */
  reminderLeadMinutes: num('SESSION_REMINDER_LEAD_MINUTES', 60),
  /** A workspace can mark a no-show this many minutes after the scheduled start. */
  noShowGraceMinutes: num('BOOKING_NO_SHOW_GRACE_MINUTES', 15),
};

export default registerAs('bookings', () => bookingsConfig);
