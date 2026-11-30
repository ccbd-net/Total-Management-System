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
