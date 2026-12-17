import { redirect } from "next/navigation";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { clearFailures, isRateLimited, recordFailure } from "@/lib/rate-limit";
import { touchUserLastAccess } from "@/server/user-activity";

// Hash fictício: e-mail inexistente também paga o custo do bcrypt (sem pista por tempo de resposta).
const DUMMY_HASH = bcrypt.hashSync("senha-inexistente", 10);

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

export function isSessionVersionValid(tokenVersion: unknown, dbVersion: unknown): boolean {
  if (typeof dbVersion !== "number" || !Number.isInteger(dbVersion)) return false;
  const normalizedTokenVersion =
    typeof tokenVersion === "number" && Number.isInteger(tokenVersion) ? tokenVersion : 1;
  return normalizedTokenVersion === dbVersion;
}

export async function revokeUserSessions(userId: string): Promise<void> {
  await db
    .update(users)
    .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, userId));
}

export async function resolveJwtToken<T extends Record<string, unknown>>({
  token,
  user,
}: {
  token: T;
  user?: { id?: string; sessionVersion?: number } | null;
}): Promise<T | null> {
  if (user?.id) {
    (token as Record<string, unknown>).uid = user.id;
    (token as Record<string, unknown>).sv = user.sessionVersion ?? 1;
    return token;
  }

  const uid = (token as Record<string, unknown>).uid;
  if (typeof uid !== "string" || !uid) {
    return null;
  }

  const allowMockFallback = process.env.NODE_ENV === "test" || !process.env.DATABASE_URL;
  if (typeof db?.select !== "function") {
    return allowMockFallback ? token : null;
  }

  try {
    const rows = await db
      .select({ sessionVersion: users.sessionVersion })
      .from(users)
      .where(eq(users.id, uid))
      .limit(1);
    if (Array.isArray(rows)) {
      const row = rows[0];
      if (!row || !isSessionVersionValid((token as Record<string, unknown>).sv, row.sessionVersion)) {
        return null;
      }
      return token;
    }
    return allowMockFallback ? token : null;
  } catch {
    return allowMockFallback ? token : null;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 30 },
  pages: { signIn: "/login" },
  trustHost: true,
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "E-mail", type: "email" },
        password: { label: "Senha", type: "password" },
      },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;

        // Vale também para chamadas diretas a /api/auth, não só para a action de login.
        const key = `login:${parsed.data.email.toLowerCase()}`;
        if (!isRateLimited(key).allowed) return null;

        const [user] = await db
          .select()
          .from(users)
          .where(eq(users.email, parsed.data.email.toLowerCase()))
          .limit(1);
        const ok = await bcrypt.compare(parsed.data.password, user?.passwordHash ?? DUMMY_HASH);
        if (!user || !ok) {
          recordFailure(key);
          return null;
        }
        clearFailures(key);

        // Best-effort: registra último login sem bloquear autenticação se coluna/mock não existir.
        try {
          await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
        } catch {
          // Ignora falha não-crítica de telemetria de último login.
        }

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          sessionVersion: user.sessionVersion ?? 1,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      return resolveJwtToken({
        token: token as Record<string, unknown>,
        user: user as { id?: string; sessionVersion?: number } | undefined,
      });
    },
    async session({ session, token }) {
      if (!token?.uid) return null as never;
      if (session.user) {
        (session.user as { id?: string }).id = token.uid as string;
      }
      return session;
    },
  },
});

/**
 * Id do usuário logado. Usar dentro de Server Components e Server Actions.
 *
 * Sem sessão, manda para o login: quem chega aqui sem cookie válido é um
 * visitante, não uma falha do sistema.
 */
export async function requireUserId(): Promise<string> {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) redirect("/login");
  await touchUserLastAccess(id);
  return id;
}
