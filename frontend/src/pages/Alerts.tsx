import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api";
import type { EventItem } from "../types";

const format = (value: string) => value.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

export default function Alerts() {
    const [events, setEvents] = useState<EventItem[]>([]);
    const [videoId, setVideoId] = useState<number | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    useEffect(() => {
        let alive = true;
        api.getCurrentVideo().then(video => {
            if (!alive || !video || video.status !== "completed") return null;
            setVideoId(video.id);
            return api.getVideoEvents(video.id).then(rows => { if (alive) setEvents(rows.filter(item => item.severity === "critical" || item.severity === "warning")); });
        }).catch(cause => { if (alive) setError(cause instanceof Error ? cause.message : "Could not load alerts."); }).finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, []);
    const critical = events.filter(item => item.severity === "critical").length;
    const warning = events.filter(item => item.severity === "warning").length;
    return <div className="page-stack">
        <div className="page-heading"><div className="eyebrow"><span className="eyebrow-mark"/> OPERATOR REVIEW</div><h1>Alerts<span className="heading-period">.</span></h1><p>Review activity that may need attention in the latest video.</p></div>
        <section className="metric-grid alert-metrics"><Mini label="Total alerts" value={events.length}/><Mini label="Critical" value={critical}/><Mini label="Warnings" value={warning}/><Mini label="Source video" value={videoId ? `#${videoId}` : "—"}/></section>
        <section className="panel"><div className="panel-heading"><div><div className="eyebrow">LATEST VIDEO</div><h2>Priority activity</h2></div><span className="panel-note">Critical and warning severity</span></div>
            {loading ? <div className="skeleton-list"><i/><i/><i/></div> : error ? <div className="empty-state small"><div className="empty-icon">!</div><strong>Could not load alerts</strong><span>{error}</span></div> : !videoId ? <div className="empty-state small"><div className="empty-icon">!</div><strong>No video selected</strong><span>Analyze footage to see its alerts here.</span><Link to="/analysis" className="button button-primary">Analyze a video →</Link></div> : !events.length ? <div className="empty-state small"><div className="quiet-check">✓</div><strong>All clear for this clip</strong><span>No warning or critical events were reported.</span></div> : <div className="event-table"><div className="event-table-head"><span>EVENT</span><span>TRACK</span><span>VIDEO TIME</span><span>SEVERITY</span></div>{events.map(event => <div className="event-table-row" key={event.id}><div className="table-event-name"><span className={`activity-symbol ${event.severity}`}>{event.severity === "critical" ? "!" : "↗"}</span><span><strong>{format(event.event_type)}</strong><small>{event.message ?? "Rule match"}</small></span></div><span className="table-cell">{event.track_id ?? "—"}</span><span className="table-cell">{event.timestamp.toFixed(2)} sec</span><span><span className={`severity ${event.severity}`}>{event.severity}</span></span></div>)}</div>}
        </section>
        <div className="page-end-link"><span>Alerts are rule-based indicators and should be reviewed by an operator.</span><Link to="/events">Open all events <span>→</span></Link></div>
    </div>;
}

function Mini({label,value}:{label:string;value:string|number}) { return <article className="metric-card mini-metric"><div className="metric-info"><span>{label}</span><strong>{value}</strong></div></article>; }
