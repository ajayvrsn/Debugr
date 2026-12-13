import bcrypt from 'bcrypt';
import { z } from 'zod';
import type { User } from '../../../shared/review.ts';
import type { Database } from '../../config/database.ts';
import { AppError } from '../../utils/errors.ts';

const email = z.email().max(255);
const password = z
  .string()
  .min(1)
  .max(72)
  .refine((value) => Buffer.byteLength(value) <= 72);
export const credentials = z.object({ email, password });
export const registration = credentials.extend({ name: z.string().trim().min(1).max(255) });
const dummyHash = '$2b$10$K7g5.pDvE/dkEnrrw5lqz.Hj3EaBN5.GkS4YQ0sdMdjhg6mGRBnXi';

export function uniqueViolation(error: unknown) {
  return !!error && typeof error === 'object' && 'code' in error && error.code === '23505';
}

export function createAccounts(db: Database) {
  return {
    async register(input: z.infer<typeof registration>) {
      try {
        const hash = await bcrypt.hash(input.password, 10);
        return (
          await db.query<User>(
            'INSERT INTO users (name, email, password) VALUES ($1, $2, $3) RETURNING id, name, email',
            [input.name, input.email, hash],
          )
        ).rows[0];
      } catch (error) {
        if (uniqueViolation(error)) throw new AppError(400, 'ACCOUNT_EXISTS', 'Email already exists.');
        throw error;
      }
    },
    async login(input: z.infer<typeof credentials>) {
      const {
        rows: [account],
      } = await db.query<User & { password: string | null }>(
        'SELECT id, name, email, password FROM users WHERE email = $1',
        [input.email],
      );
      const valid = await bcrypt.compare(input.password, account?.password ?? dummyHash);
      if (!account?.password || !valid)
        throw new AppError(400, 'INVALID_CREDENTIALS', 'Invalid credentials.');
      return { id: account.id, name: account.name, email: account.email };
    },
    async google(profile: { id: string; name: string; email: string }) {
      const {
        rows: [account],
      } = await db.query<User>('SELECT id, name, email FROM users WHERE google_id = $1', [profile.id]);
      if (account) return account;
      return (
        await db.query<User>(
          `
        INSERT INTO users (name, email, google_id) VALUES ($1, $2, $3)
        ON CONFLICT (google_id) DO UPDATE SET google_id = EXCLUDED.google_id
        RETURNING id, name, email
      `,
          [profile.name, profile.email, profile.id],
        )
      ).rows[0];
    },
  };
}
