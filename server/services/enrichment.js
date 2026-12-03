import dns from "dns/promises";
import net from "net";
import { domainFromEmail } from "./extraction.js";

// Common free / personal email providers — a lead from one of these is NOT a
// verified business contact, so it gets flagged (triage pushes it to review).
const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "outlook.com",
  "hotmail.com", "live.com", "msn.com", "aol.com", "icloud.com", "me.com",
  "mac.com", "protonmail.com", "proton.me", "gmx.com", "gmx.net", "mail.com",
  "yandex.com", "zoho.com", "pm.me", "hey.com",
]);

const userAgent = () => process.env.ENRICHMENT_USER_AGENT || "LeadTriageBot/1.0";
const httpTimeout = () => parseInt(process.env.HTTP_TIMEOUT_MS || "5000", 10);

// ---------- SSRF guard ----------

/** True if an IP is loopback / private / link-local / otherwise non-public. */
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    if (a === 0 || a === 127) return true;            // this-host / loopback
    if (a === 10) return true;                          // private
    if (a === 172 && b >= 16 && b <= 31) return true;   // private
    if (a === 192 && b === 168) return true;            // private
    if (a === 169 && b === 254) return true;            // link-local (cloud metadata)
    if (a === 100 && b >= 64 && b <= 127) return true;  // CGNAT
    return false;
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === "::1" || l === "::") return true;         // loopback / unspecified
    if (l.startsWith("fe80")) return true;              // link-local
    if (l.startsWith("fc") || l.startsWith("fd")) return true; // unique-local
    const mapped = l.match(/::ffff:(\d+\.\d+\.\d+\.\d+)/); // IPv4-mapped
    if (mapped) return isPrivateIp(mapped[1]);
    return false;
  }
  return true; // not a recognizable IP → treat as unsafe
}

/** Resolve a hostname and reject if it (or a literal IP) points anywhere private. */
async function assertPublicHost(hostname) {
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new Error("blocked: private/loopback IP");
    return;
  }
  const addrs = await dns.lookup(hostname, { all: true });
  if (!addrs.length) throw new Error("no DNS record");
  for (const a of addrs) {
    if (isPrivateIp(a.address)) throw new Error("blocked: resolves to private IP");
  }
}

/** Normalize an LLM-provided "domain" down to a bare hostname, or null if junk. */
function sanitizeHost(domain) {
  let h = String(domain || "").trim().toLowerCase();
  h = h.replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "");
  h = h.replace(/^\.+|\.+$/g, "");
  if (!h) return null;
  if (net.isIP(h)) return h;
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h)) return null;
  return h;
}

// ---------- DNS validation ----------

/** Email domain is valid if it has MX records (mail-capable) or at least resolves. */
async function hasValidDns(domain) {
  try {
    const mx = await dns.resolveMx(domain);
    if (mx && mx.length) return true;
  } catch { /* fall through */ }
  try {
    const a = await dns.lookup(domain);
    return !!a.address;
  } catch {
    return false;
  }
}

// ---------- Live website check ----------

async function checkWebsite(domain, errors) {
  const host = sanitizeHost(domain);
  if (!host) {
    if (domain) errors.push(`website: invalid domain "${domain}"`);
    else errors.push("website: no company domain to check");
    return { website_live: false, website_status_code: null, website_title: null };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), httpTimeout());
  try {
    let url = `https://${host}`;
    let res;
    // Follow redirects manually (max 4 hops) so we SSRF-check every hop's host.
    for (let hop = 0; hop < 4; hop++) {
      const u = new URL(url);
      if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("non-http scheme");
      await assertPublicHost(u.hostname);
      res = await fetch(url, {
        signal: controller.signal,
        redirect: "manual",
        headers: { "User-Agent": userAgent(), Accept: "text/html,*/*" },
      });
      const loc = res.headers.get("location");
      if ([301, 302, 303, 307, 308].includes(res.status) && loc) {
        url = new URL(loc, url).toString();
        continue;
      }
      break;
    }

    let title = null;
    const ct = res.headers.get("content-type") || "";
    if (/text\/html|xml/.test(ct)) {
      const html = (await res.text()).slice(0, 200000);
      const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      if (m) title = m[1].replace(/\s+/g, " ").trim().slice(0, 300) || null;
    }

    return {
      website_live: res.status >= 200 && res.status < 400,
      website_status_code: res.status,
      website_title: title,
    };
  } catch (e) {
    const reason = controller.signal.aborted ? "timeout" : e.message || String(e);
    errors.push(`website_check_failed: ${reason}`);
    return { website_live: false, website_status_code: null, website_title: null };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Orchestration ----------

/**
 * Enrich an extracted lead with live, real lookups. Never throws: any failure
 * is recorded in enrichment_errors and the pipeline continues.
 * @returns {Promise<object>} EnrichmentResult
 */
export async function enrichLead(extracted = {}) {
  const errors = [];
  const email = extracted.email || null;
  const companyDomain = extracted.company_domain || null;

  const emailDomain = domainFromEmail(email);
  const is_free_email = emailDomain ? FREE_EMAIL_DOMAINS.has(emailDomain) : false;

  // DNS validity checks the email domain (what "valid email domain" means);
  // falls back to the company domain if there's no email.
  const dnsTarget = emailDomain || companyDomain;

  // Website check uses the company domain — but a free-email provider domain
  // (e.g. the LLM echoing "gmail.com" from a personal address) is NOT a company
  // site and must never qualify a lead.
  const companyDomainIsFree =
    companyDomain && FREE_EMAIL_DOMAINS.has(companyDomain.toLowerCase());
  if (companyDomainIsFree) {
    errors.push(`website: ignored free-provider domain "${companyDomain}"`);
  }
  const websiteTarget =
    companyDomain && !companyDomainIsFree
      ? companyDomain
      : emailDomain && !is_free_email
      ? emailDomain
      : null;

  const [domain_valid, site] = await Promise.all([
    dnsTarget ? hasValidDns(dnsTarget).catch(() => false) : Promise.resolve(false),
    checkWebsite(websiteTarget, errors),
  ]);

  if (!dnsTarget) errors.push("dns: no domain to validate");

  return {
    domain_valid,
    is_free_email,
    website_live: site.website_live,
    website_status_code: site.website_status_code,
    website_title: site.website_title,
    enrichment_errors: errors,
  };
}

// Exported for unit testing the guard.
export { isPrivateIp, sanitizeHost };
