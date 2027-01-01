import { auth } from '../lib/firebase';
import { clearCachedGoogleFormsAccessToken } from '../lib/googleFormsClient';
import type {
  EventPaymentStatus,
  EventRegistrationAnswer,
  EventRegistrationRecord,
  EventRegistrationSummary,
  EventVerificationStatus,
} from '../types/chms';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('Authentication required. Please sign in again.');
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function fetchEventRegistrationSummaries(): Promise<
  Record<string, EventRegistrationSummary>
> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/events/registrations/summary', { headers });
  if (!res.ok) {
    throw new Error('Failed to load event registration summaries.');
  }
  const data = (await res.json()) as {
    summaries?: Record<string, EventRegistrationSummary>;
  };
  return data.summaries || {};
}

export async function fetchEventRegistrations(
  eventId: string,
  branchId: string
): Promise<EventRegistrationRecord[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/events/${encodeURIComponent(eventId)}/registrations?branchId=${encodeURIComponent(
      branchId || 'headquarters'
    )}`,
    { headers }
  );
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Failed to load event registrations.');
  }
  const data = (await res.json()) as { registrations?: EventRegistrationRecord[] };
  return data.registrations || [];
}

export async function syncGoogleFormResponses(args: {
  eventId: string;
  branchId: string;
  formId: string;
  googleAccessToken: string;
  requiresPayment: boolean;
  registrationFeeGHS: number;
}): Promise<{
  formTitle: string;
  totalFetched: number;
  inserted: number;
  updated: number;
  registrations: EventRegistrationRecord[];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/events/${encodeURIComponent(args.eventId)}/registrations/sync-google-form`,
    {
      method: 'POST',
      headers: {
        ...headers,
        'X-Google-Access-Token': args.googleAccessToken,
      },
      body: JSON.stringify({
        branchId: args.branchId || 'headquarters',
        formId: args.formId.trim(),
        requiresPayment: args.requiresPayment,
        registrationFeeGHS: args.registrationFeeGHS,
      }),
    }
  );

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
    formTitle?: string;
    totalFetched?: number;
    inserted?: number;
    updated?: number;
    registrations?: EventRegistrationRecord[];
  };

  if (!res.ok) {
    if (res.status === 401 && data.code === 'GOOGLE_REAUTH_REQUIRED') {
      clearCachedGoogleFormsAccessToken();
    }
    const error = new Error(data.error || 'Could not sync Google Form responses.');
    (error as Error & { code?: string }).code = data.code;
    throw error;
  }

  return {
    formTitle: data.formTitle || '',
    totalFetched: data.totalFetched || 0,
    inserted: data.inserted || 0,
    updated: data.updated || 0,
    registrations: data.registrations || [],
  };
}

export async function importEventRegistrationsCsv(args: {
  eventId: string;
  branchId: string;
  items: Array<{
    respondentName: string;
    respondentEmail?: string;
    respondentPhone?: string;
    paymentStatus?: EventPaymentStatus;
    amountPaidGHS?: number;
    paymentReference?: string;
    submittedAt?: string;
    answers?: EventRegistrationAnswer[];
  }>;
}): Promise<{ importedCount: number; registrations: EventRegistrationRecord[] }> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/events/${encodeURIComponent(args.eventId)}/registrations/import-csv`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        branchId: args.branchId || 'headquarters',
        items: args.items,
      }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    importedCount?: number;
    registrations?: EventRegistrationRecord[];
  };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to import registrations CSV.');
  }
  return {
    importedCount: data.importedCount || 0,
    registrations: data.registrations || [],
  };
}

export async function addManualEventRegistration(args: {
  eventId: string;
  branchId: string;
  respondentName: string;
  respondentEmail: string;
  respondentPhone: string;
  paymentStatus: EventPaymentStatus;
  amountPaidGHS: number;
  paymentMethod: string;
  paymentReference: string;
  verificationStatus: EventVerificationStatus;
  notes: string;
}): Promise<EventRegistrationRecord> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/events/${encodeURIComponent(args.eventId)}/registrations`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(args),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    registration?: EventRegistrationRecord;
  };
  if (!res.ok || !data.registration) {
    throw new Error(data.error || 'Could not add attendee registration.');
  }
  return data.registration;
}

export async function updateEventRegistration(args: {
  eventId: string;
  registrationId: string;
  branchId: string;
  paymentStatus?: EventPaymentStatus;
  amountPaidGHS?: number;
  paymentMethod?: string;
  paymentReference?: string;
  verificationStatus?: EventVerificationStatus;
  notes?: string;
}): Promise<EventRegistrationRecord> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/events/${encodeURIComponent(args.eventId)}/registrations/${encodeURIComponent(
      args.registrationId
    )}`,
    {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        branchId: args.branchId || 'headquarters',
        paymentStatus: args.paymentStatus,
        amountPaidGHS: args.amountPaidGHS,
        paymentMethod: args.paymentMethod,
        paymentReference: args.paymentReference,
        verificationStatus: args.verificationStatus,
        notes: args.notes,
      }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    registration?: EventRegistrationRecord;
  };
  if (!res.ok || !data.registration) {
    throw new Error(data.error || 'Could not update registration.');
  }
  return data.registration;
}

export async function deleteEventRegistration(args: {
  eventId: string;
  registrationId: string;
  branchId: string;
}): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/events/${encodeURIComponent(args.eventId)}/registrations/${encodeURIComponent(
      args.registrationId
    )}?branchId=${encodeURIComponent(args.branchId || 'headquarters')}`,
    {
      method: 'DELETE',
      headers,
    }
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Failed to delete registration.');
  }
}
