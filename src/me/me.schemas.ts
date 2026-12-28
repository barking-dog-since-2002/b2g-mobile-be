import { z } from 'zod';

export const meSchema = z.object({
  id: z.string().describe('Clerk user ID'),
  email: z.string().describe('Verified primary email, lowercase'),
  role: z.enum(['student', 'staff']),
});
export type Me = z.infer<typeof meSchema>;
