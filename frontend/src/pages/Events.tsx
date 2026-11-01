import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api";
import type { EventItem } from "../types";

const format = (value: string) => value.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

export default function Events() {
    const [events, setEvents] = useState<EventItem[]>([]);
    const [videoId, setVideoId] = useState<number | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    useEffect(() => {
        let alive = true;
        api.getCurrentVideo().then(video => {
            if (!alive || !video || video.status !== "completed") return null;
            setVideoId(video.id);
            return api.getVideoEvents(video.id).then(rows => { if (alive) setEvents(rows); });
        }).catch(cause => { if (alive) setError(cause instanceof Error ? cause.message : "Could not load events."); }).finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, []);
    return <div className="page-stack">
        <div className="page-heading"><div className="eyebrow"><span className="eyebrow-mark"/> VIDEO INTELLIGENCE</div><h1>Event timeline<span className="heading-period">.</span></h1><p>Rule-based activity detected in your latest analyzed video.</p></div>
        <section className="panel">
            <div className="panel-heading"><div><div className="eyebrow">{videoId ? `VIDEO ${videoId}` : "LATEST VIDEO"}</div><h2>Activity sequence</h2></div><span className="panel-note">{events.length} event{events.length === 1 ? "" : "s"}</span></div>
            {loading ? <div className="skeleton-list"><i/><i/><i/></div> : error ? <div className="empty-state small"><div className="empty-icon">!</div><strong>Could not load the event timeline</strong><span>{error}</span></div> : !videoId ? <Empty/> : !events.length ? <div className="empty-state small"><div className="quiet-check">✓</div><strong>No events detected</strong><span>There are no rule-based events for this video.</span></div> : <div className="timeline-list">{events.map((event, index) => <article className="timeline-row" key={event.id}><div className="timeline-axis"><span className={`timeline-dot ${event.severity}`}/>{index < events.length - 1 && <i/>}</div><div className="timeline-content"><div className="timeline-title"><div><strong>{format(event.event_type)}</strong><small>{event.message ?? `Track ${event.track_id ?? "—"} matched a configured event rule.`}</small></div><span className={`severity ${event.severity}`}>{event.severity}</span></div><div className="timeline-meta"><span className="time-stamp">◷ &nbsp;{event.timestamp.toFixed(2)} sec</span><span>Track <b>{event.track_id ?? "—"}</b></span><span>Confidence <b>{(event.confidence * 100).toFixed(0)}%</b></span></div></div></article>)}</div>}
        </section>
        {videoId && <div className="page-end-link"><Link to="/analysis">Back to analyzed video <span>→</span></Link></div>}
    </div>;
}

function Empty() { return <div className="empty-state"><div className="empty-icon">◷</div><strong>Start with a video</strong><span>Run analysis to build an event timeline from tracked activity.</span><Link to="/analysis" className="button button-primary">Analyze a video →</Link></div>; }
