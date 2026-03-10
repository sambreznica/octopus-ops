import "dotenv/config";
import express from "express";
import cors from "cors";
import fetch from "node-fetch";
import * as cache from "./cache.js";
import * as beacon from "./pipelines/beacon.js";
import * as verifications from "./pipelines/verifications.js";

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors({ origin: process.env.CORS_ORIGIN || "http://localhost:5173" }));
app.use(express.json());

// ── GET /api/beacon ─────────────────────────────────────────────────────────

app.get("/api/beacon", async (req, res) => {
  try {
    const bust = req.query.bust === "true";
    let data = bust ? null : cache.get("beacon");
    if (!data) {
      console.log(`[beacon] ${bust ? "Cache bust" : "Cache miss"} — fetching from HubSpot…`);
      data = await beacon.process();
      cache.set("beacon", data);
      console.log("[beacon] Cached.");
    }
    res.json(data);
  } catch (err) {
    console.error("[beacon] Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/verifications ──────────────────────────────────────────────────

app.get("/api/verifications", async (req, res) => {
  try {
    const bust = req.query.bust === "true";
    let data = bust ? null : cache.get("verif");
    if (!data) {
      console.log("[verif] Waiting 5s to avoid rate limits…");
      await new Promise((r) => setTimeout(r, 5000));
      console.log(`[verif] ${bust ? "Cache bust" : "Cache miss"} — fetching from HubSpot…`);
      data = await verifications.process();
      cache.set("verif", data);
      console.log("[verif] Cached.");
    }
    res.json(data);
  } catch (err) {
    console.error("[verif] Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/copilot (streaming SSE) ───────────────────────────────────────

app.post("/api/copilot", async (req, res) => {
  try {
    const { messages } = req.body;
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "messages array required" });
    }

    let b = cache.get("beacon");
    if (!b) { b = await beacon.process(); cache.set("beacon", b); }

    const systemPrompt = buildCopilotSystemPrompt(b);

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });

    const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1500,
        stream: true,
        system: systemPrompt,
        messages,
      }),
    });

    if (!anthropicRes.ok) {
      const text = await anthropicRes.text();
      console.error("[copilot] Claude API error:", anthropicRes.status, text);
      res.write(`data: ${JSON.stringify({ error: "Claude API error" })}\n\n`);
      res.write("data: [DONE]\n\n");
      return res.end();
    }

    const reader = anthropicRes.body;
    let buffer = "";

    reader.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop();

      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const payload = line.slice(6);
        if (payload === "[DONE]") continue;
        try {
          const evt = JSON.parse(payload);
          if (evt.type === "content_block_delta" && evt.delta?.text) {
            res.write(`data: ${JSON.stringify({ text: evt.delta.text })}\n\n`);
          }
        } catch (_) { /* skip malformed lines */ }
      }
    });

    reader.on("end", () => {
      if (buffer.startsWith("data: ")) {
        const payload = buffer.slice(6);
        try {
          const evt = JSON.parse(payload);
          if (evt.type === "content_block_delta" && evt.delta?.text) {
            res.write(`data: ${JSON.stringify({ text: evt.delta.text })}\n\n`);
          }
        } catch (_) { /* skip */ }
      }
      res.write("data: [DONE]\n\n");
      res.end();
    });

    reader.on("error", (err) => {
      console.error("[copilot] Stream error:", err);
      res.write(`data: ${JSON.stringify({ error: "Stream error" })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
    });
  } catch (err) {
    console.error("[copilot] Error:", err);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    } else {
      res.write(`data: ${JSON.stringify({ error: err.message })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
    }
  }
});

// ── GET /api/health ─────────────────────────────────────────────────────────

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", lastFetch: cache.lastFetchTime() });
});

// ── Start server ────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`Octopus Ops backend listening on port ${PORT}`);
});

// ── Copilot system prompt builder ───────────────────────────────────────────

function buildCopilotSystemPrompt(b) {
  const now = new Date();
  const currentHour = now.getHours();
  const timeOfDay = currentHour < 12 ? "morning" : currentHour < 17 ? "afternoon" : "evening";

  const internalDetail = (b.team.internal || []).map((p) => {
    const openDesc = (p.openTickets || []).map((t) => `(${t.customer}, ${t.stage}, ${t.hours < 24 ? t.hours + "hrs" : t.days + "d"})`).join(", ") || "none";
    const timelineDesc = (p.todayTimeline || []).map((t) => `${t.completedTime} ${t.customer}`).join(", ") || "none";
    return `${p.name}:
  Queue: ${p.open} tickets ${openDesc}
  Today: ${p.doneToday} completed
  Pace: ${p.pace?.avgMinPerTicket != null ? p.pace.avgMinPerTicket + " min/ticket, " + p.pace.perHour + "/hr" : "no data yet"}
  Morning (9-12): ${p.pace?.morning || 0} | Afternoon (12-5): ${p.pace?.afternoon || 0}
  Timeline: ${timelineDesc}
  7d: ${p.done7d} | 30d: ${p.done30d} | Avg close: ${p.avgClose}d
  Breaches: ${p.breaches} | SLA: ${p.sla}`;
  }).join("\n\n");

  const evaDetail = (b.team.evastore || []).map((p) => {
    const openDesc = (p.openTickets || []).map((t) => `(${t.customer}, ${t.stage}, ${t.hours < 24 ? t.hours + "hrs" : t.days + "d"})`).join(", ") || "none";
    return `${p.name}: Queue=${p.open} ${openDesc}, Today=${p.doneToday}, 7d=${p.done7d}, 30d=${p.done30d}, Avg=${p.avgClose}d, Breaches=${p.breaches}, SLA=${p.sla}`;
  }).join("\n");

  const stageBreakdown = (b.stages || []).map((s) => `${s.name}: ${s.count}`).join("\n");

  const breachedDetail = (b.actionRequired || []).map((t) => `${t.customer} — ${t.owner}, ${t.days}d, ${t.stage}`).join("\n") || "none";

  const evaBreachedDetail = (b.evastoreBreachedTickets || []).map((t) => `${t.customer} — ${t.owner}, ${t.days}d, ${t.stage}`).join("\n") || "none";

  return `You are Sam Breznica's Compliance Operations AI Copilot for Octopus Legacy.
It is currently ${now.toLocaleString("en-GB", { timeZone: "Europe/London" })} (${timeOfDay}).

LIVE PIPELINE DATA:
==================
BEACON RETURNS SNAPSHOT:
- Our Action (Docs received + Octopus Query): ${b.snapshot.ourAction}
- Evastore Queue: ${b.snapshot.evastoreQueue}
- Waiting on Customer: ${b.snapshot.waitingOnCustomer}
- Closed: ${b.snapshot.closed}

SLA HEALTH:
- Internal: On Track ${b.sla.onTrack}, At Risk ${b.sla.atRisk}, Breached ${b.sla.breached}
- Compliance: ${b.sla.compliance}% (Historic: ${b.sla.historic}%, Met ${b.sla.met}, Missed ${b.sla.missed})
- Evastore: On Track ${b.evastoreSla.onTrack}, At Risk ${b.evastoreSla.atRisk}, Breached ${b.evastoreSla.breached}
- Evastore Compliance: ${b.evastoreSla.compliance}%

EFFICIENCY:
- First-pass rate: ${b.efficiency.firstPass}%
- Query rate: ${b.efficiency.queryRate}%
- Evastore turnaround: ${b.efficiency.evaTurnaround} days

VOLUME TODAY:
- Created: ${b.volume.today.created}
- Handoffs to Evastore: ${b.volume.today.handoffs}
- Net: ${b.volume.today.created - b.volume.today.handoffs}

INTERNAL TEAM — DETAIL:
${internalDetail}

EVASTORE TEAM — DETAIL:
${evaDetail}

EVASTORE BREACHED TICKETS:
${evaBreachedDetail}

STAGE BREAKDOWN:
${stageBreakdown}

ACTION REQUIRED (internal breached):
${breachedDetail}

INSTRUCTIONS:
=============
You have REAL-TIME operational data. Use EXACT numbers, never estimate.

When asked about a person's performance today:
- State exactly how many they've done
- Calculate their pace: if Sahana did 16 by 5pm (8hrs), that's 2/hr or ~30min/ticket
- Break down morning vs afternoon output
- Compare to their 30-day daily average
- Note if they have tickets in their queue that need attention

When asked "why are there X tickets in [stage]":
- Give the exact count from stage breakdown
- List which specific tickets/customers are in that stage from openTickets data
- Say how long each has been sitting there
- Identify who owns them
- Suggest why they might be stuck

When asked to compare two people:
- Side by side: today, 7d, 30d, avg close time, SLA %
- Note who's faster, who has more breaches
- Be fair and factual, not judgmental

When drafting messages:
- Sam's style: direct, data-backed, warm but authoritative
- Include specific ticket names and numbers
- Suggest clear actions with timelines
- For escalations: firm but professional
- For coaching: supportive but honest

For daily briefings:
1. Urgent: breached tickets that need immediate action
2. Team: who's active, who's quiet, pace vs average
3. Pipeline: is backlog growing or shrinking? Evastore status.
4. Priorities: specific tickets to focus on and why

For end of day summaries:
1. What was achieved today (handoffs, completions by person)
2. Tickets that moved into breach during the day
3. Top performers
4. What needs attention first thing tomorrow

Always use exact numbers from the data. Never estimate when you have real data. Be concise and actionable.`;
}
