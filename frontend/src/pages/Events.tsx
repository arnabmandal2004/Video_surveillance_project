import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api";
import { findingDetails, findingName, priorityName } from "../utils/operatorText";
import type { EventItem } from "../types";

export default function Events() {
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
            return api.getVideoEvents(video.id).then(rows => { if (alive) setEvents(rows); });
        }).catch(() => { if (alive) setError("The video timeline could not be loaded. Refresh the page and try again."); }).finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, []);
    return <div className="page-stack">
        <div className="page-heading"><div className="eyebrow"><span className="eyebrow-mark"/> VIDEO REVIEW</div><h1>Timeline<span className="heading-period">.</span></h1><p>See when possible concerns appeared in the latest recording.</p></div>
        <section className="panel">
            <div className="panel-heading"><div><div className="eyebrow">LATEST RECORDING</div><h2>{videoName || "Activity sequence"}</h2></div><span className="panel-note">{events.length} moment{events.length === 1 ? "" : "s"} flagged</span></div>
            {loading ? <div className="skeleton-list"><i/><i/><i/></div> : error ? <div className="empty-state small"><div className="empty-icon">!</div><strong>Could not load the timeline</strong><span>{error}</span></div> : !videoId ? <Empty/> : !events.length ? <div className="empty-state small"><div className="quiet-check">✓</div><strong>No moments were flagged</strong><span>No possible concerns were found. Automated checks can miss activity, so review important footage.</span></div> : <div className="timeline-list">{events.map((event, index) => <article className="timeline-row" key={event.id}><div className="timeline-axis"><span className={`timeline-dot ${event.severity}`}/>{index < events.length - 1 && <i/>}</div><div className="timeline-content"><div className="timeline-title"><div><strong>{findingName(event.event_type)}</strong><small>{findingDetails(event.event_type)}</small></div><span className={`severity ${event.severity}`}>{priorityName(event.severity)}</span></div><div className="timeline-meta"><span className="time-stamp">◷ &nbsp;{event.timestamp.toFixed(2)} seconds into the video</span><Link to="/analysis">Open video to review →</Link></div></div></article>)}</div>}
        </section>
        {videoId && <div className="page-end-link"><Link to="/analysis">Back to analyzed video <span>→</span></Link></div>}
    </div>;
}

function Empty() { return <div className="empty-state"><div className="empty-icon">◷</div><strong>No recording to show yet</strong><span>Choose a video to look for possible concerns.</span><Link to="/analysis" className="button button-primary">Choose a video →</Link></div>; }
