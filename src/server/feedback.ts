import { z } from "zod";

export const DEFAULT_GITHUB_FEEDBACK_REPO = "joaocarlosxsantos/mutano_contas";
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export const FEEDBACK_TYPES = ["bug", "enhancement", "other"] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

export const feedbackSchema = z
  .object({
    type: z.enum(FEEDBACK_TYPES),
    title: z.string().trim().min(5).max(120),
    description: z.string().trim().min(10).max(2000),
    pagePath: z.string().trim().max(200).optional(),
  })
  .strict();

export type FeedbackInput = z.infer<typeof feedbackSchema>;

export type FeedbackResult =
  | { mode: "created"; issueNumber: number; issueUrl: string }
  | { mode: "url"; issueUrl: string };

const TYPE_LABELS: Record<FeedbackType, string[]> = {
  bug: ["bug"],
  enhancement: ["enhancement"],
  other: ["feedback"],
};

const TYPE_HEADINGS: Record<FeedbackType, string> = {
  bug: "Relatório de bug",
  enhancement: "Sugestão / melhoria",
  other: "Outro feedback",
};

/** Normaliza pagePath para texto/caminho relativo sem URL completa, query string, hash ou caracteres de controle. */
export function sanitizePagePath(pagePath?: string): string | undefined {
  if (!pagePath) return undefined;
  const withoutControls = pagePath.replace(/[\u0000-\u001F\u007F]/g, "").trim();
  if (!withoutControls || /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(withoutControls)) {
    return undefined;
  }
  const cleaned = withoutControls.split(/[?#]/)[0]?.trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, 200);
}

export function resolveFeedbackRepo(envRepo = process.env.GITHUB_FEEDBACK_REPO): string {
  const candidate = envRepo?.trim();
  if (!candidate) return DEFAULT_GITHUB_FEEDBACK_REPO;
  if (!REPO_PATTERN.test(candidate)) {
    throw new Error("invalid_feedback_repo");
  }
  return candidate;
}

export function buildIssueTitle(input: FeedbackInput): string {
  const prefix = input.type === "bug" ? "[Bug] " : input.type === "enhancement" ? "[Melhoria] " : "[Feedback] ";
  const cleanTitle = input.title.replace(/[\r\n]+/g, " ").trim();
  return `${prefix}${cleanTitle}`;
}

export function buildIssueBody(input: FeedbackInput): string {
  const safePath = sanitizePagePath(input.pagePath);
  const lines = [
    `### ${TYPE_HEADINGS[input.type]}`,
    "",
    input.description.trim(),
  ];
  if (safePath) {
    lines.push("", `**Página:** \`${safePath}\``);
  }
  lines.push("", "---", "_Enviado pelo painel de feedback do Mutano Contas (sem dados pessoais ou financeiros)._");
  return lines.join("\n");
}

export function buildPrefilledIssueUrl(repo: string, input: FeedbackInput): string {
  const params = new URLSearchParams({
    title: buildIssueTitle(input),
    body: buildIssueBody(input),
    labels: TYPE_LABELS[input.type].join(","),
  });
  return `https://github.com/${repo}/issues/new?${params.toString()}`;
}

export async function submitFeedback(input: FeedbackInput): Promise<FeedbackResult> {
  const parsed = feedbackSchema.parse(input);
  const repo = resolveFeedbackRepo();
  const token = process.env.GITHUB_FEEDBACK_TOKEN?.trim();

  if (!token) {
    return {
      mode: "url",
      issueUrl: buildPrefilledIssueUrl(repo, parsed),
    };
  }

  const response = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "mutano-contas-feedback",
    },
    body: JSON.stringify({
      title: buildIssueTitle(parsed),
      body: buildIssueBody(parsed),
      labels: TYPE_LABELS[parsed.type],
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`github_api_error_${response.status}`);
  }

  const data = (await response.json()) as { number?: unknown; html_url?: unknown };
  if (typeof data.number !== "number" || typeof data.html_url !== "string" || !data.html_url.startsWith("https://github.com/")) {
    throw new Error("github_invalid_response");
  }

  return {
    mode: "created",
    issueNumber: data.number,
    issueUrl: data.html_url,
  };
}
