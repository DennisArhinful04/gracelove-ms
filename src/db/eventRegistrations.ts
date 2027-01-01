import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db, createPool } from './index.ts';
import { eventRegistrations } from './schema.ts';
import type {
  EventPaymentStatus,
  EventRegistrationAnswer,
  EventRegistrationRecord,
  EventRegistrationSource,
  EventRegistrationSummary,
  EventVerificationStatus,
} from '../types/chms';

let tableInitialized = false;

export async function ensureEventRegistrationsTable(): Promise<void> {
  if (tableInitialized) return;
  const pool = createPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS event_registrations (
      id SERIAL PRIMARY KEY,
      registration_id TEXT NOT NULL UNIQUE,
      event_id TEXT NOT NULL,
      branch_id TEXT NOT NULL DEFAULT 'headquarters',
      source TEXT NOT NULL DEFAULT 'manual',
      google_response_id TEXT NOT NULL DEFAULT '',
      respondent_name TEXT NOT NULL,
      respondent_email TEXT NOT NULL DEFAULT '',
      respondent_phone TEXT NOT NULL DEFAULT '',
      payment_status TEXT NOT NULL DEFAULT 'unpaid',
      amount_paid_ghs TEXT NOT NULL DEFAULT '0',
      payment_method TEXT NOT NULL DEFAULT '',
      payment_reference TEXT NOT NULL DEFAULT '',
      verification_status TEXT NOT NULL DEFAULT 'pending',
      verified_by_uid TEXT NOT NULL DEFAULT '',
      verified_by_name TEXT NOT NULL DEFAULT '',
      verified_at TEXT NOT NULL DEFAULT '',
      answers_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      submitted_at TEXT NOT NULL DEFAULT '',
      created_by_uid TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_event_registrations_event_id
    ON event_registrations (event_id);
  `);
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_event_registrations_google_resp
    ON event_registrations (event_id, google_response_id)
    WHERE google_response_id <> '';
  `);
  tableInitialized = true;
}

function parseAnswersJson(raw: string): EventRegistrationAnswer[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.question === 'string')
      .map((item) => ({
        question: String(item.question || '').slice(0, 200),
        answer: String(item.answer || '').slice(0, 1000),
      }));
  } catch {
    return [];
  }
}

function mapRow(row: typeof eventRegistrations.$inferSelect): EventRegistrationRecord {
  const amt = Number(row.amountPaidGHS || 0);
  return {
    id: row.id,
    registrationId: row.registrationId,
    eventId: row.eventId,
    branchId: row.branchId,
    source: (row.source as EventRegistrationSource) || 'manual',
    googleResponseId: row.googleResponseId || '',
    respondentName: row.respondentName,
    respondentEmail: row.respondentEmail || '',
    respondentPhone: row.respondentPhone || '',
    paymentStatus: (row.paymentStatus as EventPaymentStatus) || 'unpaid',
    amountPaidGHS: Number.isFinite(amt) ? Math.round((amt + Number.EPSILON) * 100) / 100 : 0,
    paymentMethod: row.paymentMethod || '',
    paymentReference: row.paymentReference || '',
    verificationStatus: (row.verificationStatus as EventVerificationStatus) || 'pending',
    verifiedByUid: row.verifiedByUid || '',
    verifiedByName: row.verifiedByName || '',
    verifiedAt: row.verifiedAt || '',
    answers: parseAnswersJson(row.answersJson || '[]'),
    notes: row.notes || '',
    submittedAt: row.submittedAt || '',
    createdByUid: row.createdByUid || '',
    createdAt: row.createdAt ? row.createdAt.toISOString() : '',
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : '',
  };
}

export async function listEventRegistrationsSql(
  eventId: string
): Promise<EventRegistrationRecord[]> {
  await ensureEventRegistrationsTable();
  const rows = await db
    .select()
    .from(eventRegistrations)
    .where(eq(eventRegistrations.eventId, eventId))
    .orderBy(desc(eventRegistrations.createdAt));
  return rows.map(mapRow);
}

export async function getEventRegistrationByIdSql(
  registrationId: string
): Promise<EventRegistrationRecord | null> {
  await ensureEventRegistrationsTable();
  const rows = await db
    .select()
    .from(eventRegistrations)
    .where(eq(eventRegistrations.registrationId, registrationId))
    .limit(1);
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function listEventRegistrationSummariesSql(
  branchIds?: string[] | null
): Promise<Record<string, EventRegistrationSummary>> {
  await ensureEventRegistrationsTable();
  const rows =
    branchIds && branchIds.length > 0
      ? await db
          .select()
          .from(eventRegistrations)
          .where(inArray(eventRegistrations.branchId, [...branchIds, 'all', 'headquarters']))
      : await db.select().from(eventRegistrations);

  const map: Record<string, EventRegistrationSummary> = {};
  for (const row of rows) {
    const existing = map[row.eventId] || {
      eventId: row.eventId,
      totalCount: 0,
      paidCount: 0,
      unpaidCount: 0,
      waivedCount: 0,
      verifiedCount: 0,
      pendingVerificationCount: 0,
      totalCollectedGHS: 0,
    };
    existing.totalCount += 1;
    if (row.paymentStatus === 'paid') {
      existing.paidCount += 1;
      const amt = Number(row.amountPaidGHS || 0);
      if (Number.isFinite(amt) && amt > 0) {
        existing.totalCollectedGHS = Math.round((existing.totalCollectedGHS + amt) * 100) / 100;
      }
    } else if (row.paymentStatus === 'unpaid') {
      existing.unpaidCount += 1;
    } else if (row.paymentStatus === 'waived') {
      existing.waivedCount += 1;
    }
    if (row.verificationStatus === 'verified') {
      existing.verifiedCount += 1;
    } else if (row.verificationStatus === 'pending') {
      existing.pendingVerificationCount += 1;
    }
    map[row.eventId] = existing;
  }
  return map;
}

export interface UpsertGoogleRegistrationInput {
  googleResponseId: string;
  respondentName: string;
  respondentEmail: string;
  respondentPhone: string;
  paymentStatus: EventPaymentStatus;
  amountPaidGHS: number;
  paymentReference: string;
  answers: EventRegistrationAnswer[];
  submittedAt: string;
}

export async function upsertGoogleFormResponsesSql(args: {
  eventId: string;
  branchId: string;
  actorUid: string;
  items: UpsertGoogleRegistrationInput[];
}): Promise<{ inserted: number; updated: number }> {
  await ensureEventRegistrationsTable();
  let inserted = 0;
  let updated = 0;

  for (const item of args.items) {
    const respId = item.googleResponseId.trim();
    if (!respId) continue;

    const existingRows = await db
      .select()
      .from(eventRegistrations)
      .where(
        and(
          eq(eventRegistrations.eventId, args.eventId),
          eq(eventRegistrations.googleResponseId, respId)
        )
      )
      .limit(1);

    if (existingRows.length > 0) {
      // Preserve admin-edited paymentStatus, amountPaidGHS, and verificationStatus on re-sync!
      await db
        .update(eventRegistrations)
        .set({
          respondentName: item.respondentName,
          respondentEmail: item.respondentEmail,
          respondentPhone: item.respondentPhone,
          answersJson: JSON.stringify(item.answers),
          submittedAt: item.submittedAt,
          updatedAt: new Date(),
        })
        .where(eq(eventRegistrations.id, existingRows[0].id));
      updated += 1;
    } else {
      const registrationId = `reg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      await db.insert(eventRegistrations).values({
        registrationId,
        eventId: args.eventId,
        branchId: args.branchId || 'headquarters',
        source: 'google_form',
        googleResponseId: respId,
        respondentName: item.respondentName,
        respondentEmail: item.respondentEmail,
        respondentPhone: item.respondentPhone,
        paymentStatus: item.paymentStatus,
        amountPaidGHS: item.amountPaidGHS.toFixed(2),
        paymentMethod: item.paymentStatus === 'paid' ? 'mobile_money' : '',
        paymentReference: item.paymentReference,
        verificationStatus: 'pending',
        verifiedByUid: '',
        verifiedByName: '',
        verifiedAt: '',
        answersJson: JSON.stringify(item.answers),
        notes: '',
        submittedAt: item.submittedAt,
        createdByUid: args.actorUid,
      });
      inserted += 1;
    }
  }

  return { inserted, updated };
}

export async function createOrImportRegistrationsSql(args: {
  eventId: string;
  branchId: string;
  source: EventRegistrationSource;
  actorUid: string;
  items: Array<{
    respondentName: string;
    respondentEmail?: string;
    respondentPhone?: string;
    paymentStatus?: EventPaymentStatus;
    amountPaidGHS?: number;
    paymentMethod?: string;
    paymentReference?: string;
    verificationStatus?: EventVerificationStatus;
    verifiedByName?: string;
    answers?: EventRegistrationAnswer[];
    notes?: string;
    submittedAt?: string;
  }>;
}): Promise<EventRegistrationRecord[]> {
  await ensureEventRegistrationsTable();
  const created: EventRegistrationRecord[] = [];
  const nowIso = new Date().toISOString();

  for (const item of args.items) {
    const registrationId = `reg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const verificationStatus = item.verificationStatus || 'pending';
    const [row] = await db
      .insert(eventRegistrations)
      .values({
        registrationId,
        eventId: args.eventId,
        branchId: args.branchId || 'headquarters',
        source: args.source,
        googleResponseId: '',
        respondentName: item.respondentName.trim().slice(0, 120),
        respondentEmail: (item.respondentEmail || '').trim().slice(0, 160),
        respondentPhone: (item.respondentPhone || '').trim().slice(0, 40),
        paymentStatus: item.paymentStatus || 'unpaid',
        amountPaidGHS: Number(item.amountPaidGHS || 0).toFixed(2),
        paymentMethod: (item.paymentMethod || '').trim().slice(0, 40),
        paymentReference: (item.paymentReference || '').trim().slice(0, 80),
        verificationStatus,
        verifiedByUid: verificationStatus === 'verified' ? args.actorUid : '',
        verifiedByName: verificationStatus === 'verified' ? (item.verifiedByName || '') : '',
        verifiedAt: verificationStatus === 'verified' ? nowIso : '',
        answersJson: JSON.stringify(item.answers || []),
        notes: (item.notes || '').trim().slice(0, 400),
        submittedAt: item.submittedAt || nowIso,
        createdByUid: args.actorUid,
      })
      .returning();

    if (row) created.push(mapRow(row));
  }

  return created;
}

export async function updateEventRegistrationSql(args: {
  registrationId: string;
  eventId: string;
  paymentStatus?: EventPaymentStatus;
  amountPaidGHS?: number;
  paymentMethod?: string;
  paymentReference?: string;
  verificationStatus?: EventVerificationStatus;
  verifiedByUid?: string;
  verifiedByName?: string;
  notes?: string;
}): Promise<EventRegistrationRecord | null> {
  await ensureEventRegistrationsTable();
  const existing = await db
    .select()
    .from(eventRegistrations)
    .where(
      and(
        eq(eventRegistrations.registrationId, args.registrationId),
        eq(eventRegistrations.eventId, args.eventId)
      )
    )
    .limit(1);

  if (existing.length === 0) return null;
  const cur = existing[0];

  const nextVerification =
    args.verificationStatus !== undefined
      ? args.verificationStatus
      : (cur.verificationStatus as EventVerificationStatus);

  const [updated] = await db
    .update(eventRegistrations)
    .set({
      paymentStatus: args.paymentStatus !== undefined ? args.paymentStatus : cur.paymentStatus,
      amountPaidGHS:
        args.amountPaidGHS !== undefined
          ? Math.max(0, args.amountPaidGHS).toFixed(2)
          : cur.amountPaidGHS,
      paymentMethod:
        args.paymentMethod !== undefined ? args.paymentMethod.slice(0, 40) : cur.paymentMethod,
      paymentReference:
        args.paymentReference !== undefined
          ? args.paymentReference.slice(0, 80)
          : cur.paymentReference,
      verificationStatus: nextVerification,
      verifiedByUid:
        args.verificationStatus === 'verified'
          ? args.verifiedByUid || cur.verifiedByUid
          : args.verificationStatus === 'pending'
          ? ''
          : cur.verifiedByUid,
      verifiedByName:
        args.verificationStatus === 'verified'
          ? args.verifiedByName || cur.verifiedByName
          : args.verificationStatus === 'pending'
          ? ''
          : cur.verifiedByName,
      verifiedAt:
        args.verificationStatus === 'verified'
          ? new Date().toISOString()
          : args.verificationStatus === 'pending'
          ? ''
          : cur.verifiedAt,
      notes: args.notes !== undefined ? args.notes.slice(0, 400) : cur.notes,
      updatedAt: sql`NOW()`,
    })
    .where(eq(eventRegistrations.id, cur.id))
    .returning();

  return updated ? mapRow(updated) : null;
}

export async function deleteEventRegistrationSql(args: {
  registrationId: string;
  eventId: string;
}): Promise<boolean> {
  await ensureEventRegistrationsTable();
  const deleted = await db
    .delete(eventRegistrations)
    .where(
      and(
        eq(eventRegistrations.registrationId, args.registrationId),
        eq(eventRegistrations.eventId, args.eventId)
      )
    )
    .returning();
  return deleted.length > 0;
}
