import { enrichLead, isPrivateIp, sanitizeHost } from "../services/enrichment.js";

const cases = [
  { label: "real business domain", extracted: { email: "hi@google.com", company_domain: "google.com" } },
  { label: "free email (gmail)", extracted: { email: "doc.rahul99@gmail.com", company_domain: null } },
  { label: "dead domain", extracted: { email: "a@thisdomaindoesnotexist123456.io", company_domain: "thisdomaindoesnotexist123456.io" } },
  { label: "SSRF: localhost", extracted: { email: null, company_domain: "localhost" } },
  { label: "SSRF: cloud metadata IP", extracted: { email: null, company_domain: "169.254.169.254" } },
  { label: "no domain at all", extracted: { email: null, company_domain: null } },
];

for (const c of cases) {
  const r = await enrichLead(c.extracted);
  console.log(`\n--- ${c.label}`);
  console.log(JSON.stringify(r));
}

console.log("\n=== SSRF guard unit checks ===");
for (const ip of ["127.0.0.1", "10.0.0.5", "169.254.169.254", "192.168.1.1", "8.8.8.8", "::1"]) {
  console.log(`${ip} -> private: ${isPrivateIp(ip)}`);
}
console.log("sanitizeHost('https://Acme.com/path?x=1') ->", sanitizeHost("https://Acme.com/path?x=1"));
process.exit(0);
