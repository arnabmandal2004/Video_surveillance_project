import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api";
import { findingDetails, findingName, priorityName } from "../utils/operatorText";
import type { EventItem } from "../types";

export default function Alerts() {
    const [events, setEvents] = useState<EventItem[]>([]);
    const [videoId, setVideoId] = useState<number | null>(null);
    const [videoName, setVideoName] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    useEffect(() => {
        let alive = true;
        api.getCurrentVideo().then(video => {
            if (!alive || !video || video.status !== "completed") return null;
            setVideoId(video.id);
            setVideoName(video.filename);
            return api.getVideoEvents(video.id).then(rows => { if (alive) setEvents(rows.filter(item => item.severity === "critical" || item.severity === "warning")); });
        }).catch(() => { if (alive) setError("Alerts could not be loaded. Refresh the page and try again."); }).finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, []);
    const critical = events.filter(item => item.severity === "critical").length;
    const warning = events.filter(item => item.severity === "warning").length;
    return <div className="page-stack">
        <div className="page-heading"><div className="eyebrow"><span className="eyebrow-mark"/> REVIEW NEEDED</div><h1>Alerts<span className="heading-period">.</span></h1><p>Check these video moments and decide whether they need action.</p></div>
        <section className="metric-grid alert-metrics"><Mini label="Total alerts" value={events.length}/><Mini label="High priority" value={critical}/><Mini label="Needs review" value={warning}/><Mini label="Recording" value={videoName || "—"}/></section>
        <section className="panel"><div className="panel-heading"><div><div className="eyebrow">LATEST RECORDING</div><h2>Moments to review</h2></div><span className="panel-note">Computer-flagged events need human confirmation</span></div>
            {loading ? <div className="skeleton-list"><i/><i/><i/></div> : error ? <div className="empty-state small"><div className="empty-icon">!</div><strong>Could not load alerts</strong><span>{error}</span></div> : !videoId ? <div className="empty-state small"><div className="empty-icon">!</div><strong>No video to review yet</strong><span>Upload a recording to see any moments flagged for attention.</span><Link to="/analysis" className="button button-primary">Choose a video →</Link></div> : !events.length ? <div className="empty-state small"><div className="quiet-check">✓</div><strong>No moments were flagged</strong><span>The system found no possible concerns in this clip. This does not guarantee that nothing was missed.</span></div> : <div className="event-table"><div className="event-table-head"><span>POSSIBLE CONCERN</span><span>VIDEO TIME</span><span>REVIEW PRIORITY</span></div>{events.map(event => <div className="event-table-row" key={event.id}><div className="table-event-name"><span className={`activity-symbol ${event.severity}`}>{event.severity === "critical" ? "!" : "↗"}</span><span><strong>{findingName(event.event_type)}</strong><small>{findingDetails(event.event_type)}</small></span></div><span className="table-cell">{event.timestamp.toFixed(2)} sec</span><span><span className={`severity ${event.severity}`}>{priorityName(event.severity)}</span></span></div>)}</div>}
        </section>
        <div className="page-end-link"><span>Alerts are suggestions from automated video checks, not confirmed incidents.</span><Link to="/events">View the full timeline <span>→</span></Link></div>
    </div>;
}

function Mini({label,value}:{label:string;value:string|number}) { return <article className="metric-card mini-metric"><div className="metric-info"><span>{label}</span><strong>{value}</strong></div></article>; }
