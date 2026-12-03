import { extractLead } from "../services/extraction.js";

const samples = [
  {
    source: "email",
    raw: "fwd: hi!! got your contact from a friend. we run a 40-person logistics startup called FreightPulse (freightpulse.com) and our ops team is drowning in manual whatsapp orders. can we hop on a call this week? need to fix this before Q1. - Neha, neha@freightpulse.com",
  },
  { source: "form", raw: "BUY CHEAP FOLLOWERS NOW CLICK HERE!!!" },
  { source: "dm", raw: "looking for help with a billing bug on our account, no email attached" },
];

for (const s of samples) {
  const r = await extractLead(s.raw, s.source);
  console.log(`\n--- source: ${s.source} | fallback: ${r.fallback}${r.error ? " | err: " + r.error : ""}`);
  console.log(JSON.stringify(r.extracted, null, 2));
}
process.exit(0);
