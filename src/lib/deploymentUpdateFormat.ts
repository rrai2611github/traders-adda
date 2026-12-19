export interface RailwayDeploymentEvent {
  type: string;
  status: string;
  deploymentId: string;
  projectId: string;
  environmentId: string;
  environmentIsEphemeral: boolean | null;
  serviceId: string;
  commitSha: string;
  commitMessage: string;
}

export interface DeploymentTarget {
  deploymentId: string;
  projectId: string;
  environmentId: string;
  serviceId: string;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function parseRailwayDeploymentEvent(value: unknown): RailwayDeploymentEvent | null {
  const root = record(value);
  const details = record(root?.details);
  const resource = record(root?.resource);
  const project = record(resource?.project);
  const environment = record(resource?.environment);
  const service = record(resource?.service);
  const deployment = record(resource?.deployment);
  const deploymentId = stringValue(deployment?.id) || stringValue(details?.id);
  if (!root || !details || !project || !environment || !service || !deployment || !deploymentId) return null;

  return {
    type: stringValue(root.type),
    status: stringValue(details.status),
    deploymentId,
    projectId: stringValue(project.id),
    environmentId: stringValue(environment.id),
    environmentIsEphemeral: typeof environment.isEphemeral === "boolean" ? environment.isEphemeral : null,
    serviceId: stringValue(service.id),
    commitSha: stringValue(details.commitHash),
    commitMessage: stringValue(details.commitMessage),
  };
}

export function isSuccessfulDeploymentEvent(event: Pick<RailwayDeploymentEvent, "type" | "status">): boolean {
  const type = event.type.toLowerCase();
  if (!type.startsWith("deployment.") || /(failed|crashed|removed|aborted)/.test(type)) return false;
  return ["deployment.active", "deployment.success", "deployment.succeeded", "deployment.deployed"].includes(type)
    || ["active", "success", "succeeded"].includes(event.status.toLowerCase());
}

export function matchesDeploymentTarget(event: RailwayDeploymentEvent, target: DeploymentTarget): boolean {
  return event.environmentIsEphemeral === false
    && event.deploymentId === target.deploymentId
    && event.projectId === target.projectId
    && event.environmentId === target.environmentId
    && event.serviceId === target.serviceId;
}

export function deploymentUpdateEmail(commitMessage: string, appUrl: string): { subject: string; html: string; text: string } {
  const summary = commitMessage
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
  const subject = summary
    ? `Traders Adda update: ${summary.slice(0, 76)}`
    : "A new Traders Adda update is available";
  const safeSummary = summary ? `<p style="margin:16px 0;color:#334155"><b>Update:</b> ${escapeHtml(summary)}</p>` : "";
  const safeUrl = escapeHtml(appUrl);
  return {
    subject,
    html: `<div style="max-width:600px;margin:0 auto;padding:24px;font:15px/1.6 Arial,sans-serif;color:#0f172a"><div style="height:4px;background:#22c55e"></div><h1 style="font-size:22px">Traders Adda has been updated</h1><p>A new version of Traders Adda is now available.</p>${safeSummary}<p><a href="${safeUrl}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#0b1526;color:#fff;text-decoration:none;font-weight:bold">Open Traders Adda</a></p><p style="margin-top:24px;color:#64748b;font-size:12px">You are receiving this notice because your Traders Adda account has a verified email address. This is an automated product update notification, not investment advice.</p></div>`,
    text: [
      "Traders Adda has been updated.",
      "A new version of Traders Adda is now available.",
      summary ? `Update: ${summary}` : "",
      `Open Traders Adda: ${appUrl}`,
      "You are receiving this notice because your Traders Adda account has a verified email address. This is an automated product update notification, not investment advice.",
    ].filter(Boolean).join("\n\n"),
  };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character]!);
}
