import prisma from "../config/prisma.js";
import { runPipeline } from "../services/pipeline.js";

const input = {
  source: "email",
  raw_text:
    "Hi, I'm Aarav from Northstar Robotics (northstar.ai). Need a custom workflow integration by next month, budget $12k. Reach me at aarav@northstar.ai",
};

const r1 = await runPipeline(input);
console.log("1st submit:", r1.duplicate ? "DUPLICATE" : "NEW", "| id:", r1.lead.id, "| status:", r1.lead.status);
console.log("  routing_reason:", r1.lead.routingReason);
console.log("  trace:", r1.lead.trace.map((t) => t.step).join(" -> "));
console.log("  extracted:", JSON.stringify(r1.lead.extracted));
console.log("  enrichment:", JSON.stringify(r1.lead.enrichment));

const r2 = await runPipeline(input);
console.log(
  "\n2nd submit (identical text):",
  r2.duplicate ? "DUPLICATE ✓ (dedup works)" : "NEW ✗ (dedup FAILED)",
  "| id:",
  r2.lead.id
);
console.log("  same row as 1st?", r1.lead.id === r2.lead.id);

// Clean up the test row(s) so we don't pollute the DB.
const del = await prisma.lead.deleteMany({ where: { dedupHash: r1.lead.dedupHash } });
console.log("\ncleaned up test rows:", del.count);

await prisma.$disconnect();
process.exit(0);
