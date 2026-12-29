import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { CHURCH_ID } from '../lib/constants';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { computeNextPledgeState, formatGHS, generateReceiptNo } from '../lib/phase34Utils';
import { canViewFinance, isHQViewer } from '../lib/rbac';
import type {
  AuditAction,
  AuditTargetType,
  Budget,
  BudgetFormValues,
  FinanceTransaction,
  PaymentMethod,
  Pledge,
  PledgeFormValues,
  TransactionFormValues,
  UserProfile,
} from '../types/chms';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function makeAudit(
  actor: UserProfile,
  branchId: string,
  action: AuditAction,
  targetType: AuditTargetType,
  targetId: string,
  summary: string
) {
  return {
    churchId: CHURCH_ID,
    branchId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName.slice(0, 120),
    action,
    targetType,
    targetId,
    summary: summary.slice(0, 300),
    createdAt: serverTimestamp(),
  };
}

function buildFinanceQuery(collectionName: string, user: UserProfile, max = 250) {
  if (!canViewFinance(user)) return null;
  if (isHQViewer(user)) {
    return query(
      collection(db, collectionName),
      where('churchId', '==', CHURCH_ID),
      limit(max)
    );
  }
  if (user.branchIds.length === 0) return null;
  return query(
    collection(db, collectionName),
    where('branchId', 'in', user.branchIds.slice(0, 30)),
    limit(max)
  );
}

// ------------------------------------------------------------------
// Transactions (GH₵ Ledger with Approval Workflow & Immutability)
// ------------------------------------------------------------------

export async function fetchTransactions(user: UserProfile): Promise<FinanceTransaction[]> {
  const q = buildFinanceQuery('transactions', user, 300);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as FinanceTransaction)
      .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'transactions');
  }
}

export async function createTransaction(
  actor: UserProfile,
  values: TransactionFormValues
): Promise<FinanceTransaction> {
  const id = makeId('txn');
  const receiptNo = generateReceiptNo();
  const amountGHS = Math.round((Number(values.amountGHS.replace(/,/g, '').trim()) + Number.EPSILON) * 100) / 100;

  const payload = {
    id,
    receiptNo,
    churchId: CHURCH_ID,
    branchId: values.branchId,
    type: values.type,
    category: values.category,
    amountGHS,
    paymentMethod: values.paymentMethod,
    transactionDate: values.transactionDate.trim(),
    donorOrPayee: values.donorOrPayee.trim(),
    reference: values.reference.trim(),
    description: values.description.trim(),
    status: 'pending' as const,
    createdBy: actor.uid,
    createdByName: actor.displayName.slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'transactions', id), payload);
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      values.branchId,
      'transaction_created',
      'transaction',
      id,
      `Recorded ${values.type} (${receiptNo}) of ${formatGHS(amountGHS)} — pending approval.`
    )
  );
  try {
    await batch.commit();
    return payload as FinanceTransaction;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `transactions/${id}`);
  }
}

export async function reviewTransaction(
  actor: UserProfile,
  txn: FinanceTransaction,
  decision: 'approved' | 'rejected',
  note: string
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'transactions', txn.id), {
    status: decision,
    approvedBy: actor.uid,
    approvedByName: actor.displayName.slice(0, 120),
    approvalNote: note.trim().slice(0, 240),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      txn.branchId,
      decision === 'approved' ? 'transaction_approved' : 'transaction_rejected',
      'transaction',
      txn.id,
      `${decision === 'approved' ? 'Approved' : 'Rejected'} ${txn.receiptNo} (${formatGHS(txn.amountGHS)}).`
    )
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `transactions/${txn.id}`);
  }
}

export async function voidTransaction(
  actor: UserProfile,
  txn: FinanceTransaction,
  reason: string
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'transactions', txn.id), {
    status: 'voided',
    approvalNote: reason.trim().slice(0, 240),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      txn.branchId,
      'transaction_voided',
      'transaction',
      txn.id,
      `Voided ${txn.receiptNo} (${formatGHS(txn.amountGHS)}): ${reason.trim()}.`
    )
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `transactions/${txn.id}`);
  }
}

// ------------------------------------------------------------------
// Pledges & Partial Payments
// ------------------------------------------------------------------

export async function fetchPledges(user: UserProfile): Promise<Pledge[]> {
  const q = buildFinanceQuery('pledges', user, 200);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Pledge)
      .sort((a, b) => a.donorName.localeCompare(b.donorName));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'pledges');
  }
}

export async function createPledge(
  actor: UserProfile,
  values: PledgeFormValues
): Promise<void> {
  const id = makeId('plg');
  const pledgedAmountGHS = Math.round((Number(values.pledgedAmountGHS.replace(/,/g, '').trim()) + Number.EPSILON) * 100) / 100;
  const batch = writeBatch(db);
  batch.set(doc(db, 'pledges', id), {
    id,
    churchId: CHURCH_ID,
    branchId: values.branchId,
    donorName: values.donorName.trim(),
    campaign: values.campaign.trim(),
    pledgedAmountGHS,
    paidAmountGHS: 0,
    dueDate: values.dueDate.trim(),
    status: 'active',
    notes: values.notes.trim(),
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      values.branchId,
      'pledge_created',
      'pledge',
      id,
      `Recorded pledge by ${values.donorName.trim()} for ${values.campaign.trim()} (${formatGHS(pledgedAmountGHS)}).`
    )
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `pledges/${id}`);
  }
}

export async function recordPledgePayment(
  actor: UserProfile,
  pledge: Pledge,
  amountGHS: number,
  paymentMethod: PaymentMethod,
  reference: string
): Promise<void> {
  const next = computeNextPledgeState(pledge.pledgedAmountGHS, pledge.paidAmountGHS, amountGHS);
  const txnId = makeId('txn');
  const receiptNo = generateReceiptNo();
  const today = new Date().toISOString().slice(0, 10);

  const batch = writeBatch(db);
  batch.update(doc(db, 'pledges', pledge.id), {
    paidAmountGHS: next.paidAmountGHS,
    status: next.status,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'transactions', txnId), {
    id: txnId,
    receiptNo,
    churchId: CHURCH_ID,
    branchId: pledge.branchId,
    type: 'income',
    category: 'pledge_payment',
    amountGHS,
    paymentMethod,
    transactionDate: today,
    donorOrPayee: pledge.donorName,
    reference: reference.trim(),
    pledgeId: pledge.id,
    description: `Pledge payment — ${pledge.campaign} (${pledge.donorName})`,
    status: 'pending',
    createdBy: actor.uid,
    createdByName: actor.displayName.slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      pledge.branchId,
      'pledge_payment_recorded',
      'pledge',
      pledge.id,
      `Recorded pledge installment of ${formatGHS(amountGHS)} for ${pledge.donorName} (${receiptNo}).`
    )
  );

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `pledges/${pledge.id}`);
  }
}

// ------------------------------------------------------------------
// Branch Budgets (GH₵)
// ------------------------------------------------------------------

export async function fetchBudgets(user: UserProfile): Promise<Budget[]> {
  const q = buildFinanceQuery('budgets', user, 150);
  if (!q) return [];
  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Budget);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'budgets');
  }
}

export async function saveBudget(
  actor: UserProfile,
  values: BudgetFormValues,
  existingBudget?: Budget | null
): Promise<void> {
  const fiscalYear = Number(values.fiscalYear);
  const allocatedAmountGHS = Math.round((Number(values.allocatedAmountGHS.replace(/,/g, '').trim()) + Number.EPSILON) * 100) / 100;
  const id = existingBudget?.id || `bdg-${values.branchId}-${fiscalYear}-${values.category}`;

  const batch = writeBatch(db);
  if (existingBudget) {
    batch.update(doc(db, 'budgets', id), {
      allocatedAmountGHS,
      notes: values.notes.trim(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'budgets', id), {
      id,
      churchId: CHURCH_ID,
      branchId: values.branchId,
      fiscalYear,
      category: values.category,
      allocatedAmountGHS,
      notes: values.notes.trim(),
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  batch.set(
    doc(db, 'auditLogs', makeId('log')),
    makeAudit(
      actor,
      values.branchId,
      'budget_saved',
      'budget',
      id,
      `Set ${fiscalYear} budget for ${values.category}: ${formatGHS(allocatedAmountGHS)}.`
    )
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `budgets/${id}`);
  }
}
