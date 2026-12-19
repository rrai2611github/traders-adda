const scheduledResearchAlertRequests = new WeakSet<Request>();

export function createScheduledResearchAlertRequest(): Request {
  const request = new Request("http://internal.local/api/market/screen");
  scheduledResearchAlertRequests.add(request);
  return request;
}

export function isScheduledResearchAlertRequest(request: Request | undefined): boolean {
  return request !== undefined && scheduledResearchAlertRequests.has(request);
}
