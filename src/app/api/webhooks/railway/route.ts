import { timingSafeEqual } from "node:crypto";
import { enqueueDeploymentUpdate } from "@/lib/deploymentUpdateQueue";
import {
  isSuccessfulDeploymentEvent,
  matchesDeploymentTarget,
  parseRailwayDeploymentEvent,
} from "@/lib/deploymentUpdateFormat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };
const MAX_BODY_BYTES = 64 * 1024;

function validSecret(received: string | null, expected: string): boolean {
  if (!received) return false;
  const actualBytes = Buffer.from(received);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

export async function POST(request: Request) {
  const expectedSecret = process.env.RAILWAY_WEBHOOK_SECRET?.trim();
  if (!expectedSecret) {
    return Response.json({ error: "Railway webhook is not configured." }, { status: 503, headers: noStore });
  }
  if (!validSecret(request.headers.get("x-railway-webhook-secret"), expectedSecret)) {
    return Response.json({ error: "Unauthorized." }, { status: 401, headers: noStore });
  }
  if (process.env.RAILWAY_ENVIRONMENT_NAME?.trim().toLowerCase() !== "production") {
    return Response.json({ accepted: true, ignored: true }, { status: 202, headers: noStore });
  }

  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
    return Response.json({ error: "Webhook payload is too large." }, { status: 413, headers: noStore });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Webhook payload must be valid JSON." }, { status: 400, headers: noStore });
  }

  const event = parseRailwayDeploymentEvent(payload);
  if (!event) {
    return Response.json({ error: "Webhook payload is missing deployment details." }, { status: 400, headers: noStore });
  }
  if (!isSuccessfulDeploymentEvent(event)) {
    return Response.json({ accepted: true, ignored: true }, { status: 202, headers: noStore });
  }

  const target = {
    projectId: process.env.RAILWAY_PROJECT_ID ?? "",
    environmentId: process.env.RAILWAY_ENVIRONMENT_ID ?? "",
    serviceId: process.env.RAILWAY_SERVICE_ID ?? "",
    deploymentId: process.env.RAILWAY_DEPLOYMENT_ID ?? "",
  };
  if (Object.values(target).some((value) => !value)) {
    return Response.json({ error: "Railway deployment identity is not configured." }, { status: 503, headers: noStore });
  }
  if (!matchesDeploymentTarget(event, target)) {
    return Response.json({ accepted: true, ignored: true }, { status: 202, headers: noStore });
  }

  try {
    const queued = await enqueueDeploymentUpdate({
      deploymentId: event.deploymentId,
      projectId: event.projectId,
      environmentId: event.environmentId,
      serviceId: event.serviceId,
      commitSha: event.commitSha,
      commitMessage: event.commitMessage,
    });
    return Response.json({ accepted: true, duplicate: !queued }, { status: 202, headers: noStore });
  } catch (error) {
    console.error("[product-updates] Railway deployment event could not be queued:", error instanceof Error ? error.message : error);
    return Response.json({ error: "Deployment update could not be queued." }, { status: 503, headers: noStore });
  }
}
