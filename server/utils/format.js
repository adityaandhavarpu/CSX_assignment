/** Shape a persisted lead into the API response the spec defines for /api/ingest. */
export function toIngestResponse(lead) {
  return {
    lead_id: lead.id,
    status: lead.status,
    extracted: lead.extracted,
    enrichment: lead.enrichment,
    routing_reason: lead.routingReason,
  };
}

/** Fuller shape for the dashboard — includes raw text, audit trace, timestamps. */
export function toLeadDetail(lead) {
  return {
    lead_id: lead.id,
    external_id: lead.externalId,
    source: lead.source,
    raw_text: lead.rawText,
    status: lead.status,
    extracted: lead.extracted,
    enrichment: lead.enrichment,
    routing_reason: lead.routingReason,
    outbound_status: lead.outboundStatus,
    outbound_attempts: lead.outboundAttempts,
    trace: lead.trace,
    created_at: lead.createdAt,
    updated_at: lead.updatedAt,
  };
}
