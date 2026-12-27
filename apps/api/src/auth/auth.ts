import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@gridbase/shared';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { RateLimiter } from '../common/rate-limiter.js';
import type { Env } from '../config/env.js';
import type { PrismaService } from '../database/prisma.service.js';
import { sendResetLink } from './reset-link.js';

const FIVE_PER_MINUTE = { window: 60, max: 5 };
const HOUR = 60 * 60;
/** Keeps others from filling someone's inbox. */
const RESET_LINKS_PER_HOUR = 3;

export function createAuth(prisma: PrismaService, env: Env) {
  const resetLinks = new RateLimiter();
  return betterAuth({
    appName: 'Gridbase',
    // The web app forwards /api here, so auth lives on the web origin.
    baseURL: env.WEB_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    database: prismaAdapter(prisma, { provider: 'postgresql', transaction: true }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: !env.ALLOW_SIGN_UP,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      // With this off, sign-up answers the same way whether or not the email is taken.
      autoSignIn: false,
      resetPasswordTokenExpiresIn: HOUR,
      sendResetPassword: env.passwordReset
        ? async ({ user, token }) => {
            const { count } = resetLinks.hit(user.id, HOUR * 1000);
            if (count <= RESET_LINKS_PER_HOUR) await sendResetLink(env, user.email, token);
          }
        : undefined,
      // Whoever knew the old password is out.
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => {
        // Other links that were sent to the same person.
        await prisma.verification.deleteMany({ where: { value: user.id } });
      },
    },
    // Someone who can read the database cannot use the links in it.
    verification: { storeIdentifier: 'hashed' },
    rateLimit: {
      enabled: true,
      // Survives restarts, so restarting the server does not reset the limits.
      storage: 'database',
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': FIVE_PER_MINUTE,
        '/sign-up/email': FIVE_PER_MINUTE,
      },
    },
    advanced: {
      // The answer does not wait for the email, or it would show whether there is an account.
      backgroundTasks: { handler: (task) => void task },
      ipAddress: { trustedProxies: env.TRUSTED_PROXIES },
      // Better Auth turns these off when NODE_ENV is "test"; keep them on so tests cover them.
      disableOriginCheck: false,
      disableCSRFCheck: false,
    },
    telemetry: { enabled: false },
  });
}
