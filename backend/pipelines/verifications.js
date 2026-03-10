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

const PIPELINE_ID = "111609647";

const STAGES = {
  NEW: "199428997",
  CUSTOMER_CHASING: "1173149224",
  WAITING_ON_CUSTOMER: "199428998",
  IN_PROGRESS: "199428999",
  FINALISED: "199429000",
  APPROVED: "1306293877",
};

const OUR_ACTION = new Set([STAGES.NEW, STAGES.CUSTOMER_CHASING, STAGES.IN_PROGRESS]);
const WAITING = new Set([STAGES.WAITING_ON_CUSTOMER]);
const CLOSED = new Set([STAGES.FINALISED, STAGES.APPROVED]);

const ALL_STAGE_IDS = Object.values(STAGES);

const STAGE_NAMES = {
  [STAGES.NEW]: "New",
  [STAGES.CUSTOMER_CHASING]: "Customer Chasing",
  [STAGES.WAITING_ON_CUSTOMER]: "Waiting on customer",
  [STAGES.IN_PROGRESS]: "In progress",
  [STAGES.FINALISED]: "Finalised",
  [STAGES.APPROVED]: "Approved",
};

function buildProperties() {
  const base = [
    "hs_object_id", "subject", "hs_pipeline_stage", "createdate", "closed_date",
    "hubspot_owner_id", "customer_name", "hs_lastactivitydate", "hs_ticket_priority",
  ];
  for (const sid of ALL_STAGE_IDS) {
    base.push(`hs_time_in_${sid}`);
    base.push(`hs_v2_date_entered_${sid}`);
    base.push(`hs_v2_date_exited_${sid}`);
  }
  return base;
}

const PROPERTIES = buildProperties();

function truncate(str, len) {
  if (!str) return "";
  return str.length > len ? str.slice(0, len) + "…" : str;
}

function getWeekLabel(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d);
  monday.setDate(diff);
  const dd = String(monday.getDate()).padStart(2, "0");
  const mm = String(monday.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}`;
}

function getWeekKey(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d);
  monday.setDate(diff);
  monday.setHours(0, 0, 0, 0);
  return monday.toISOString().slice(0, 10);
}

// ── Main pipeline processor ─────────────────────────────────────────────────

export async function process() {
  const [ticketIds, ownerMap, portalId] = await Promise.all([
    fetchAllTickets(PIPELINE_ID),
    fetchOwners(),
    fetchPortalId(),
  ]);

  const allTickets = await batchReadTickets(ticketIds, PROPERTIES);
  const now = new Date();

  const tickets = allTickets.filter(
    (t) => t.subject && t.subject.toLowerCase().includes("verification documents")
  );

  let ourActionCount = 0;
  let waitingCount = 0;
  let closedCount = 0;

  const openTickets = [];
  const teamStats = {};
  const teamOpenTickets = {};
  const teamRecentTickets = {};

  const volumeCreated = { today: 0, week: 0, month: 0 };
  const volumeClosed = { today: 0, week: 0, month: 0 };
  const weeklyCreated = {};
  const weeklyClosed = {};

  const actionRequired = [];
  const approachingSLA = [];

  for (const t of tickets) {
    const stage = t.hs_pipeline_stage;
    if (!stage) continue;

    const ownerInfo = t.hubspot_owner_id
      ? ownerMap.get(String(t.hubspot_owner_id))
      : null;
    const owner = ownerInfo?.name || "Unassigned";

    // Volume: created
    if (t.createdate) {
      if (isToday(t.createdate)) volumeCreated.today++;
      if (isWithinDays(t.createdate, 7)) volumeCreated.week++;
      if (isWithinDays(t.createdate, 30)) volumeCreated.month++;
      if (isWithinDays(t.createdate, 42)) {
        const wk = getWeekKey(t.createdate);
        weeklyCreated[wk] = (weeklyCreated[wk] || 0) + 1;
      }
    }

    // Volume: closed
    if (t.closed_date && CLOSED.has(stage)) {
      if (isToday(t.closed_date)) volumeClosed.today++;
      if (isWithinDays(t.closed_date, 7)) volumeClosed.week++;
      if (isWithinDays(t.closed_date, 30)) volumeClosed.month++;
      if (isWithinDays(t.closed_date, 42)) {
        const wk = getWeekKey(t.closed_date);
        weeklyClosed[wk] = (weeklyClosed[wk] || 0) + 1;
      }
    }

    // Snapshot
    if (OUR_ACTION.has(stage)) {
      ourActionCount++;
      openTickets.push({ ticket: t, owner });
    } else if (WAITING.has(stage)) {
      waitingCount++;
    } else if (CLOSED.has(stage)) {
      closedCount++;
    }

    // Team stats
    if (owner !== "Unassigned") {
      if (!teamStats[owner]) {
        teamStats[owner] = {
          name: owner, open: 0, doneToday: 0, done7d: 0, done30d: 0,
          totalCloseDays: 0, closeCount: 0, breaches: 0, slaMetCount: 0,
        };
        teamOpenTickets[owner] = [];
        teamRecentTickets[owner] = [];
      }

      if (OUR_ACTION.has(stage)) {
        teamStats[owner].open++;
        teamOpenTickets[owner].push({
          id: t.hs_object_id || t.id,
          name: truncate(t.subject, 60),
          customer: t.customer_name || "",
          stage: STAGE_NAMES[stage] || stage,
          days: workingDaysBetween(t.createdate, now),
          priority: t.hs_ticket_priority || "NORMAL",
        });
      }

      if (t.closed_date && CLOSED.has(stage)) {
        const wd = workingDaysBetween(t.createdate, t.closed_date);
        teamStats[owner].totalCloseDays += wd;
        teamStats[owner].closeCount++;
        if (wd <= 3) teamStats[owner].slaMetCount++;
        else teamStats[owner].breaches++;

        if (isToday(t.closed_date)) teamStats[owner].doneToday++;
        if (isWithinDays(t.closed_date, 7)) {
          teamStats[owner].done7d++;
          teamRecentTickets[owner].push({
            id: t.hs_object_id || t.id,
            name: truncate(t.subject, 60),
            customer: t.customer_name || "",
            stage: STAGE_NAMES[stage] || stage,
            days: wd,
            completedDate: t.closed_date,
          });
        }
        if (isWithinDays(t.closed_date, 30)) teamStats[owner].done30d++;
      }
    }
  }

  // ── SLA for open tickets + action required ────────────────────────────
  let slaOnTrack = 0, slaAtRisk = 0, slaBreached = 0;
  for (const { ticket, owner } of openTickets) {
    const wd = workingDaysBetween(ticket.createdate, now);
    const stage = ticket.hs_pipeline_stage;
    const detail = {
      id: ticket.hs_object_id || ticket.id,
      name: truncate(ticket.subject, 60),
      customer: ticket.customer_name || "",
      stage: STAGE_NAMES[stage] || stage,
      owner,
      days: wd,
      priority: ticket.hs_ticket_priority || "NORMAL",
    };

    if (wd <= 3) {
      slaOnTrack++;
    } else if (wd <= 5) {
      slaAtRisk++;
      approachingSLA.push(detail);
    } else {
      slaBreached++;
      actionRequired.push(detail);
    }
  }

  actionRequired.sort((a, b) => b.days - a.days);
  approachingSLA.sort((a, b) => b.days - a.days);

  const slaTotal = slaOnTrack + slaAtRisk + slaBreached;
  const slaCompliance = slaTotal > 0
    ? Math.round((slaOnTrack / slaTotal) * 100)
    : 0;

  // ── Backlog aging ─────────────────────────────────────────────────────
  let under1 = 0, d1to3 = 0, d3to7 = 0, over7 = 0;
  for (const { ticket } of openTickets) {
    const wd = workingDaysBetween(ticket.createdate, now);
    if (wd < 1) under1++;
    else if (wd <= 3) d1to3++;
    else if (wd <= 7) d3to7++;
    else over7++;
  }

  // ── Weekly trend (last 6 weeks) ───────────────────────────────────────
  const allWeeks = new Set([...Object.keys(weeklyCreated), ...Object.keys(weeklyClosed)]);
  const sortedWeeks = [...allWeeks].sort().slice(-6);
  const weeklyTrend = sortedWeeks.map((wk) => {
    const created = weeklyCreated[wk] || 0;
    const closed = weeklyClosed[wk] || 0;
    return { week: getWeekLabel(wk), created, closed, net: created - closed };
  });

  // ── Team table ────────────────────────────────────────────────────────
  const wd30 = (() => {
    const past = new Date();
    past.setDate(past.getDate() - 30);
    return workingDaysBetween(past, now) || 1;
  })();

  const team = Object.values(teamStats)
    .sort((a, b) => b.done30d - a.done30d)
    .map((s) => {
      const avgPerDay = s.done30d > 0 ? (s.done30d / wd30).toFixed(1) : "0";
      const avgClose = s.closeCount > 0
        ? Math.round((s.totalCloseDays / s.closeCount) * 10) / 10
        : 0;
      const slaT = s.slaMetCount + s.breaches;
      const slaPctNum = slaT > 0 ? Math.round((s.slaMetCount / slaT) * 100) : 100;
      const slaPct = slaPctNum + "%";

      const sortedOpen = (teamOpenTickets[s.name] || []).sort((a, b) => b.days - a.days);
      const sortedRecent = (teamRecentTickets[s.name] || []).sort((a, b) =>
        new Date(b.completedDate) - new Date(a.completedDate)
      );

      let aiVerdict;
      if (s.breaches > 0 && slaPctNum < 90) {
        aiVerdict = `⚠️ ${s.breaches} breaches, ${slaPct} SLA — ${s.open} in queue`;
      } else if (s.doneToday > 0 && slaPctNum >= 95) {
        aiVerdict = `✅ ${s.doneToday} done today, ${avgClose}d avg close, ${slaPct} SLA`;
      } else if (s.doneToday > 0) {
        aiVerdict = `${s.doneToday} done today, ${s.breaches} breaches, ${slaPct} SLA`;
      } else if (s.doneToday === 0 && s.open > 0) {
        aiVerdict = `🔴 No activity today — ${s.open} tickets waiting`;
      } else {
        aiVerdict = `✅ Queue clear, no pending work`;
      }

      let avgTimePerTicketToday = null;
      let avgTimePerTicketTodayFormatted = null;
      const todayCompletions = sortedRecent.filter((t) => t.completedDate && isToday(t.completedDate));
      if (s.doneToday > 0 && todayCompletions.length > 0) {
        const times = todayCompletions.map((t) => new Date(t.completedDate).getTime());
        const earliest = Math.min(...times);
        const latest = Math.max(...times);
        let spanMs;
        if (times.length === 1) {
          const today9am = new Date();
          today9am.setHours(9, 0, 0, 0);
          spanMs = latest - today9am.getTime();
          if (spanMs < 0) spanMs = 60 * 60 * 1000;
        } else {
          spanMs = latest - earliest;
        }
        avgTimePerTicketToday = spanMs > 0 ? Math.round(spanMs / s.doneToday) : 0;
        const mins = Math.round(avgTimePerTicketToday / 60000);
        avgTimePerTicketTodayFormatted = mins < 60 ? `~${mins} min` : `~${(mins / 60).toFixed(1)} hrs`;
      }

      return {
        name: s.name,
        open: s.open,
        doneToday: s.doneToday,
        done7d: s.done7d,
        done30d: s.done30d,
        avg: `${avgPerDay}/day`,
        avgClose,
        breaches: s.breaches,
        sla: slaPct,
        openTickets: sortedOpen,
        recentTickets: sortedRecent,
        aiVerdict,
        avgTimePerTicketToday,
        avgTimePerTicketTodayFormatted,
      };
    });

  return {
    portalId,
    snapshot: {
      ourAction: ourActionCount,
      waitingOnCustomer: waitingCount,
      closed: closedCount,
    },
    sla: {
      onTrack: slaOnTrack,
      atRisk: slaAtRisk,
      breached: slaBreached,
      compliance: slaCompliance,
    },
    backlog: { under1, d1to3, d3to7, over7 },
    volume: {
      today: { created: volumeCreated.today, closed: volumeClosed.today },
      week: { created: volumeCreated.week, closed: volumeClosed.week },
      month: { created: volumeCreated.month, closed: volumeClosed.month },
    },
    weeklyTrend,
    actionRequired,
    approachingSLA,
    team,
  };
}
