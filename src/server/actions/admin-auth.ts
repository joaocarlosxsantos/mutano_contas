"use server";

import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { adminUsers } from "@/db/schema";
import {
  clearAdminSessionCookie,
  getAdminSession,
  requireAdminSession,
  setAdminSessionCookie,
} from "@/server/admin/auth";
import {
  clearSharedFailures,
  isSharedRateLimited,
  recordSharedFailure,
} from "@/server/rate-limit";

export type AdminFormState = { error?: string };

const DUMMY_HASH = bcrypt.hashSync("admin-dummy-timing-guard", 10);
const RATE_WINDOW_MS = 15 * 60_000;

const adminLoginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1, "Informe o usuário.").max(64, "Usuário inválido."),
  password: z.string().min(1, "Informe a senha.").max(128, "Senha muito longa."),
});

const adminChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Informe a senha atual.").max(128),
    newPassword: z
      .string()
      .min(8, "A nova senha deve ter pelo menos 8 caracteres.")
      .max(128, "A nova senha não pode exceder 128 caracteres."),
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "A confirmação não confere com a nova senha.",
    path: ["confirmPassword"],
  })
  .refine((d) => d.newPassword !== d.currentPassword, {
    message: "A nova senha deve ser diferente da senha atual.",
    path: ["newPassword"],
  })
  .refine((d) => d.newPassword.trim().toLowerCase() !== "admin", {
    message: "Escolha uma senha mais segura que 'admin'.",
    path: ["newPassword"],
  });

async function getClientIp(): Promise<string> {
  try {
    const headerList = await headers();
    const vercelIp = headerList.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
    if (vercelIp) return vercelIp;

    const realIp = headerList.get("x-real-ip")?.trim();
    if (realIp) return realIp;

    const forwarded = headerList.get("x-forwarded-for");
    if (forwarded) {
      const parts = forwarded
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const last = parts[parts.length - 1];
      if (last) return last;
    }
  } catch {
    // Fora de requisição HTTP (ex.: testes)
  }
  return "127.0.0.1";
}

function hashClientIp(ip: string): string {
  return crypto.createHash("sha256").update(ip, "utf8").digest("hex").slice(0, 16);
}

export async function adminLoginAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const parsed = adminLoginSchema.safeParse({
    username: formData.get("username"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Preencha usuário e senha." };
  }

  const { username, password } = parsed.data;
  const userRateKey = `dashadmin:login:${username}`;
  const ipHash = hashClientIp(await getClientIp());
  const ipRateKey = `dashadmin:login:ip:${ipHash}`;

  const [userLimit, ipLimit] = await Promise.all([
    isSharedRateLimited(userRateKey, 5),
    isSharedRateLimited(ipRateKey, 20),
  ]);

  if (!userLimit.allowed) {
    const mins = userLimit.retryAfterSeconds ? Math.ceil(userLimit.retryAfterSeconds / 60) : 15;
    return { error: `Muitas tentativas para este usuário. Tente novamente em ${mins} minuto(s).` };
  }
  if (!ipLimit.allowed) {
    const mins = ipLimit.retryAfterSeconds ? Math.ceil(ipLimit.retryAfterSeconds / 60) : 15;
    return { error: `Muitas tentativas a partir desta rede. Tente novamente em ${mins} minuto(s).` };
  }

  const [admin] = await db
    .select({
      id: adminUsers.id,
      passwordHash: adminUsers.passwordHash,
      mustChangePassword: adminUsers.mustChangePassword,
      sessionVersion: adminUsers.sessionVersion,
      active: adminUsers.active,
    })
    .from(adminUsers)
    .where(eq(adminUsers.username, username))
    .limit(1);

  const ok = await bcrypt.compare(password, admin?.passwordHash ?? DUMMY_HASH);
  if (!admin || !admin.active || !ok) {
    await Promise.all([
      recordSharedFailure(userRateKey, RATE_WINDOW_MS),
      recordSharedFailure(ipRateKey, RATE_WINDOW_MS),
    ]);
    return { error: "Usuário ou senha incorretos." };
  }

  await clearSharedFailures(userRateKey);
  await db
    .update(adminUsers)
    .set({ lastLoginAt: new Date(), updatedAt: new Date() })
    .where(eq(adminUsers.id, admin.id));

  await setAdminSessionCookie(admin.id, admin.sessionVersion);

  redirect(admin.mustChangePassword ? "/dashadmin/trocar-senha" : "/dashadmin");
}

export async function adminChangePasswordAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const session = await requireAdminSession({ allowPasswordChangeOnly: true });

  const parsed = adminChangePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Confira os campos de senha." };
  }

  const [admin] = await db
    .select({
      id: adminUsers.id,
      passwordHash: adminUsers.passwordHash,
      sessionVersion: adminUsers.sessionVersion,
      active: adminUsers.active,
    })
    .from(adminUsers)
    .where(eq(adminUsers.id, session.id))
    .limit(1);

  if (!admin || !admin.active) {
    redirect("/dashadmin/login");
  }

  const currentValid = await bcrypt.compare(parsed.data.currentPassword, admin.passwordHash);
  if (!currentValid) {
    return { error: "Senha atual incorreta." };
  }

  const newHash = await bcrypt.hash(parsed.data.newPassword, 10);
  const nextVersion = admin.sessionVersion + 1;

  await db
    .update(adminUsers)
    .set({
      passwordHash: newHash,
      mustChangePassword: false,
      sessionVersion: nextVersion,
      updatedAt: new Date(),
    })
    .where(eq(adminUsers.id, admin.id));

  await setAdminSessionCookie(admin.id, nextVersion);
  redirect("/dashadmin");
}

export async function adminLogoutAction(): Promise<void> {
  const session = await getAdminSession();
  if (session) {
    await db
      .update(adminUsers)
      .set({ sessionVersion: session.sessionVersion + 1, updatedAt: new Date() })
      .where(eq(adminUsers.id, session.id));
  }
  await clearAdminSessionCookie();
  redirect("/dashadmin/login");
}
