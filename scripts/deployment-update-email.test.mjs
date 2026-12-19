import test from "node:test";
import assert from "node:assert/strict";
import {
  deploymentUpdateEmail,
  isSuccessfulDeploymentEvent,
  matchesDeploymentTarget,
  parseRailwayDeploymentEvent,
} from "../src/lib/deploymentUpdateFormat.ts";

const target = {
  deploymentId: "deployment-1",
  projectId: "project-1",
  environmentId: "environment-1",
  serviceId: "service-1",
};

function payload(overrides = {}) {
  return {
    type: "Deployment.active",
    details: {
      id: target.deploymentId,
      status: "SUCCESS",
      commitHash: "abc123",
      commitMessage: "Improve watchlist alerts",
      ...overrides.details,
    },
    resource: {
      project: { id: target.projectId },
      environment: { id: target.environmentId, isEphemeral: false },
      service: { id: target.serviceId },
      deployment: { id: target.deploymentId },
    },
    ...overrides,
  };
}

test("parses and matches only the current production deployment", () => {
  const event = parseRailwayDeploymentEvent(payload());
  assert.ok(event);
  assert.equal(isSuccessfulDeploymentEvent(event), true);
  assert.equal(matchesDeploymentTarget(event, target), true);
  assert.equal(matchesDeploymentTarget(event, { ...target, deploymentId: "older-deployment" }), false);
  assert.equal(matchesDeploymentTarget({ ...event, environmentIsEphemeral: true }, target), false);
  assert.equal(matchesDeploymentTarget({ ...event, environmentIsEphemeral: null }, target), false);
  assert.equal(isSuccessfulDeploymentEvent({ type: "Service.updated", status: "SUCCESS" }), false);
});

test("does not announce failed deployments even if their payload status is inconsistent", () => {
  const event = parseRailwayDeploymentEvent(payload({
    type: "Deployment.failed",
    details: { status: "SUCCESS" },
  }));
  assert.ok(event);
  assert.equal(isSuccessfulDeploymentEvent(event), false);
});

test("renders a safe email summary and a generic message when there is no commit message", () => {
  const email = deploymentUpdateEmail("  Added <script>alert('x')</script>\nNew tools  ", "https://traderspro.trade");
  assert.match(email.subject, /^Traders Adda update:/);
  assert.match(email.html, /&lt;script&gt;/);
  assert.doesNotMatch(email.html, /<script>/);
  assert.match(email.text, /Open Traders Adda: https:\/\/traderspro\.trade/);

  const generic = deploymentUpdateEmail("", "https://traderspro.trade");
  assert.equal(generic.subject, "A new Traders Adda update is available");
  assert.doesNotMatch(generic.html, /Update:/);
});
