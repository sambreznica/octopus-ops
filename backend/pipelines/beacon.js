import {
  fetchAllTickets,
  batchReadTickets,
  fetchOwners,
  fetchPortalId,
  workingDaysBetween,
  isToday,
  isWithinDays,
} from "../hubspot.js";

// ── Stage IDs & Classifications ─────────────────────────────────────────────

const PIPELINE_ID = "97745030";

const STAGES = {
  RETURN_REQUESTED: "178986408",
  DOCUMENTS_RECEIVED: "1038484994",
  CUSTOMER_QUERY: "1038484995",
  OCTOPUS_QUERY: "1276813612",
  READY_EVASTORE: "1276813613",
  BEING_PROCESSED: "1295832427",
  RETURN_PROCESSED: "178986409",
  DELIVERY_FAILED: "180072002",
  CONFIRM_DELIVERED: "178986411",
  WINBACK: "1038215688",
  WINBACK_WON: "1038547637",
  WINBACK_LOST: "1128888066",
};

const OUR_ACTION = new Set([STAGES.DOCUMENTS_RECEIVED, STAGES.OCTOPUS_QUERY]);
const EVASTORE_QUEUE = new Set([STAGES.READY_EVASTORE, STAGES.BEING_PROCESSED]);
const WAITING_ON_CUSTOMER = new Set([STAGES.RETURN_REQUESTED, STAGES.CUSTOMER_QUERY]);
const CLOSED = new Set([STAGES.RETURN_PROCESSED, STAGES.DELIVERY_FAILED, STAGES.CONFIRM_DELIVERED]);
const WINBACK_STAGES = new Set([STAGES.WINBACK, STAGES.WINBACK_WON, STAGES.WINBACK_LOST]);

const INTERNAL_TEAM = ["Hamza Beldo", "Sahana Sathianathan"];
const EVASTORE_EXACT = ["Rebecca Walker", "Andrew Tombs"];
const EVASTORE_PARTIAL = ["craig", "gary"];

const ALL_STAGE_IDS = Object.values(STAGES);

function buildProperties() {
  const base = [
    "hs_object_id", "subject", "hs_pipeline_stage", "createdate", "closed_date",
    "hubspot_owner_id", "compliance_owner", "hs_updated_by_user_id", "customer_name",
    "return_type__sync_", "hs_ticket_priority", "hs_lastactivitydate",
  ];
  for (const sid of ALL_STAGE_IDS) {
    base.push(`hs_time_in_${sid}`);
    base.push(`hs_v2_date_entered_${sid}`);
    base.push(`hs_v2_date_exited_${sid}`);
  }
  return base;
}

const PROPERTIES = buildProperties();

const STAGE_NAMES = {
  [STAGES.RETURN_REQUESTED]: "Return requested",
  [STAGES.DOCUMENTS_RECEIVED]: "Documents received",
  [STAGES.CUSTOMER_QUERY]: "Customer Query",
  [STAGES.OCTOPUS_QUERY]: "Octopus Query",
  [STAGES.READY_EVASTORE]: "Ready to be processed",
  [STAGES.BEING_PROCESSED]: "Being Processed (Evastore)",
  [STAGES.RETURN_PROCESSED]: "Return Processed",
  [STAGES.DELIVERY_FAILED]: "Delivery failed",
  [STAGES.CONFIRM_DELIVERED]: "Confirm delivered or destroyed",
  [STAGES.WINBACK]: "Winback",
  [STAGES.WINBACK_WON]: "Winback successful",
  [STAGES.WINBACK_LOST]: "Winback unsuccessful",
};

// ── Helpers ──────────────────────────────────────────────────────────────────

function resolveOwner(ticket, ownerMap) {
  const co = ticket.compliance_owner;
  if (co) { const info = ownerMap.get(String(co)); if (info) return info.name; }
  const ho = ticket.hubspot_owner_id;
  if (ho) { const info = ownerMap.get(String(ho)); if (info) return info.name; }
  return "Unassigned";
}

function resolveTicketOwner(ticket, ownerMap) {
  const ho = ticket.hubspot_owner_id;
  if (ho) { const info = ownerMap.get(String(ho)); if (info) return info.name; }
  return "Unknown";
}

function isInternalTeam(name) { return INTERNAL_TEAM.includes(name); }

function matchEvastoreTeam(name) {
  if (!name || name === "Unknown") return false;
  if (EVASTORE_EXACT.includes(name)) return true;
  const lower = name.toLowerCase();
  if (EVASTORE_EXACT.some((e) => e.toLowerCase() === lower)) return true;
  return EVASTORE_PARTIAL.some((p) => lower.includes(p));
}

function handoffDate(ticket) {
  return ticket[`hs_v2_date_entered_${STAGES.READY_EVASTORE}`] || null;
}

function evastoreCompletionDate(ticket) {
  const rp = ticket[`hs_v2_date_entered_${STAGES.RETURN_PROCESSED}`];
  const cd = ticket[`hs_v2_date_entered_${STAGES.CONFIRM_DELIVERED}`];
  if (rp && cd) return new Date(rp) < new Date(cd) ? rp : cd;
  return rp || cd || null;
}

function enteredOctopusQuery(ticket) {
  return !!ticket[`hs_v2_date_entered_${STAGES.OCTOPUS_QUERY}`];
}

function getWeekLabel(date) {
  const d = new Date(date); const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const mon = new Date(d); mon.setDate(diff);
  return `${String(mon.getDate()).padStart(2, "0")}/${String(mon.getMonth() + 1).padStart(2, "0")}`;
}

function getWeekKey(date) {
  const d = new Date(date); const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const mon = new Date(d); mon.setDate(diff); mon.setHours(0, 0, 0, 0);
  return mon.toISOString().slice(0, 10);
}

function workingDaysIn30d() {
  const now = new Date(); const past = new Date(); past.setDate(past.getDate() - 30);
  return workingDaysBetween(past, now) || 1;
}

function formatDuration(ms) {
  if (!ms || ms <= 0) return "0 hrs";
  const hours = ms / 3600000;
  if (hours < 24) return `${Math.round(hours * 10) / 10} hrs`;
  return `${Math.round((hours / 24) * 10) / 10} days`;
}

function truncate(str, len) {
  if (!str) return "";
  return str.length > len ? str.slice(0, len) + "…" : str;
}

function fmtTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function hoursSince(iso, now) {
  if (!iso) return 0;
  return Math.round(((now - new Date(iso)) / 3600000) * 10) / 10;
}

function resolveFromStage(ticket) {
  const candidates = [
    { sid: STAGES.DOCUMENTS_RECEIVED, name: "Documents received" },
    { sid: STAGES.OCTOPUS_QUERY, name: "Octopus Query" },
    { sid: STAGES.CUSTOMER_QUERY, name: "Customer Query" },
  ];
  let latest = null;
  let latestName = "Documents received";
  for (const c of candidates) {
    const exitDate = ticket[`hs_v2_date_exited_${c.sid}`];
    if (exitDate) {
      const d = new Date(exitDate);
      if (!latest || d > latest) { latest = d; latestName = c.name; }
    }
  }
  return latestName;
}

// ── Main pipeline processor ─────────────────────────────────────────────────

export async function process() {
  const [ticketIds, ownerMap, portalId] = await Promise.all([
    fetchAllTickets(PIPELINE_ID),
    fetchOwners(),
    fetchPortalId(),
  ]);

  const tickets = await batchReadTickets(ticketIds, PROPERTIES);
  const now = new Date();

  let ourActionCount = 0, evastoreQueueCount = 0, waitingCount = 0, closedCount = 0;

  const stageCounts = {};
  for (const sid of ALL_STAGE_IDS) stageCounts[sid] = 0;

  const internalOpenTickets = [];
  const evastoreOpenTickets = [];
  const handedOffTickets = [];
  const allHandoffs = [];

  const volumeCreated = { today: 0, week: 0, month: 0 };
  const volumeHandoffs = { today: 0, week: 0, month: 0 };
  const volumeClosed = { today: 0, week: 0, month: 0 };
  const weeklyCreated = {};
  const weeklyHandoffs = {};

  const winbackWon = [], winbackLost = [], winbackPending = [];

  const teamStats = {};
  const evastoreStats = {};
  const teamOpenTickets = {};
  const teamRecentTickets = {};
  const evaOpenTickets = {};
  const evaRecentTickets = {};

  const stageTimeAccum = {};
  for (const sid of ALL_STAGE_IDS) stageTimeAccum[sid] = { total: 0, count: 0 };

  for (const t of tickets) {
    const stage = t.hs_pipeline_stage;
    if (!stage) continue;
    if (stageCounts[stage] !== undefined) stageCounts[stage]++;

    const owner = resolveOwner(t, ownerMap);
    const ticketOwnerName = resolveTicketOwner(t, ownerMap);
    const hDate = handoffDate(t);
    const eDate = evastoreCompletionDate(t);

    for (const sid of ALL_STAGE_IDS) {
      const timeIn = parseFloat(t[`hs_time_in_${sid}`]);
      if (timeIn > 0) { stageTimeAccum[sid].total += timeIn; stageTimeAccum[sid].count++; }
    }

    if (WINBACK_STAGES.has(stage)) {
      if (stage === STAGES.WINBACK_WON) winbackWon.push(t);
      else if (stage === STAGES.WINBACK_LOST) winbackLost.push(t);
      else winbackPending.push(t);
      continue;
    }

    // Snapshot counts
    if (OUR_ACTION.has(stage)) { ourActionCount++; internalOpenTickets.push({ ticket: t, owner }); }
    else if (EVASTORE_QUEUE.has(stage)) { evastoreQueueCount++; evastoreOpenTickets.push({ ticket: t, owner: ticketOwnerName }); }
    else if (WAITING_ON_CUSTOMER.has(stage)) { waitingCount++; }
    else if (CLOSED.has(stage)) { closedCount++; }

    // Volume: created
    if (t.createdate) {
      if (isToday(t.createdate)) volumeCreated.today++;
      if (isWithinDays(t.createdate, 7)) volumeCreated.week++;
      if (isWithinDays(t.createdate, 30)) volumeCreated.month++;
      if (isWithinDays(t.createdate, 42)) { const wk = getWeekKey(t.createdate); weeklyCreated[wk] = (weeklyCreated[wk] || 0) + 1; }
    }

    // Volume: handoffs (internal → evastore)
    if (hDate) {
      allHandoffs.push({ ticket: t, owner, date: hDate });
      if (isToday(hDate)) volumeHandoffs.today++;
      if (isWithinDays(hDate, 7)) volumeHandoffs.week++;
      if (isWithinDays(hDate, 30)) volumeHandoffs.month++;
      if (isWithinDays(hDate, 42)) { const wk = getWeekKey(hDate); weeklyHandoffs[wk] = (weeklyHandoffs[wk] || 0) + 1; }
      handedOffTickets.push({ ticket: t, owner, date: hDate });
    }

    // Volume: closed
    if (t.closed_date) {
      if (isToday(t.closed_date)) volumeClosed.today++;
      if (isWithinDays(t.closed_date, 7)) volumeClosed.week++;
      if (isWithinDays(t.closed_date, 30)) volumeClosed.month++;
    }

    // ── Internal team stats ─────────────────────────────────────────────
    if (isInternalTeam(owner)) {
      if (!teamStats[owner]) {
        teamStats[owner] = { name: owner, open: 0, doneToday: 0, done7d: 0, done30d: 0, totalCloseDays: 0, closeCount: 0, breaches: 0, slaMetCount: 0 };
        teamOpenTickets[owner] = [];
        teamRecentTickets[owner] = [];
      }
      if (OUR_ACTION.has(stage)) {
        teamStats[owner].open++;
        const enteredStageDate = t[`hs_v2_date_entered_${stage}`] || t.createdate;
        teamOpenTickets[owner].push({
          id: t.hs_object_id || t.id,
          name: truncate(t.subject, 60),
          customer: t.customer_name || "",
          stage: STAGE_NAMES[stage] || stage,
          days: workingDaysBetween(t.createdate, now),
          hours: hoursSince(enteredStageDate, now),
          enteredStageDate: enteredStageDate || null,
          priority: t.hs_ticket_priority || "NORMAL",
        });
      }
      if (hDate) {
        const wd = workingDaysBetween(t.createdate, hDate);
        teamStats[owner].totalCloseDays += wd;
        teamStats[owner].closeCount++;
        if (wd <= 1) teamStats[owner].slaMetCount++; else teamStats[owner].breaches++;
        if (isToday(hDate)) teamStats[owner].doneToday++;
        if (isWithinDays(hDate, 7)) {
          teamStats[owner].done7d++;
          teamRecentTickets[owner].push({
            id: t.hs_object_id || t.id,
            name: truncate(t.subject, 60),
            customer: t.customer_name || "",
            completedDate: hDate,
            completedTime: fmtTime(hDate),
            fromStage: resolveFromStage(t),
            toStage: "Ready to be processed (Evastore)",
            daysToComplete: wd,
          });
        }
        if (isWithinDays(hDate, 30)) teamStats[owner].done30d++;
      }
    }

    // ── Evastore team stats (use ticket owner, not compliance owner) ────
    if (matchEvastoreTeam(ticketOwnerName)) {
      if (!evastoreStats[ticketOwnerName]) {
        evastoreStats[ticketOwnerName] = { name: ticketOwnerName, open: 0, doneToday: 0, done7d: 0, done30d: 0, totalCloseDays: 0, closeCount: 0, breaches: 0, slaMetCount: 0 };
        evaOpenTickets[ticketOwnerName] = [];
        evaRecentTickets[ticketOwnerName] = [];
      }
      if (EVASTORE_QUEUE.has(stage)) {
        evastoreStats[ticketOwnerName].open++;
        const enteredDate = t[`hs_v2_date_entered_${stage}`] || hDate || t.createdate;
        evaOpenTickets[ticketOwnerName].push({
          id: t.hs_object_id || t.id,
          name: truncate(t.subject, 60),
          customer: t.customer_name || "",
          stage: STAGE_NAMES[stage] || stage,
          days: enteredDate ? workingDaysBetween(enteredDate, now) : 0,
          hours: hoursSince(enteredDate, now),
          enteredStageDate: enteredDate || null,
          priority: t.hs_ticket_priority || "NORMAL",
        });
      }
      // Evastore completion: entered Return Processed or Confirm Delivered
      if (eDate) {
        const baseDate = hDate || t.createdate;
        const wd = workingDaysBetween(baseDate, eDate);
        evastoreStats[ticketOwnerName].totalCloseDays += wd;
        evastoreStats[ticketOwnerName].closeCount++;
        if (wd <= 3) evastoreStats[ticketOwnerName].slaMetCount++;
        else evastoreStats[ticketOwnerName].breaches++;

        if (isToday(eDate)) evastoreStats[ticketOwnerName].doneToday++;
        if (isWithinDays(eDate, 7)) {
          evastoreStats[ticketOwnerName].done7d++;
          evaRecentTickets[ticketOwnerName].push({
            id: t.hs_object_id || t.id,
            name: truncate(t.subject, 60),
            customer: t.customer_name || "",
            completedDate: eDate,
            completedTime: fmtTime(eDate),
            fromStage: STAGE_NAMES[stage] || stage,
            toStage: "Return Processed",
            daysToComplete: wd,
          });
        }
        if (isWithinDays(eDate, 30)) evastoreStats[ticketOwnerName].done30d++;
      }
    }
  }

  // ── SLA: Internal (open tickets) + action required ────────────────────
  let slaOnTrack = 0, slaAtRisk = 0, slaBreached = 0;
  const actionRequired = [];
  const approachingSLA = [];

  for (const { ticket, owner } of internalOpenTickets) {
    const wd = workingDaysBetween(ticket.createdate, now);
    const stage = ticket.hs_pipeline_stage;
    const detail = { id: ticket.hs_object_id || ticket.id, name: truncate(ticket.subject, 60), customer: ticket.customer_name || "", stage: STAGE_NAMES[stage] || stage, owner, days: wd, priority: ticket.hs_ticket_priority || "NORMAL" };
    if (wd <= 1) slaOnTrack++;
    else if (wd <= 2) { slaAtRisk++; approachingSLA.push(detail); }
    else { slaBreached++; actionRequired.push(detail); }
  }
  actionRequired.sort((a, b) => b.days - a.days);
  approachingSLA.sort((a, b) => b.days - a.days);

  let slaMet = 0, slaMissed = 0;
  for (const { ticket } of handedOffTickets) {
    const hd = handoffDate(ticket);
    if (hd) { const wd = workingDaysBetween(ticket.createdate, hd); if (wd <= 1) slaMet++; else slaMissed++; }
  }
  const slaHistoric = slaMet + slaMissed > 0 ? Math.round((slaMet / (slaMet + slaMissed)) * 100) : 0;

  // ── SLA: Evastore (open tickets) + breached list ──────────────────────
  let evaSlaOnTrack = 0, evaSlaAtRisk = 0, evaSlaBreached = 0;
  const evastoreBreachedTickets = [];

  for (const { ticket, owner } of evastoreOpenTickets) {
    const stage = ticket.hs_pipeline_stage;
    const enteredDate = ticket[`hs_v2_date_entered_${stage}`] || handoffDate(ticket) || ticket.createdate;
    const wd = enteredDate ? workingDaysBetween(enteredDate, now) : 0;

    if (wd <= 3) { evaSlaOnTrack++; }
    else if (wd <= 5) { evaSlaAtRisk++; }
    else {
      evaSlaBreached++;
      evastoreBreachedTickets.push({
        id: ticket.hs_object_id || ticket.id,
        name: truncate(ticket.subject, 60),
        customer: ticket.customer_name || "",
        stage: STAGE_NAMES[stage] || stage,
        owner,
        days: wd,
        slaStatus: "breached",
      });
    }
  }
  evastoreBreachedTickets.sort((a, b) => b.days - a.days);
  const evaSlaTotal = evaSlaOnTrack + evaSlaAtRisk + evaSlaBreached;
  const evaSlaCompliance = evaSlaTotal > 0 ? Math.round((evaSlaOnTrack / evaSlaTotal) * 100) : 0;

  // ── Efficiency ────────────────────────────────────────────────────────
  let queryCount = 0, evaTurnaroundTotal = 0, evaTurnaroundCount = 0;
  for (const { ticket } of handedOffTickets) {
    if (enteredOctopusQuery(ticket)) queryCount++;
    const hd = handoffDate(ticket); const ed = evastoreCompletionDate(ticket);
    if (hd && ed) { evaTurnaroundTotal += workingDaysBetween(hd, ed); evaTurnaroundCount++; }
  }
  const totalHandedOff = handedOffTickets.length || 1;
  const queryRate = Math.round((queryCount / totalHandedOff) * 100);
  const firstPass = 100 - queryRate;
  const evaTurnaround = evaTurnaroundCount > 0 ? Math.round((evaTurnaroundTotal / evaTurnaroundCount) * 10) / 10 : 0;

  // ── Backlog aging ─────────────────────────────────────────────────────
  let under1 = 0, d1to3 = 0, d3to7 = 0, over7 = 0;
  for (const { ticket } of internalOpenTickets) {
    const wd = workingDaysBetween(ticket.createdate, now);
    if (wd < 1) under1++; else if (wd <= 3) d1to3++; else if (wd <= 7) d3to7++; else over7++;
  }

  // ── Weekly trend ──────────────────────────────────────────────────────
  const allWeeks = new Set([...Object.keys(weeklyCreated), ...Object.keys(weeklyHandoffs)]);
  const sortedWeeks = [...allWeeks].sort().slice(-6);
  const weeklyTrend = sortedWeeks.map((wk) => {
    const created = weeklyCreated[wk] || 0; const handoffs = weeklyHandoffs[wk] || 0;
    return { week: getWeekLabel(wk), created, handoffs, net: created - handoffs };
  });

  // ── Team formatting ───────────────────────────────────────────────────
  const wd30 = workingDaysIn30d();

  function buildPace(doneToday, recentArr) {
    const todayItems = (recentArr || []).filter((t) => t.completedDate && isToday(t.completedDate));
    if (doneToday === 0 || todayItems.length === 0) {
      return { total: doneToday, morning: 0, afternoon: 0, avgMinPerTicket: null, perHour: null, firstCompletionTime: null, lastCompletionTime: null };
    }
    const times = todayItems.map((t) => new Date(t.completedDate));
    times.sort((a, b) => a - b);
    let morning = 0, afternoon = 0;
    for (const d of times) {
      const h = d.getHours();
      if (h >= 9 && h < 12) morning++;
      else if (h >= 12 && h < 17) afternoon++;
    }
    const first = times[0]; const last = times[times.length - 1];
    let avgMinPerTicket = null; let perHour = null;
    if (doneToday >= 2) {
      const spanMs = last - first;
      avgMinPerTicket = Math.round(spanMs / ((doneToday - 1) * 60000));
      const hoursElapsed = (last - first) / 3600000;
      perHour = hoursElapsed > 0 ? Math.round((doneToday / hoursElapsed) * 10) / 10 : null;
    } else {
      const today9am = new Date(); today9am.setHours(9, 0, 0, 0);
      const spanMs = last - today9am; 
      if (spanMs > 0) { avgMinPerTicket = Math.round(spanMs / 60000); perHour = 1; }
    }
    return { total: doneToday, morning, afternoon, avgMinPerTicket, perHour, firstCompletionTime: fmtTime(first.toISOString()), lastCompletionTime: fmtTime(last.toISOString()) };
  }

  function formatTeamMember(s, openArr, recentArr) {
    const avgPerDay = s.done30d > 0 ? (s.done30d / wd30).toFixed(1) : "0";
    const avgClose = s.closeCount > 0 ? Math.round((s.totalCloseDays / s.closeCount) * 10) / 10 : 0;
    const slaTotal = s.slaMetCount + s.breaches;
    const slaPctNum = slaTotal > 0 ? Math.round((s.slaMetCount / slaTotal) * 100) : 100;
    const slaPct = slaPctNum + "%";

    const sortedOpen = (openArr || []).sort((a, b) => b.days - a.days || b.hours - a.hours);
    const sortedRecent = (recentArr || []).sort((a, b) => new Date(b.completedDate) - new Date(a.completedDate));

    const todayTimeline = sortedRecent
      .filter((t) => t.completedDate && isToday(t.completedDate))
      .sort((a, b) => new Date(a.completedDate) - new Date(b.completedDate));

    const pace = buildPace(s.doneToday, sortedRecent);

    let aiVerdict;
    if (s.breaches > 0 && slaPctNum < 90) aiVerdict = `⚠️ ${s.breaches} breaches, ${slaPct} SLA — ${s.open} in queue`;
    else if (s.doneToday > 0 && slaPctNum >= 95) aiVerdict = `✅ ${s.doneToday} done today, ${avgClose}d avg close, ${slaPct} SLA`;
    else if (s.doneToday > 0) aiVerdict = `${s.doneToday} done today, ${s.breaches} breaches, ${slaPct} SLA`;
    else if (s.doneToday === 0 && s.open > 0) aiVerdict = `🔴 No activity today — ${s.open} tickets waiting`;
    else aiVerdict = `✅ Queue clear, no pending work`;

    const avgTimeFormatted = pace.avgMinPerTicket != null
      ? (pace.avgMinPerTicket < 60 ? `~${pace.avgMinPerTicket} min` : `~${(pace.avgMinPerTicket / 60).toFixed(1)} hrs`)
      : null;

    return {
      name: s.name, open: s.open, doneToday: s.doneToday, done7d: s.done7d, done30d: s.done30d,
      avg: `${avgPerDay}/day`, avgClose, breaches: s.breaches, sla: slaPct,
      openTickets: sortedOpen, recentTickets: sortedRecent.slice(0, 20),
      todayTimeline, pace, aiVerdict,
      avgTimePerTicketTodayFormatted: avgTimeFormatted,
    };
  }

  const internalTeam = INTERNAL_TEAM.map((name) => {
    const stats = teamStats[name] || { name, open: 0, doneToday: 0, done7d: 0, done30d: 0, totalCloseDays: 0, closeCount: 0, breaches: 0, slaMetCount: 0 };
    return formatTeamMember(stats, teamOpenTickets[name], teamRecentTickets[name]);
  });

  const evastoreTeam = Object.values(evastoreStats)
    .sort((a, b) => b.done30d - a.done30d)
    .map((s) => formatTeamMember(s, evaOpenTickets[s.name], evaRecentTickets[s.name]));

  console.log(`[beacon] Evastore team found: ${evastoreTeam.map((p) => `${p.name}(open=${p.open},done=${p.doneToday},7d=${p.done7d})`).join(", ") || "none"}`);

  // ── Recent completions ────────────────────────────────────────────────
  const recentCompletions = allHandoffs.sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 10).map(({ ticket, owner, date }) => {
    const wd = workingDaysBetween(ticket.createdate, date);
    return { id: ticket.hs_object_id || ticket.id, ticket: ticket.subject || "", customer: ticket.customer_name || "", by: owner, stage: resolveFromStage(ticket), days: wd };
  });

  // ── Stages breakdown ──────────────────────────────────────────────────
  const totalTickets = tickets.length || 1;
  const stages = Object.entries(stageCounts).filter(([, c]) => c > 0).map(([sid, count]) => ({
    name: STAGE_NAMES[sid] || sid, count, pct: Math.round((count / totalTickets) * 100),
  })).sort((a, b) => a.name.localeCompare(b.name));

  // ── Stage time analysis ───────────────────────────────────────────────
  const stageTime = Object.entries(stageTimeAccum).filter(([, v]) => v.count > 0).map(([sid, v]) => {
    const avgMs = v.total / v.count;
    return { stage: STAGE_NAMES[sid] || sid, avgMs, avgFormatted: formatDuration(avgMs), sampleSize: v.count };
  }).sort((a, b) => b.avgMs - a.avgMs);

  // ── Winback ───────────────────────────────────────────────────────────
  const winbackTotal = winbackWon.length + winbackLost.length + winbackPending.length;
  const winbackDenom = winbackWon.length + winbackLost.length;
  const winbackRate = winbackDenom > 0 ? Math.round((winbackWon.length / winbackDenom) * 100) : 0;

  return {
    portalId,
    snapshot: { ourAction: ourActionCount, evastoreQueue: evastoreQueueCount, waitingOnCustomer: waitingCount, closed: closedCount },
    sla: {
      onTrack: slaOnTrack, atRisk: slaAtRisk, breached: slaBreached,
      compliance: slaOnTrack + slaAtRisk + slaBreached > 0 ? Math.round((slaOnTrack / (slaOnTrack + slaAtRisk + slaBreached)) * 100) : 0,
      met: slaMet, missed: slaMissed, historic: slaHistoric,
    },
    evastoreSla: { onTrack: evaSlaOnTrack, atRisk: evaSlaAtRisk, breached: evaSlaBreached, compliance: evaSlaCompliance },
    efficiency: { firstPass, queryRate, evaTurnaround },
    backlog: { under1, d1to3, d3to7, over7 },
    volume: {
      today: { created: volumeCreated.today, handoffs: volumeHandoffs.today, closed: volumeClosed.today },
      week: { created: volumeCreated.week, handoffs: volumeHandoffs.week, closed: volumeClosed.week },
      month: { created: volumeCreated.month, handoffs: volumeHandoffs.month, closed: volumeClosed.month },
    },
    team: { internal: internalTeam, evastore: evastoreTeam },
    weeklyTrend, recentCompletions, stages, stageTime,
    actionRequired, approachingSLA, evastoreBreachedTickets,
    winback: { total: winbackTotal, won: winbackWon.length, lost: winbackLost.length, pending: winbackPending.length, rate: winbackRate },
  };
}
