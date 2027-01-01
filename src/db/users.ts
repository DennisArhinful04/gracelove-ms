import { db } from './index.ts';
import { users } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, displayName = '', initialRole?: string) {
  try {
    const normalizedEmail = email.trim().toLowerCase();
    const insertRole =
      initialRole || (normalizedEmail === 'dennisarhinful04@gmail.com' ? 'super_admin' : 'general_member');
    const result = await db
      .insert(users)
      .values({ uid, email, displayName, role: insertRole })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, displayName, updatedAt: new Date() },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
