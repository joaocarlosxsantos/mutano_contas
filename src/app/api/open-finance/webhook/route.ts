import { after } from "next/server";
import { handlePluggyWebhook } from "@/server/open-finance/webhook";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  return handlePluggyWebhook(
    request,
    {
      webhookSecret: process.env.PLUGGY_WEBHOOK_SECRET,
      signingSecrets: [
        process.env.PLUGGY_WEBHOOK_SIGNING_SECRET,
        process.env.PLUGGY_WEBHOOK_SIGNING_SECRET_PREVIOUS,
      ],
      allowCallbackVerify: true,
    },
    { schedule: after },
  );
}
