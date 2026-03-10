import fetch from "node-fetch";

const BASE = "https://api.hubapi.com";
const token = () => process.env.HUBSPOT_TOKEN;

function headers() {
  return {
    Authorization: `Bearer ${token()}`,
    "Content-Type": "application/json",
  };
}

// ── Retry wrapper for HubSpot rate limits (429) ─────────────────────────────

async function fetchWithRetry(url, options, maxRetries = 3) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(url, options);
    if (res.status === 429) {
      if (attempt === maxRetries) {
        throw new Error("HubSpot rate limit exceeded after retries");
      }
      const waitMs = (attempt + 1) * 2000;
      console.log(`[hubspot] Rate limited, retrying in ${waitMs}ms (attempt ${attempt + 1})`);
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }
    return res;
  }
  throw new Error("HubSpot rate limit exceeded after retries");
}

// ── Search all tickets in a pipeline (paginated, date-windowed) ──────────────

export async function fetchAllTickets(pipelineId) {
  const ids = [];
  let after = undefined;

  const filters = [
    { propertyName: "hs_pipeline", operator: "EQ", value: String(pipelineId) },
  ];

  while (ids.length < 10000) {
    const body = {
      limit: 100,
      properties: ["hs_object_id"],
      filterGroups: [{ filters }],
      sorts: [{ propertyName: "createdate", direction: "ASCENDING" }],
    };
    if (after) body.after = after;

    const res = await fetchWithRetry(`${BASE}/crm/v3/objects/tickets/search`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`HubSpot search failed (${res.status}): ${text}`);
    }

    const data = await res.json();
    for (const r of data.results) {
      ids.push(r.id);
    }

    after = data.paging?.next?.after;
    if (!after) break;
  }

  return ids;
}

// ── Batch read ticket properties (chunks of 100) ────────────────────────────

export async function batchReadTickets(ids, properties) {
  const tickets = [];

  for (let i = 0; i < ids.length; i += 100) {
    if (i > 0) await new Promise((r) => setTimeout(r, 300));

    const chunk = ids.slice(i, i + 100);
    const body = {
      properties,
      inputs: chunk.map((id) => ({ id })),
    };

    const res = await fetchWithRetry(`${BASE}/crm/v3/objects/tickets/batch/read`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`HubSpot batch read failed (${res.status}): ${text}`);
    }

    const data = await res.json();
    for (const r of data.results) {
      tickets.push({ id: r.id, ...r.properties });
    }
  }

  return tickets;
}

// ── Fetch owners: dual-keyed map (ownerId AND userId -> owner info) ─────────

export async function fetchOwners() {
  const map = new Map();
  let after = undefined;
  let totalFetched = 0;

  while (true) {
    const url = `${BASE}/crm/v3/owners?limit=100&archived=false${after ? `&after=${after}` : ""}`;
    const res = await fetchWithRetry(url, { headers: headers() });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`HubSpot owners fetch failed (${res.status}): ${text}`);
    }

    const data = await res.json();
    for (const o of data.results) {
      const info = {
        firstName: o.firstName,
        lastName: o.lastName,
        name: `${o.firstName} ${o.lastName}`.trim(),
        email: o.email,
      };
      map.set(String(o.id), info);
      if (o.userId) {
        map.set(String(o.userId), info);
      }
    }

    totalFetched += data.results.length;
    after = data.paging?.next?.after;
    if (!after) break;
  }

  console.log(`[hubspot] Fetched ${totalFetched} owners, ${map.size} map entries`);
  return map;
}

// ── Portal ID ────────────────────────────────────────────────────────────────

export async function fetchPortalId() {
  const res = await fetchWithRetry(`${BASE}/account-info/v3/details`, {
    headers: headers(),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HubSpot portal ID fetch failed (${res.status}): ${text}`);
  }

  const data = await res.json();
  return String(data.portalId);
}

// ── Working days between two dates (Mon-Fri only) ───────────────────────────

export function workingDaysBetween(start, end) {
  const s = new Date(start);
  const e = new Date(end);
  s.setHours(0, 0, 0, 0);
  e.setHours(0, 0, 0, 0);

  if (e <= s) return 0;

  let count = 0;
  const cursor = new Date(s);
  cursor.setDate(cursor.getDate() + 1);

  while (cursor <= e) {
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) count++;
    cursor.setDate(cursor.getDate() + 1);
  }

  return count;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

export function isToday(dateStr) {
  if (!dateStr) return false;
  const d = new Date(dateStr);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function isWithinDays(dateStr, days) {
  if (!dateStr) return false;
  const d = new Date(dateStr);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  cutoff.setHours(0, 0, 0, 0);
  return d >= cutoff;
}

export function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}
