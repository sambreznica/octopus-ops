import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Area, AreaChart, CartesianGrid, BarChart, Bar } from "recharts";
import useData from "./hooks/useData.js";

const font = `'JetBrains Mono', 'SF Mono', 'Fira Code', monospace`;
const fontSans = `'DM Sans', 'Segoe UI', sans-serif`;
const panelBg = "rgba(255,255,255,0.02)";
const panelBorder = "1px solid rgba(255,255,255,0.04)";

const STYLES = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap');
  *{box-sizing:border-box;margin:0;padding:0}
  ::-webkit-scrollbar{width:6px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.08);border-radius:3px}
  @keyframes pulse{0%,100%{opacity:1}50%{opacity:0.4}}
  @keyframes copilotGlow{0%,100%{box-shadow:0 0 20px rgba(0,240,255,0.1)}50%{box-shadow:0 0 40px rgba(0,240,255,0.2)}}
  @keyframes slideIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
  @keyframes flashRed{0%{background:rgba(220,53,69,0.15)}100%{background:rgba(220,53,69,0.06)}}
  @keyframes pulseRed{0%,100%{box-shadow:0 0 12px rgba(220,53,69,0.2)}50%{box-shadow:0 0 24px rgba(220,53,69,0.35)}}
  .card{animation:slideIn 0.4s ease forwards}
  .dd{overflow:hidden;transition:max-height 0.35s ease,opacity 0.35s ease}.dd.shut{max-height:0;opacity:0}.dd.open{max-height:4000px;opacity:1}
  .pulse-text{animation:pulse 3s ease-in-out infinite}.flash-banner{animation:flashRed 1s ease}.scroll-x{overflow-x:auto}
  .glow-green{box-shadow:0 0 12px rgba(34,197,94,0.15),inset 0 0 12px rgba(34,197,94,0.05);border-color:rgba(34,197,94,0.25)!important;transition:box-shadow .5s,border-color .5s}
  .glow-amber{box-shadow:0 0 12px rgba(234,179,8,0.15),inset 0 0 12px rgba(234,179,8,0.05);border-color:rgba(234,179,8,0.25)!important;transition:box-shadow .5s,border-color .5s}
  .glow-red{box-shadow:0 0 12px rgba(220,53,69,0.2),inset 0 0 12px rgba(220,53,69,0.08);border-color:rgba(220,53,69,0.3)!important;animation:pulseRed 3s ease-in-out infinite;transition:border-color .5s}
`;

const ttStyle = { background: "#0d1420", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 6, fontFamily: font, fontSize: 11 };

function glowClass(v, gMax, aMax) { return v <= gMax ? "glow-green" : v <= aMax ? "glow-amber" : "glow-red"; }
function glowPct(p, gMin, aMin) { return p >= gMin ? "glow-green" : p >= aMin ? "glow-amber" : "glow-red"; }
function ticketGlow(d) { return d < 2 ? "glow-green" : d <= 3 ? "glow-amber" : "glow-red"; }

// ─── SHARED COMPONENTS ───────────────────────────────────────────────────────

function MetricCard({ label, value, sub, color = "#00f0ff", size = "lg", alert, className }) {
  return (
    <div className={className || ""} style={{ background: alert ? "rgba(220,53,69,0.08)" : "rgba(0,240,255,0.03)", border: `1px solid ${alert ? "rgba(220,53,69,0.3)" : "rgba(255,255,255,0.06)"}`, borderRadius: 8, padding: "14px 18px", minWidth: 100, borderLeft: `3px solid ${alert ? "#dc3545" : color}`, transition: "box-shadow .5s" }}>
      <div style={{ fontSize: 10, color: "#8899aa", fontFamily: font, textTransform: "uppercase", letterSpacing: 1.2, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: size === "lg" ? 28 : 20, fontWeight: 700, color, fontFamily: font, lineHeight: 1.1 }}>{value}</div>
      {sub && <div style={{ fontSize: 10, color: "#667788", marginTop: 2, fontFamily: font }}>{sub}</div>}
    </div>
  );
}

function SLABadge({ status, count }) {
  const c = { onTrack: "#22c55e", atRisk: "#eab308", breached: "#dc3545" };
  const l = { onTrack: "ON TRACK", atRisk: "AT RISK", breached: "BREACHED" };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 14px", background: `${c[status]}11`, borderRadius: 6, border: `1px solid ${c[status]}33` }}>
      <div style={{ width: 8, height: 8, borderRadius: "50%", background: c[status], boxShadow: `0 0 8px ${c[status]}` }} />
      <span style={{ fontSize: 10, fontFamily: font, color: c[status], letterSpacing: 1 }}>{l[status]}</span>
      <span style={{ fontSize: 18, fontWeight: 700, color: c[status], fontFamily: font }}>{count}</span>
    </div>
  );
}

function SH({ children }) { return <div style={{ fontSize: 11, fontFamily: font, color: "#556677", letterSpacing: 1, marginBottom: 12, textTransform: "uppercase" }}>{children}</div>; }
function Panel({ children, style, className }) { return <div className={className || ""} style={{ background: panelBg, border: panelBorder, borderRadius: 8, padding: 18, transition: "box-shadow .5s,border-color .5s", ...style }}>{children}</div>; }
function HSLink({ portalId, ticketId }) { return <a href={`https://app.hubspot.com/contacts/${portalId}/ticket/${ticketId}`} target="_blank" rel="noreferrer" style={{ color: "#00f0ff", textDecoration: "none", fontSize: 10, fontFamily: font }}>Open →</a>; }

function TicketTable({ tickets, portalId, columns, rowBg }) {
  if (!tickets?.length) return <div style={{ fontSize: 11, color: "#445566", fontFamily: font, padding: "8px 0" }}>No tickets</div>;
  return (<div className="scroll-x">{tickets.map((t) => (
    <div key={t.id} style={{ display: "grid", gridTemplateColumns: columns || "1.5fr 1fr 100px 60px 60px 60px", gap: 4, padding: "5px 10px", fontSize: 10, fontFamily: font, background: rowBg ? rowBg(t) : "rgba(255,255,255,0.015)", borderRadius: 3, marginBottom: 1 }}>
      <span style={{ color: "#c0d0e0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name || t.ticket}</span>
      <span style={{ color: "#8899aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.customer}</span>
      <span style={{ color: "#667788" }}>{t.stage}</span>
      {t.owner && <span style={{ color: "#8899aa" }}>{t.owner}</span>}
      <span style={{ color: t.days > 3 ? "#dc3545" : "#8899aa", textAlign: "center" }}>{t.days}d</span>
      <span style={{ textAlign: "center" }}><HSLink portalId={portalId} ticketId={t.id} /></span>
    </div>))}</div>);
}

// ─── DRILL-DOWN ──────────────────────────────────────────────────────────────

function PacePanel({ pace }) {
  if (!pace || pace.total === 0) return null;
  const paceGlow = pace.avgMinPerTicket != null ? (pace.avgMinPerTicket < 15 ? "glow-green" : pace.avgMinPerTicket <= 30 ? "glow-amber" : "glow-red") : "";
  return (
    <div className={paceGlow} style={{ display: "flex", gap: 16, padding: "10px 14px", background: "rgba(0,240,255,0.03)", border: "1px solid rgba(0,240,255,0.08)", borderRadius: 6, marginBottom: 12, alignItems: "center", flexWrap: "wrap", transition: "box-shadow .5s" }}>
      <div><span style={{ fontSize: 18, fontWeight: 700, color: "#00f0ff", fontFamily: font }}>{pace.total}</span><span style={{ fontSize: 9, color: "#667788", fontFamily: font, marginLeft: 4 }}>TODAY</span></div>
      {pace.avgMinPerTicket != null && <div><span style={{ fontSize: 18, fontWeight: 700, color: "#22c55e", fontFamily: font }}>~{pace.avgMinPerTicket < 60 ? pace.avgMinPerTicket + "m" : (pace.avgMinPerTicket / 60).toFixed(1) + "h"}</span><span style={{ fontSize: 9, color: "#667788", fontFamily: font, marginLeft: 4 }}>/ticket</span></div>}
      {pace.perHour != null && <div><span style={{ fontSize: 18, fontWeight: 700, color: "#eab308", fontFamily: font }}>{pace.perHour}</span><span style={{ fontSize: 9, color: "#667788", fontFamily: font, marginLeft: 4 }}>/hr</span></div>}
      <div style={{ fontSize: 9, color: "#556677", fontFamily: font }}>AM: {pace.morning} · PM: {pace.afternoon}</div>
    </div>
  );
}

function TicketCard({ ticket, portalId }) {
  const dotColor = ticket.days < 2 && ticket.hours < 24 ? "#22c55e" : ticket.days <= 3 ? "#eab308" : "#dc3545";
  const age = ticket.hours != null && ticket.hours < 24 ? `${Math.round(ticket.hours)}h` : `${ticket.days}d`;
  return (
    <div className={ticketGlow(ticket.days)} style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)", borderLeft: `3px solid ${dotColor}`, borderRadius: 6, padding: "10px 14px", display: "flex", justifyContent: "space-between", alignItems: "center", transition: "box-shadow .5s" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 11, color: "#e0e8f0", fontFamily: fontSans, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ticket.name || ticket.customer}</div>
        <div style={{ fontSize: 9, color: "#667788", fontFamily: font, marginTop: 2 }}>
          {ticket.stage} · {ticket.priority}
          {ticket.enteredStageDate && <span style={{ marginLeft: 6, color: "#556677" }}>entered {new Date(ticket.enteredStageDate).toLocaleString("en-GB", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}</span>}
        </div>
      </div>
      <div style={{ textAlign: "right", flexShrink: 0, marginLeft: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 5, justifyContent: "flex-end" }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: dotColor, fontFamily: font }}>{age}</span>
          <div style={{ width: 7, height: 7, borderRadius: "50%", background: dotColor, boxShadow: `0 0 6px ${dotColor}` }} />
        </div>
        <div style={{ marginTop: 3 }}><HSLink portalId={portalId} ticketId={ticket.id} /></div>
      </div>
    </div>
  );
}

function TimelineLine({ item, portalId }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "3px 0", fontSize: 10, fontFamily: font }}>
      <span style={{ color: "#556677", width: 36, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{item.completedTime}</span>
      <span style={{ color: "#22c55e", flexShrink: 0 }}>✓</span>
      <span style={{ color: "#c0d0e0", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name || item.customer}</span>
      <span style={{ color: "#556677", flexShrink: 0, fontSize: 9 }}>{item.fromStage} → {item.toStage ? "Evastore" : ""}</span>
      <span style={{ flexShrink: 0 }}><HSLink portalId={portalId} ticketId={item.id} /></span>
    </div>
  );
}

function DrillDownPanel({ person, portalId, isOpen }) {
  const open = person.openTickets || [];
  const timeline = person.todayTimeline || [];
  const recent = (person.recentTickets || []).filter((t) => !t.completedDate || !isTodayStr(t.completedDate));

  return (
    <div className={`dd ${isOpen ? "open" : "shut"}`}>
      <div style={{ padding: "10px 12px 14px 12px", background: "rgba(0,240,255,0.015)", borderLeft: "2px solid rgba(0,240,255,0.12)", marginBottom: 2 }}>
        {person.aiVerdict && <div style={{ fontSize: 10, color: "#8899aa", fontFamily: fontSans, padding: "4px 0 10px 0", borderBottom: "1px solid rgba(255,255,255,0.04)", marginBottom: 10 }}>{person.aiVerdict}</div>}

        <PacePanel pace={person.pace} />

        {timeline.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 9, color: "#556677", fontFamily: font, letterSpacing: 1, marginBottom: 6 }}>TODAY'S ACTIVITY ({timeline.length})</div>
            {timeline.map((t) => <TimelineLine key={t.id + t.completedTime} item={t} portalId={portalId} />)}
          </div>
        )}

        {open.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 9, color: "#556677", fontFamily: font, letterSpacing: 1, marginBottom: 6 }}>OPEN QUEUE ({open.length})</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 6 }}>
              {open.map((t) => <TicketCard key={t.id} ticket={t} portalId={portalId} />)}
            </div>
          </div>
        )}

        {recent.length > 0 && (
          <div>
            <div style={{ fontSize: 9, color: "#556677", fontFamily: font, letterSpacing: 1, marginBottom: 4 }}>EARLIER THIS WEEK ({recent.length})</div>
            {recent.slice(0, 10).map((t) => (
              <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "3px 0", fontSize: 10, fontFamily: font }}>
                <span style={{ color: "#22c55e" }}>✓</span>
                <span style={{ color: "#c0d0e0", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.customer || t.name}</span>
                <span style={{ color: "#8899aa", flexShrink: 0 }}>{t.daysToComplete ?? t.days}d</span>
                <span style={{ color: "#667788", flexShrink: 0, width: 90 }}>{t.completedDate ? new Date(t.completedDate).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}</span>
                <span style={{ flexShrink: 0 }}><HSLink portalId={portalId} ticketId={t.id} /></span>
              </div>
            ))}
          </div>
        )}

        {open.length === 0 && timeline.length === 0 && recent.length === 0 && <div style={{ fontSize: 10, color: "#445566", fontFamily: font }}>No detailed ticket data</div>}
      </div>
    </div>
  );
}

function isTodayStr(d) { if (!d) return false; const a = new Date(d), n = new Date(); return a.getFullYear() === n.getFullYear() && a.getMonth() === n.getMonth() && a.getDate() === n.getDate(); }

// ─── TEAM ROW ────────────────────────────────────────────────────────────────

function TeamRow({ person, isEva, portalId, expanded, onToggle, dailyView }) {
  const has = (person.openTickets?.length > 0) || (person.recentTickets?.length > 0) || (person.todayTimeline?.length > 0);
  const h = new Date().getHours();
  let rg = "";
  const sn = parseInt(person.sla);
  if (!isNaN(sn)) rg = sn >= 95 ? "glow-green" : sn >= 80 ? "glow-amber" : "glow-red";
  if (person.doneToday === 0 && h >= 10 && person.open > 0) rg = "glow-amber";

  if (dailyView) {
    return (<>
      <div className={rg} onClick={has ? onToggle : undefined} style={{ display: "grid", gridTemplateColumns: "180px 60px 80px 120px", gap: 4, padding: "8px 12px", fontSize: 12, fontFamily: font, background: expanded ? "rgba(0,240,255,0.04)" : "rgba(255,255,255,0.02)", borderRadius: 4, borderLeft: `2px solid ${isEva ? "#22c55e" : "#00f0ff"}`, cursor: has ? "pointer" : "default", transition: "background .2s,box-shadow .5s", userSelect: "none" }}>
        <span style={{ color: "#e0e8f0", fontFamily: fontSans, fontWeight: 500, display: "flex", alignItems: "center", gap: 6 }}>{has && <span style={{ fontSize: 8, color: "#556677", transition: "transform .2s", transform: expanded ? "rotate(90deg)" : "rotate(0deg)" }}>▶</span>}{person.name}</span>
        <span style={{ color: person.open > 0 ? "#eab308" : "#556677", textAlign: "center" }}>{person.open}</span>
        <span style={{ color: person.doneToday > 0 ? "#22c55e" : "#dc3545", textAlign: "center", fontWeight: 600 }}>{person.doneToday}</span>
        <span style={{ color: "#8899aa", textAlign: "center", fontSize: 10 }}>{person.avgTimePerTicketTodayFormatted || "—"}</span>
      </div>
      <DrillDownPanel person={person} portalId={portalId} isOpen={expanded} />
    </>);
  }

  return (<>
    <div className={rg} onClick={has ? onToggle : undefined} style={{ display: "grid", gridTemplateColumns: "180px 60px 70px 60px 70px 80px 80px 60px 60px", gap: 4, padding: "8px 12px", fontSize: 12, fontFamily: font, background: expanded ? "rgba(0,240,255,0.04)" : "rgba(255,255,255,0.02)", borderRadius: 4, borderLeft: `2px solid ${isEva ? "#22c55e" : "#00f0ff"}`, cursor: has ? "pointer" : "default", transition: "background .2s,box-shadow .5s", userSelect: "none" }}>
      <span style={{ color: "#e0e8f0", fontFamily: fontSans, fontWeight: 500, display: "flex", alignItems: "center", gap: 6 }}>{has && <span style={{ fontSize: 8, color: "#556677", transition: "transform .2s", transform: expanded ? "rotate(90deg)" : "rotate(0deg)" }}>▶</span>}{person.name}</span>
      <span style={{ color: person.open > 0 ? "#eab308" : "#556677", textAlign: "center" }}>{person.open}</span>
      <span style={{ color: person.doneToday > 0 ? "#22c55e" : "#dc3545", textAlign: "center", fontWeight: 600 }}>{person.doneToday}</span>
      <span style={{ color: "#8899aa", textAlign: "center" }}>{person.done7d}</span>
      <span style={{ color: "#8899aa", textAlign: "center" }}>{person.done30d}</span>
      <span style={{ color: "#8899aa", textAlign: "center" }}>{person.avg}</span>
      <span style={{ color: "#8899aa", textAlign: "center" }}>{person.avgClose}d</span>
      {person.breaches !== undefined && <span style={{ color: person.breaches > 0 ? "#dc3545" : "#556677", textAlign: "center" }}>{person.breaches}</span>}
      {person.sla !== undefined && <span style={{ color: "#22c55e", textAlign: "center" }}>{person.sla}</span>}
    </div>
    <DrillDownPanel person={person} portalId={portalId} isOpen={expanded} />
  </>);
}

// ─── ACTION REQUIRED ─────────────────────────────────────────────────────────

function ActionRequiredSection({ actionRequired, approachingSLA, portalId }) {
  const [open, setOpen] = useState(true);
  const total = (actionRequired?.length || 0) + (approachingSLA?.length || 0);
  if (total === 0) return null;
  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <div onClick={() => setOpen(!open)} style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 8, marginBottom: open ? 12 : 0 }}>
        <span style={{ fontSize: 8, color: "#556677", transition: "transform .2s", transform: open ? "rotate(90deg)" : "rotate(0deg)" }}>▶</span>
        <SH>Action Required ({total} tickets)</SH>
      </div>
      <div className={`dd ${open ? "open" : "shut"}`}>
        {actionRequired?.length > 0 && <Panel className="glow-red" style={{ marginBottom: 10, borderLeft: "3px solid #dc3545" }}><div style={{ fontSize: 10, color: "#dc3545", fontFamily: font, fontWeight: 600, marginBottom: 8, letterSpacing: 1 }}>OVER SLA — {actionRequired.length} TICKET(S)</div><TicketTable tickets={actionRequired} portalId={portalId} columns="1.5fr 1fr 100px 100px 50px 50px" rowBg={(t) => t.days > 5 ? "rgba(220,53,69,0.08)" : "rgba(220,53,69,0.04)"} /></Panel>}
        {approachingSLA?.length > 0 && <Panel className="glow-amber" style={{ borderLeft: "3px solid #eab308" }}><div style={{ fontSize: 10, color: "#eab308", fontFamily: font, fontWeight: 600, marginBottom: 8, letterSpacing: 1 }}>APPROACHING SLA — {approachingSLA.length} TICKET(S)</div><TicketTable tickets={approachingSLA} portalId={portalId} columns="1.5fr 1fr 100px 100px 50px 50px" rowBg={() => "rgba(234,179,8,0.04)"} /></Panel>}
      </div>
    </div>
  );
}

function BacklogAge({ backlog }) {
  if (!backlog) return null;
  const total = backlog.under1 + backlog.d1to3 + backlog.d3to7 + backlog.over7;
  if (total === 0) return null;
  const u3 = Math.round(((backlog.under1 + backlog.d1to3) / total) * 100);
  const sg = glowPct(u3, 70, 40);
  const bk = [{ l: "<1d", c: backlog.under1, co: "#22c55e" }, { l: "1-3d", c: backlog.d1to3, co: "#22c55e" }, { l: "3-7d", c: backlog.d3to7, co: "#eab308" }, { l: "7d+", c: backlog.over7, co: "#dc3545" }];
  return (<Panel className={sg} style={{ marginBottom: 20 }}><SH>Backlog Age</SH><div style={{ display: "flex", gap: 10, marginBottom: 10 }}>{bk.map((b) => (<div key={b.l} style={{ flex: 1, padding: "8px 10px", borderRadius: 6, background: `${b.co}11`, border: `1px solid ${b.co}33`, textAlign: "center" }}><div style={{ fontSize: 20, fontWeight: 700, color: b.co, fontFamily: font }}>{b.c}</div><div style={{ fontSize: 8, color: b.co, fontFamily: font }}>{b.l}</div></div>))}</div><div style={{ fontSize: 11, color: "#8899aa", fontFamily: font }}>{u3 >= 80 ? "✅" : u3 >= 50 ? "⚠️" : "🚨"} {u3}% under 3 days</div></Panel>);
}

function ThroughputVelocity({ weeklyTrend, handoffKey }) {
  if (!weeklyTrend || weeklyTrend.length < 4) return null;
  const k = handoffKey || "handoffs";
  const r = weeklyTrend.slice(-2), p = weeklyTrend.slice(-4, -2);
  const ra = r.reduce((s, w) => s + (w[k] || 0), 0) / (r.length || 1);
  const pa = p.reduce((s, w) => s + (w[k] || 0), 0) / (p.length || 1);
  const ch = pa > 0 ? Math.round(((ra - pa) / pa) * 100) : 0;
  const ar = ch > 5 ? "↗" : ch < -5 ? "↘" : "→";
  const ac = ch > 5 ? "#22c55e" : ch < -5 ? "#dc3545" : "#eab308";
  const lb = ch > 5 ? "Speeding up" : ch < -5 ? "Slowing down" : "Steady";
  return (<Panel style={{ marginBottom: 20 }}><SH>Throughput</SH><div style={{ display: "flex", alignItems: "center", gap: 16 }}><div><span style={{ fontSize: 16, fontWeight: 700, color: "#00f0ff", fontFamily: font }}>{Math.round(ra)}</span><span style={{ fontSize: 9, color: "#667788", fontFamily: font }}>/wk</span></div><div><span style={{ fontSize: 16, fontWeight: 700, color: "#8899aa", fontFamily: font }}>{Math.round(pa)}</span><span style={{ fontSize: 9, color: "#667788", fontFamily: font }}> prior</span></div><div style={{ fontSize: 16, color: ac, fontWeight: 700, fontFamily: font }}>{ar} <span style={{ fontSize: 11 }}>{lb} ({ch > 0 ? "+" : ""}{ch}%)</span></div></div></Panel>);
}

function CapacityForecast({ ourAction, weeklyTrend, handoffKey }) {
  if (!weeklyTrend?.length) return null;
  const k = handoffKey || "handoffs";
  const ad = weeklyTrend.reduce((s, w) => s + (w[k] || 0), 0) / ((weeklyTrend.length || 1) * 5);
  const cd = ad > 0 ? Math.round((ourAction / ad) * 10) / 10 : Infinity;
  const co = cd <= 5 ? "#22c55e" : cd <= 15 ? "#eab308" : "#dc3545";
  return (<Panel style={{ marginBottom: 20 }}><SH>Capacity</SH><div style={{ display: "flex", gap: 20, alignItems: "center" }}><div><div style={{ fontSize: 9, color: "#667788", fontFamily: font }}>OPEN</div><div style={{ fontSize: 20, fontWeight: 700, color: "#00f0ff", fontFamily: font }}>{ourAction}</div></div><div><div style={{ fontSize: 9, color: "#667788", fontFamily: font }}>AVG/DAY</div><div style={{ fontSize: 20, fontWeight: 700, color: "#8899aa", fontFamily: font }}>{ad.toFixed(1)}</div></div><div><div style={{ fontSize: 9, color: "#667788", fontFamily: font }}>CLEAR IN</div><div style={{ fontSize: 20, fontWeight: 700, color: co, fontFamily: font }}>{cd === Infinity ? "∞" : `${cd}d`}</div></div></div></Panel>);
}

function StageTimeAnalysis({ stageTime }) {
  if (!stageTime?.length) return null;
  const DM = 86400000;
  return (<Panel style={{ marginBottom: 20 }}><SH>Avg Time per Stage</SH>{stageTime.map((s) => { const dv = s.avgMs / DM; const c = dv > 5 ? "#dc3545" : dv > 2 ? "#eab308" : "#22c55e"; const bw = Math.min(100, (dv / (stageTime[0]?.avgMs / DM || 1)) * 100); return (<div key={s.stage} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4, padding: "4px 0" }}><span style={{ width: 200, fontSize: 10, color: "#8899aa", fontFamily: font, flexShrink: 0 }}>{s.stage}</span><div style={{ flex: 1, height: 6, background: "rgba(255,255,255,0.04)", borderRadius: 3, overflow: "hidden" }}><div style={{ width: `${bw}%`, height: "100%", background: c, borderRadius: 3, transition: "width .5s" }} /></div><span style={{ width: 80, fontSize: 10, color: c, fontFamily: font, textAlign: "right", flexShrink: 0 }}>{s.avgFormatted}</span><span style={{ width: 50, fontSize: 9, color: "#445566", fontFamily: font, textAlign: "right", flexShrink: 0 }}>n={s.sampleSize}</span></div>); })}</Panel>);
}

function EvastoreBreachedList({ tickets, portalId }) {
  if (!tickets?.length) return null;
  return (<Panel className="glow-red" style={{ marginBottom: 20, borderLeft: "3px solid #dc3545" }}><div style={{ fontSize: 10, color: "#dc3545", fontFamily: font, fontWeight: 600, marginBottom: 8, letterSpacing: 1 }}>EVASTORE BREACHED ({tickets.length})</div><TicketTable tickets={tickets} portalId={portalId} columns="1.5fr 1fr 120px 100px 50px 50px" rowBg={(t) => t.days > 7 ? "rgba(220,53,69,0.08)" : "rgba(220,53,69,0.04)"} /></Panel>);
}

function VolumeCards({ volume, secondKey, dailyOnly }) {
  const k2 = secondKey || "handoffs"; const k2L = k2 === "handoffs" ? "HANDOFFS" : "CLOSED";
  const periods = dailyOnly ? [["Today", volume.today]] : [["Today", volume.today], ["7 Days", volume.week], ["30 Days", volume.month]];
  return (<div className="card" style={{ display: "grid", gridTemplateColumns: dailyOnly ? "1fr" : "repeat(3, 1fr)", gap: 12, marginBottom: 24 }}>{periods.map(([label, vol]) => { const s = vol[k2] ?? 0; const n = vol.created - s; const ng = n > 0 ? "glow-red" : n < 0 ? "glow-green" : ""; const netArrow = n > 0 ? "↑" : n < 0 ? "↓" : ""; return (<div key={label} className={ng} style={{ background: panelBg, border: panelBorder, borderRadius: 8, padding: dailyOnly ? 18 : 14, transition: "box-shadow .5s" }}><div style={{ fontSize: 10, fontFamily: font, color: "#556677", letterSpacing: 1, marginBottom: 8 }}>{label.toUpperCase()}</div><div style={{ display: "flex", justifyContent: "space-between" }}><div><div style={{ fontSize: dailyOnly ? 28 : 18, fontWeight: 700, color: "#00f0ff", fontFamily: font }}>{vol.created}</div><div style={{ fontSize: 8, color: "#556677", fontFamily: font }}>CREATED</div></div><div><div style={{ fontSize: dailyOnly ? 28 : 18, fontWeight: 700, color: "#22c55e", fontFamily: font }}>{s}</div><div style={{ fontSize: 8, color: "#556677", fontFamily: font }}>{k2L}</div></div><div><div style={{ fontSize: dailyOnly ? 30 : 22, fontWeight: 700, color: n > 0 ? "#dc3545" : "#22c55e", fontFamily: font }}>{netArrow}{n > 0 ? "+" : ""}{n}</div><div style={{ fontSize: 8, color: "#556677", fontFamily: font }}>NET</div></div></div></div>); })}</div>);
}

function WeeklyTrendChart({ data, secondKey, chartId }) {
  if (!data?.length) return null;
  const k2 = secondKey || "handoffs"; const k2L = k2 === "handoffs" ? "Handoffs" : "Closed";
  const i1 = `${chartId || "b"}_g1`; const i2 = `${chartId || "b"}_g2`;
  return (<div style={{ background: panelBg, border: panelBorder, borderRadius: 8, padding: 18 }}><SH>Weekly Volume Trend</SH><ResponsiveContainer width="100%" height={220}><AreaChart data={[...data].reverse()}><defs><linearGradient id={i1} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#00f0ff" stopOpacity={0.35}/><stop offset="100%" stopColor="#00f0ff" stopOpacity={0}/></linearGradient><linearGradient id={i2} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#22c55e" stopOpacity={0.35}/><stop offset="100%" stopColor="#22c55e" stopOpacity={0}/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" vertical={false} /><XAxis dataKey="week" tick={{ fontSize: 10, fill: "#556677", fontFamily: font }} axisLine={false} tickLine={false} /><YAxis tick={{ fontSize: 10, fill: "#445566", fontFamily: font }} axisLine={false} tickLine={false} width={30} /><Tooltip contentStyle={ttStyle} labelStyle={{ color: "#00f0ff" }} /><Area type="monotone" dataKey="created" stroke="#00f0ff" fill={`url(#${i1})`} strokeWidth={2.5} /><Area type="monotone" dataKey={k2} stroke="#22c55e" fill={`url(#${i2})`} strokeWidth={2.5} /></AreaChart></ResponsiveContainer><div style={{ display: "flex", gap: 16, justifyContent: "center", marginTop: 8 }}><span style={{ fontSize: 9, color: "#00f0ff", fontFamily: font }}>● Created</span><span style={{ fontSize: 9, color: "#22c55e", fontFamily: font }}>● {k2L}</span></div></div>);
}

function LoadingSkeleton() { return (<div style={{ minHeight: "100vh", background: "#060a12", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16 }}><div style={{ fontSize: 24, fontWeight: 700, fontFamily: font, color: "#00f0ff", letterSpacing: 2, animation: "pulse 1.5s infinite" }}>◈ OCTOPUS OPS</div><div style={{ fontSize: 12, color: "#556677", fontFamily: font }}>Loading pipeline data from HubSpot…</div></div>); }
function ErrorBanner({ message, onRetry }) { return (<div style={{ minHeight: "100vh", background: "#060a12", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16 }}><div style={{ fontSize: 24, fontWeight: 700, fontFamily: font, color: "#dc3545", letterSpacing: 2 }}>◈ CONNECTION ERROR</div><div style={{ fontSize: 12, color: "#8899aa", fontFamily: fontSans, maxWidth: 400, textAlign: "center" }}>{message}</div><button onClick={onRetry} style={{ background: "rgba(0,240,255,0.1)", border: "1px solid rgba(0,240,255,0.3)", color: "#00f0ff", padding: "10px 24px", borderRadius: 6, cursor: "pointer", fontFamily: font, fontSize: 12, fontWeight: 600, letterSpacing: 1 }}>RETRY</button></div>); }

function ViewToggle({ value, onChange }) {
  return (<div style={{ display: "flex", gap: 2, background: "rgba(255,255,255,0.03)", borderRadius: 4, padding: 2 }}>{["daily", "all"].map((v) => (<button key={v} onClick={() => onChange(v)} style={{ background: value === v ? "rgba(0,240,255,0.1)" : "transparent", border: `1px solid ${value === v ? "rgba(0,240,255,0.3)" : "transparent"}`, color: value === v ? "#00f0ff" : "#556677", padding: "4px 10px", borderRadius: 3, cursor: "pointer", fontSize: 9, fontFamily: font, textTransform: "uppercase", letterSpacing: 1, transition: "all .2s" }}>{v === "daily" ? "Daily" : "All Time"}</button>))}</div>);
}

// ─── COPILOT (streaming) ─────────────────────────────────────────────────────

function CopilotPanel({ data, visible, onClose, expandedPerson }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const bottom = useRef(null);

  useEffect(() => {
    if (visible && messages.length === 0 && data.beacon) {
      setMessages([{ role: "assistant", content: `**Good ${new Date().getHours() < 12 ? "morning" : "afternoon"}, Sam.** Here's what I'm seeing:\n\n→ **Beacon Returns:** ${data.beacon.snapshot.ourAction} in your queue, ${data.beacon.snapshot.evastoreQueue} at Evastore. Evastore compliance at ${data.beacon.evastoreSla.compliance}% — ${data.beacon.evastoreSla.breached} breached.\n\n→ **Team today:** ${data.beacon.team.internal.map((p) => `${p.name.split(" ")[0]} ${p.doneToday}`).join(", ")} handoffs.${data.beacon.team.evastore[0] ? ` ${data.beacon.team.evastore[0].name.split(" ")[0]} leading Evastore with ${data.beacon.team.evastore[0].doneToday} dispatches.` : ""}\n\n${data.beacon.evastoreSla.breached > 0 ? `→ **Flag:** Evastore has ${data.beacon.evastoreSla.breached} breached tickets.\n\n` : ""}What would you like to dig into?` }]);
    }
  }, [visible, data.beacon]);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const doSend = useCallback(async (text) => {
    if (!text.trim() || loading) return;
    const userMsg = text.trim();
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: userMsg }]);
    setLoading(true);

    const history = [...messages.map((m) => ({ role: m.role, content: m.content })), { role: "user", content: userMsg }];

    try {
      const res = await fetch("/api/copilot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: history }) });
      if (!res.ok) throw new Error(`API ${res.status}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";

      setMessages((prev) => [...prev, { role: "assistant", content: "" }]);

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const payload = line.slice(6);
          if (payload === "[DONE]") continue;
          try {
            const evt = JSON.parse(payload);
            if (evt.text) {
              accumulated += evt.text;
              const snap = accumulated;
              setMessages((prev) => { const cp = [...prev]; cp[cp.length - 1] = { role: "assistant", content: snap }; return cp; });
            }
            if (evt.error) { accumulated += `\n[Error: ${evt.error}]`; }
          } catch (_) {}
        }
      }
    } catch (e) {
      setMessages((prev) => [...prev, { role: "assistant", content: "Connection error. Please try again." }]);
    }
    setLoading(false);
  }, [loading, messages]);

  const sendMessage = useCallback(() => doSend(input), [doSend, input]);

  const actions = useMemo(() => {
    const a = ["Morning briefing", "End of day summary", "What should I prioritise?"];
    if (!data.beacon) return a;
    const b = data.beacon;
    if ((b.actionRequired?.length || 0) + (b.evastoreBreachedTickets?.length || 0) > 0) { a.unshift("Draft escalation"); a.unshift("Explain breaches"); }
    const hr = new Date().getHours();
    for (const p of [...b.team.internal, ...b.team.evastore]) { if (p.doneToday === 0 && hr >= 10 && p.open > 0) { a.push(`Why is ${p.name.split(" ")[0]} quiet?`); break; } }
    if (expandedPerson) { const fn = expandedPerson.split(" ")[0]; a.push(`Analyse ${fn}'s performance`); a.push(`Draft message to ${fn}`); }
    return a.slice(0, 7);
  }, [data.beacon, expandedPerson]);

  if (!visible) return null;
  return (
    <div style={{ position: "fixed", right: 0, top: 0, width: 420, height: "100vh", background: "#0a0f1a", borderLeft: "1px solid rgba(0,240,255,0.15)", display: "flex", flexDirection: "column", zIndex: 1000, boxShadow: "-20px 0 60px rgba(0,0,0,0.5)" }}>
      <div style={{ padding: "16px 20px", borderBottom: "1px solid rgba(255,255,255,0.06)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div><div style={{ fontSize: 13, fontWeight: 700, color: "#00f0ff", fontFamily: font, letterSpacing: 1 }}>◈ COPILOT</div><div style={{ fontSize: 10, color: "#556677", fontFamily: font }}>Compliance Operations AI</div></div>
        <button onClick={onClose} style={{ background: "none", border: "1px solid rgba(255,255,255,0.1)", color: "#667788", cursor: "pointer", borderRadius: 4, padding: "4px 8px", fontSize: 11, fontFamily: font }}>ESC</button>
      </div>
      <div style={{ flex: 1, overflow: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
        {messages.map((m, i) => (<div key={i} style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "90%", padding: "10px 14px", borderRadius: 8, background: m.role === "user" ? "rgba(0,240,255,0.1)" : "rgba(255,255,255,0.03)", border: `1px solid ${m.role === "user" ? "rgba(0,240,255,0.2)" : "rgba(255,255,255,0.05)"}`, fontSize: 12, lineHeight: 1.6, color: "#c0d0e0", fontFamily: fontSans, whiteSpace: "pre-wrap" }}>{m.content.split(/(\*\*.*?\*\*)/).map((p, j) => p.startsWith("**") ? <strong key={j} style={{ color: "#00f0ff" }}>{p.slice(2, -2)}</strong> : p)}</div>))}
        {loading && messages[messages.length - 1]?.content === "" && <div style={{ padding: "10px 14px", fontSize: 12, color: "#556677", fontFamily: font }}><span style={{ animation: "pulse 1.5s infinite" }}>◈ Thinking...</span></div>}
        <div ref={bottom} />
      </div>
      <div style={{ padding: 16, borderTop: "1px solid rgba(255,255,255,0.06)" }}>
        <div style={{ display: "flex", gap: 5, marginBottom: 8, flexWrap: "wrap" }}>{actions.map((q) => (<button key={q} onClick={() => doSend(q)} style={{ background: "rgba(0,240,255,0.05)", border: "1px solid rgba(0,240,255,0.15)", color: "#00f0ff", fontSize: 9, padding: "3px 8px", borderRadius: 4, cursor: "pointer", fontFamily: font }}>{q}</button>))}</div>
        <div style={{ display: "flex", gap: 8 }}>
          <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && sendMessage()} placeholder="Ask about your pipeline..." style={{ flex: 1, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 6, padding: "10px 14px", color: "#e0e8f0", fontSize: 12, fontFamily: fontSans, outline: "none" }} />
          <button onClick={sendMessage} disabled={loading} style={{ background: loading ? "#334" : "rgba(0,240,255,0.15)", border: "1px solid rgba(0,240,255,0.3)", color: "#00f0ff", padding: "8px 16px", borderRadius: 6, cursor: loading ? "wait" : "pointer", fontFamily: font, fontSize: 12, fontWeight: 600 }}>→</button>
        </div>
      </div>
    </div>
  );
}

// ─── MAIN ────────────────────────────────────────────────────────────────────

export default function ComplianceOps() {
  const { beacon, verif, loading, error, lastUpdated, retry, forceRefresh } = useData();
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [now, setNow] = useState(new Date());
  const [expandedPerson, setExpandedPerson] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [viewMode, setViewMode] = useState("all");

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000);
    const h = (e) => { if (e.key === "Escape") setCopilotOpen(false); if (e.key === "/" && !copilotOpen) { e.preventDefault(); setCopilotOpen(true); } };
    window.addEventListener("keydown", h);
    return () => { clearInterval(t); window.removeEventListener("keydown", h); };
  }, [copilotOpen]);

  const handleRefresh = useCallback(async () => { setRefreshing(true); await forceRefresh(); setRefreshing(false); }, [forceRefresh]);

  if (loading) return <LoadingSkeleton />;
  if (error && !beacon) return <ErrorBanner message={error} onRetry={retry} />;
  if (!beacon) return <LoadingSkeleton />;

  const portalId = beacon.portalId || "4988940";
  const lut = lastUpdated ? `${Math.round((now - lastUpdated) / 60000)}m ago` : "—";
  const daily = viewMode === "daily";
  const toggle = (n) => setExpandedPerson((p) => p === n ? null : n);

  const slGlow = glowPct(beacon.sla.historic, 80, 50);

  return (
    <div style={{ minHeight: "100vh", background: "#060a12", color: "#c0d0e0", fontFamily: fontSans, position: "relative", marginRight: copilotOpen ? 420 : 0, transition: "margin-right .3s ease" }}>
      <style>{STYLES}</style>

      {/* HEADER */}
      <div style={{ padding: "12px 24px", borderBottom: "1px solid rgba(255,255,255,0.04)", display: "flex", justifyContent: "space-between", alignItems: "center", background: "rgba(6,10,18,0.95)", backdropFilter: "blur(20px)", position: "sticky", top: 0, zIndex: 100 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ fontSize: 16, fontWeight: 700, fontFamily: font, color: "#00f0ff", letterSpacing: 2 }}>◈ OCTOPUS OPS</div>
          <button style={{ background: "rgba(0,240,255,0.1)", border: "1px solid rgba(0,240,255,0.3)", color: "#00f0ff", padding: "6px 14px", borderRadius: 4, cursor: "default", fontSize: 11, fontFamily: font, textTransform: "uppercase", letterSpacing: 1 }}>Beacon Returns</button>
          <ViewToggle value={viewMode} onChange={setViewMode} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="pulse-text" style={{ fontSize: 10, color: "#445566", fontFamily: font }}>{now.toLocaleString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" })} GMT ▸ Updated {lut}</span>
          <button onClick={handleRefresh} disabled={refreshing} title="Force refresh" style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", color: refreshing ? "#556677" : "#8899aa", padding: "4px 8px", borderRadius: 4, cursor: refreshing ? "wait" : "pointer", fontSize: 12, lineHeight: 1, transition: "transform .5s", transform: refreshing ? "rotate(360deg)" : "rotate(0deg)" }}>↻</button>
          {error && <div style={{ fontSize: 9, color: "#dc3545", fontFamily: font, padding: "2px 8px", background: "rgba(220,53,69,0.1)", borderRadius: 4 }}>Refresh failed</div>}
          <button onClick={() => setCopilotOpen(!copilotOpen)} style={{ background: copilotOpen ? "rgba(0,240,255,0.15)" : "rgba(0,240,255,0.05)", border: "1px solid rgba(0,240,255,0.3)", color: "#00f0ff", padding: "6px 14px", borderRadius: 6, cursor: "pointer", fontFamily: font, fontSize: 11, fontWeight: 600, letterSpacing: 1, animation: copilotOpen ? "copilotGlow 2s infinite" : "none" }}>◈ COPILOT {copilotOpen ? "ON" : "OFF"}</button>
        </div>
      </div>

      {/* DASHBOARD */}
      <div style={{ padding: 24, maxWidth: 1400, margin: "0 auto" }}>
        {beacon.evastoreSla.breached > 0 && (
          <div className="card flash-banner" style={{ background: "rgba(220,53,69,0.06)", border: "1px solid rgba(220,53,69,0.2)", borderRadius: 8, padding: "12px 20px", marginBottom: 20, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}><span style={{ fontSize: 18 }}>⚠</span><span style={{ color: "#dc3545", fontFamily: font, fontSize: 12, fontWeight: 600 }}>{beacon.evastoreSla.breached} EVASTORE TICKET(S) OVER SLA</span></div>
            <button onClick={() => setCopilotOpen(true)} style={{ background: "rgba(220,53,69,0.1)", border: "1px solid rgba(220,53,69,0.3)", color: "#dc3545", padding: "4px 12px", borderRadius: 4, cursor: "pointer", fontFamily: font, fontSize: 10 }}>Ask Copilot →</button>
          </div>
        )}

        <div className="card" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 24 }}>
          <MetricCard className={glowClass(beacon.snapshot.ourAction, 2, 5)} label="Our Action" value={beacon.snapshot.ourAction} color={beacon.snapshot.ourAction > 5 ? "#eab308" : "#00f0ff"} sub="Docs received + Octopus Query" />
          <MetricCard className={glowClass(beacon.snapshot.evastoreQueue, 2, 5)} label="Evastore Queue" value={beacon.snapshot.evastoreQueue} color="#22c55e" sub="Ready + Being Processed" />
          <MetricCard label="Waiting on Customer" value={beacon.snapshot.waitingOnCustomer} color="#eab308" sub="Return requested + Customer Query" />
          <MetricCard label="Closed" value={beacon.snapshot.closed.toLocaleString()} color="#334455" sub="Return Processed + Confirmed" />
        </div>

        <div className="card" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 24 }}>
          <Panel className={slGlow}><SH>SLA Health — Internal</SH><div style={{ display: "flex", gap: 12, marginBottom: 12 }}><SLABadge status="onTrack" count={beacon.sla.onTrack} /><SLABadge status="atRisk" count={beacon.sla.atRisk} /><SLABadge status="breached" count={beacon.sla.breached} /></div>{!daily && <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}><span style={{ fontSize: 10, color: "#667788", fontFamily: font }}>Historic: Met {beacon.sla.met} · Missed {beacon.sla.missed}</span><span style={{ fontSize: 14, fontWeight: 700, color: beacon.sla.historic >= 80 ? "#22c55e" : "#eab308", fontFamily: font }}>{beacon.sla.historic}%</span></div>}</Panel>
          <Panel><SH>Pipeline Efficiency</SH><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}><div><div style={{ fontSize: 24, fontWeight: 700, color: "#22c55e", fontFamily: font }}>{beacon.efficiency.firstPass}%</div><div style={{ fontSize: 9, color: "#667788", fontFamily: font }}>FIRST PASS</div></div><div><div style={{ fontSize: 24, fontWeight: 700, color: beacon.efficiency.queryRate > 15 ? "#dc3545" : "#22c55e", fontFamily: font }}>{beacon.efficiency.queryRate}%</div><div style={{ fontSize: 9, color: "#667788", fontFamily: font }}>QUERY RATE</div></div><div><div style={{ fontSize: 24, fontWeight: 700, color: "#00f0ff", fontFamily: font }}>{beacon.efficiency.evaTurnaround}d</div><div style={{ fontSize: 9, color: "#667788", fontFamily: font }}>EVA TURNAROUND</div></div></div></Panel>
        </div>

        <ActionRequiredSection actionRequired={beacon.actionRequired} approachingSLA={beacon.approachingSLA} portalId={portalId} />

        <div className="card" style={{ display: "grid", gridTemplateColumns: daily ? "1fr" : "1fr 1fr 1fr", gap: 12, marginBottom: 24 }}>
          <div><BacklogAge backlog={beacon.backlog} /></div>
          {!daily && <div><ThroughputVelocity weeklyTrend={beacon.weeklyTrend} /></div>}
          {!daily && <div><CapacityForecast ourAction={beacon.snapshot.ourAction} weeklyTrend={beacon.weeklyTrend} /></div>}
        </div>

        {!daily && (() => {
          const CLOSED_NAMES = ["Return Processed", "Confirm delivered or destroyed", "Delivery failed"];
          const activeStages = (beacon.stages || []).filter((s) => !CLOSED_NAMES.includes(s.name) && s.count > 0).sort((a, b) => b.count - a.count);
          const totalOpen = activeStages.reduce((s, x) => s + x.count, 0);
          const totalClosed = beacon.snapshot.closed;
          const totalAll = totalOpen + totalClosed;
          const closedPct = totalAll > 0 ? Math.round((totalClosed / totalAll) * 100) : 0;
          const WAITING_S = ["Return requested", "Customer Query"];
          const EVA_S = ["Ready to be processed", "Being Processed (Evastore)"];
          const stageColor = (name) => WAITING_S.includes(name) ? "#eab308" : EVA_S.includes(name) ? "#22c55e" : "#00f0ff";
          const stageData = activeStages.map((s) => ({ ...s, fill: stageColor(s.name) }));
          const chartH = Math.max(140, activeStages.length * 28 + 30);

          const internal = beacon.team.internal || [];
          const eva = beacon.team.evastore || [];
          const workload = [];
          for (const p of internal) workload.push({ name: p.name.split(" ")[0], value: p.done30d, color: p.name.includes("Sahana") ? "#00f0ff" : "#8b5cf6" });
          for (const p of eva) workload.push({ name: p.name.split(" ")[0], value: p.done30d, color: "#22c55e" });
          const totalWork = workload.reduce((s, w) => s + w.value, 0);

          return (
            <div className="card" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 24 }}>
              <WeeklyTrendChart data={beacon.weeklyTrend} chartId="beacon" />

              <div style={{ background: panelBg, border: panelBorder, borderRadius: 8, padding: 18 }}>
                <SH>Active Stages</SH>
                <ResponsiveContainer width="100%" height={chartH}>
                  <BarChart data={stageData} layout="vertical" margin={{ left: 0, right: 40, top: 0, bottom: 0 }}>
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="name" width={170} tick={{ fontSize: 10, fill: "#8899aa", fontFamily: font }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={ttStyle} cursor={{ fill: "rgba(255,255,255,0.03)" }} />
                    <Bar dataKey="count" radius={[0, 3, 3, 0]} barSize={14} label={{ position: "right", fill: "#8899aa", fontSize: 10, fontFamily: font }}>
                      {stageData.map((s, i) => <Cell key={i} fill={s.fill} fillOpacity={0.7} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <div style={{ fontSize: 10, color: "#556677", fontFamily: font, marginTop: 6 }}>Total open: <span style={{ color: "#00f0ff" }}>{totalOpen}</span> · Closed: {totalClosed.toLocaleString()} ({closedPct}%)</div>
              </div>

              <div style={{ background: panelBg, border: panelBorder, borderRadius: 8, padding: 18 }}>
                <SH>Workload Distribution (30d)</SH>
                {totalWork > 0 ? (<>
                  <ResponsiveContainer width="100%" height={180}>
                    <PieChart>
                      <Pie data={workload} cx="50%" cy="50%" innerRadius={40} outerRadius={70} paddingAngle={3} dataKey="value" label={({ name, value }) => `${name} ${value}`} labelLine={false}>
                        {workload.map((w, i) => <Cell key={i} fill={w.color} />)}
                      </Pie>
                      <Tooltip contentStyle={ttStyle} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap", marginTop: 4 }}>
                    {workload.map((w) => <span key={w.name} style={{ fontSize: 9, color: w.color, fontFamily: font }}>● {w.name} ({w.value})</span>)}
                  </div>
                </>) : <div style={{ fontSize: 11, color: "#445566", fontFamily: font, padding: "20px 0", textAlign: "center" }}>No completion data</div>}
              </div>
            </div>
          );
        })()}

        <VolumeCards volume={beacon.volume} secondKey="handoffs" dailyOnly={daily} />

        <Panel style={{ marginBottom: 24 }}>
          <SH>Internal Team — Compliance</SH>
          <div className="scroll-x">
            {daily ? <div style={{ display: "grid", gridTemplateColumns: "180px 60px 80px 120px", gap: 4, padding: "6px 12px", fontSize: 10, fontFamily: font, color: "#445566", borderBottom: "1px solid rgba(255,255,255,0.08)", marginBottom: 6 }}><span>NAME</span><span style={{ textAlign: "center" }}>QUEUE</span><span style={{ textAlign: "center" }}>TODAY</span><span style={{ textAlign: "center" }}>PACE</span></div>
              : <div style={{ display: "grid", gridTemplateColumns: "180px 60px 70px 60px 70px 80px 80px 60px 60px", gap: 4, padding: "6px 12px", fontSize: 10, fontFamily: font, color: "#445566", borderBottom: "1px solid rgba(255,255,255,0.08)", marginBottom: 6 }}><span>NAME</span><span style={{ textAlign: "center" }}>QUEUE</span><span style={{ textAlign: "center" }}>TODAY</span><span style={{ textAlign: "center" }}>7D</span><span style={{ textAlign: "center" }}>30D</span><span style={{ textAlign: "center" }}>AVG</span><span style={{ textAlign: "center" }}>CLOSE</span><span style={{ textAlign: "center" }}>BREACH</span><span style={{ textAlign: "center" }}>SLA</span></div>}
            {beacon.team.internal.map((p) => <TeamRow key={p.name} person={p} portalId={portalId} dailyView={daily} expanded={expandedPerson === p.name} onToggle={() => toggle(p.name)} />)}
          </div>
          <div style={{ fontSize: 11, fontFamily: font, color: "#556677", letterSpacing: 1, margin: "16px 0 12px", textTransform: "uppercase" }}>Evastore Team</div>
          <div className="scroll-x">
            {beacon.team.evastore.length > 0
              ? beacon.team.evastore.map((p) => <TeamRow key={p.name} person={p} isEva portalId={portalId} dailyView={daily} expanded={expandedPerson === p.name} onToggle={() => toggle(p.name)} />)
              : <div style={{ fontSize: 11, color: "#445566", fontFamily: font, padding: "8px 12px" }}>No Evastore team activity detected</div>}
          </div>
        </Panel>

        {!daily && (<Panel style={{ marginBottom: 24 }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}><SH>Recently Completed</SH><div style={{ fontSize: 12, fontFamily: font }}>Week: <span style={{ color: "#00f0ff", fontWeight: 600 }}>{beacon.volume.week.handoffs}</span> <span style={{ color: "#556677" }}>·</span> Month: <span style={{ color: "#00f0ff", fontWeight: 600 }}>{beacon.volume.month.handoffs}</span></div></div><div className="scroll-x"><div style={{ display: "grid", gridTemplateColumns: "1fr 140px 120px 60px 80px", gap: 4, padding: "4px 12px", fontSize: 9, fontFamily: font, color: "#445566", borderBottom: "1px solid rgba(255,255,255,0.04)", marginBottom: 4 }}><span>CUSTOMER</span><span>BY</span><span>STAGE</span><span style={{ textAlign: "center" }}>DAYS</span><span style={{ textAlign: "center" }}>HUBSPOT</span></div>{(beacon.recentCompletions || []).map((c) => (<div key={c.id} style={{ display: "grid", gridTemplateColumns: "1fr 140px 120px 60px 80px", gap: 4, padding: "6px 12px", fontSize: 11, fontFamily: font, background: "rgba(255,255,255,0.015)", borderRadius: 4, marginBottom: 1 }}><span style={{ color: "#c0d0e0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.customer}</span><span style={{ color: "#8899aa" }}>{c.by}</span><span style={{ color: "#667788", fontSize: 10 }}>{c.stage}</span><span style={{ color: c.days > 5 ? "#dc3545" : "#8899aa", textAlign: "center" }}>{c.days}d</span><span style={{ textAlign: "center" }}><HSLink portalId={portalId} ticketId={c.id} /></span></div>))}</div></Panel>)}

        <div className="card" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 24 }}>
          <Panel><SH>Evastore SLA</SH><div style={{ display: "flex", gap: 12 }}><SLABadge status="onTrack" count={beacon.evastoreSla.onTrack} /><SLABadge status="atRisk" count={beacon.evastoreSla.atRisk} /><SLABadge status="breached" count={beacon.evastoreSla.breached} /></div><div style={{ marginTop: 12, fontSize: 14, fontWeight: 700, color: beacon.evastoreSla.compliance >= 60 ? "#eab308" : "#dc3545", fontFamily: font }}>{beacon.evastoreSla.compliance}% compliance</div></Panel>
          <Panel><SH>Winback</SH><div style={{ display: "flex", gap: 16, alignItems: "baseline" }}><div><span style={{ fontSize: 24, fontWeight: 700, color: "#eab308", fontFamily: font }}>{beacon.winback.rate}%</span><span style={{ fontSize: 10, color: "#667788", fontFamily: font, marginLeft: 4 }}>rate</span></div><div style={{ fontSize: 10, color: "#667788", fontFamily: font }}>Won {beacon.winback.won} · Lost {beacon.winback.lost} · Pending {beacon.winback.pending}</div></div></Panel>
        </div>

        <EvastoreBreachedList tickets={beacon.evastoreBreachedTickets} portalId={portalId} />
        {!daily && <StageTimeAnalysis stageTime={beacon.stageTime} />}
      </div>

      <CopilotPanel data={{ beacon, verif }} visible={copilotOpen} onClose={() => setCopilotOpen(false)} expandedPerson={expandedPerson} />
    </div>
  );
}
