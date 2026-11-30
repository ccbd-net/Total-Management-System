import { eq } from 'drizzle-orm';
import { sqlDb } from './index.ts';
import { users } from './schema.ts';

export async function getSqlUsers() {
  try {
    return await sqlDb.select().from(users);
  } catch (error) {
    console.error('Database query failed (getSqlUsers):', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getOrCreateFirebaseUser(uid: string, email: string, name?: string) {
  try {
    const cleanEmail = email.trim().toLowerCase();
    const existingByEmail = await sqlDb
      .select()
      .from(users)
      .where(eq(users.email, cleanEmail));

    if (existingByEmail.length > 0 && !existingByEmail[0].uid) {
      const linked = await sqlDb
        .update(users)
        .set({ uid })
        .where(eq(users.id, existingByEmail[0].id))
        .returning();
      return linked[0];
    }

    const result = await sqlDb
      .insert(users)
      .values({
        id: `usr-fb-${uid.slice(0, 12)}`,
        uid,
        loginId: cleanEmail,
        email: cleanEmail,
        name: name?.trim() || cleanEmail.split('@')[0] || 'User',
        role: 'booking_point',
        phone: '',
        status: 'active',
        pinHash: '',
        pinSalt: '',
        createdAt: new Date().toISOString(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: cleanEmail,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database upsert failed (getOrCreateFirebaseUser):', error);
    throw new Error('Database user synchronization failed. Please try again later.', {
      cause: error,
    });
  }
}
