/**
 * Regression test for the "LLM returns Markdown-fenced JSON" bug.
 *
 * Gemini sometimes wraps its reply in a ```json ... ``` fence despite being
 * told not to. Raw JSON.parse() throws on the backticks, which used to demote
 * a good lead to NEEDS_REVIEW (confidence 0). stripFences() removes the fence
 * before parsing. This test proves:
 *   1) the raw fenced reply really does break JSON.parse, and
 *   2) stripFences() lets the real schema parse it correctly, and
 *   3) already-clean JSON still works (fix doesn't corrupt the happy path).
 *
 * Deterministic — no network, no API key needed. Run: node scripts/test-fence.js
 */
import assert from "assert";
import { stripFences, ExtractedSchema } from "../services/extraction.js";

let passed = 0;
const ok = (label) => { console.log("  ✓", label); passed++; };

// A realistic Gemini reply, fenced:
const fenced = '```json\n{"intent":"SALES","email":"rohan@acme.io","confidence_score":0.9}\n```';

// 1) The raw reply must break JSON.parse (this is the bug).
assert.throws(() => JSON.parse(fenced), "raw fenced reply should throw");
ok("raw fenced reply throws on JSON.parse (reproduces the bug)");

// 2) stripFences + schema recovers the lead.
const parsed = ExtractedSchema.parse(JSON.parse(stripFences(fenced)));
assert.strictEqual(parsed.intent, "SALES");
assert.strictEqual(parsed.confidence_score, 0.9);
ok("stripFences recovers a valid SALES lead (confidence 0.9)");

// 3) Fence variants are all handled.
for (const v of [
  '```\n{"intent":"PARTNERSHIP"}\n```',          // plain fence, no "json"
  '   ```json\n{"intent":"SUPPORT"}\n```   ',     // surrounding whitespace
  '```JSON\n{"intent":"SPAM"}\n```',              // uppercase language tag
]) {
  const o = ExtractedSchema.parse(JSON.parse(stripFences(v)));
  assert.ok(o.intent, "variant should parse: " + JSON.stringify(v));
}
ok("plain / whitespace / uppercase fence variants all parse");

// 4) Clean JSON (no fence) is unchanged — the fix is safe on the happy path.
const clean = '{"intent":"SALES","confidence_score":0.5}';
const o2 = ExtractedSchema.parse(JSON.parse(stripFences(clean)));
assert.strictEqual(o2.intent, "SALES");
ok("unfenced JSON still parses correctly (no regression)");

console.log(`\nAll ${passed} assertions passed ✅`);
