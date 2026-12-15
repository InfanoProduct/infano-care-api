// Pino's free-form object arguments can contain entire vendor responses and
// error objects. Keep only numeric diagnostics and opaque audit references.
export function logMetadata(fields: Record<string, unknown>) {
  const safe: Record<string, number | string> = {};
  for (const key of ['status', 'statusCode', 'attempt', 'durationMs', 'count', 'size']) {
    const value = fields[key];
    if (typeof value === 'number' && Number.isFinite(value)) safe[key] = value;
  }
  for (const key of ['requestId', 'userId', 'orderId']) {
    const value = fields[key];
    if (typeof value === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value)) {
      safe[key] = value;
    }
  }
  if (fields.auditEvent==="family-access") {
    safe.auditEvent = fields.auditEvent;
    for (const key of ["actorReference","subjectReference"]) {
      const value = fields[key];
      if (typeof value==="string" && /^[a-f0-9]{64}$/.test(value)) safe[key]=value;
    }
    if (["learner-content","parent-family","learner-unlock"].some(p=>p===fields.auditPurpose)) {
      safe.auditPurpose=String(fields.auditPurpose);
    }
    if (["allowed","denied","error"].some(p=>p===fields.auditOutcome)) safe.auditOutcome=String(fields.auditOutcome);
  }
  return safe;
}
