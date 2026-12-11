import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api";
import SceneAssessment from "../components/SceneAssessment";
import { findingName, videoStatusName } from "../utils/operatorText";
import type { AlertItem, AnalysisReport, EventItem, Video } from "../types";

export default function Dashboard() {
    const [video, setVideo] = useState<Video | null>(null);
    const [report, setReport] = useState<AnalysisReport | null>(null);
    const [events, setEvents] = useState<EventItem[]>([]);
    const [alerts, setAlerts] = useState<AlertItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        let cancelled = false;
        async function load() {
            try {
                setLoading(true);
                setError("");
                setAlerts([]);
                // The dashboard is database-driven: always show the newest
                // persisted video, with an empty state when the library is empty.
                const current = await api.getLatestVideo();
                if (!current) {
                    setVideo(null); setReport(null); setEvents([]); setAlerts([]);
                    localStorage.removeItem("sentinelai_last_video_id");
                    return;
                }
                const id = current.id;
                if (cancelled) return;
                setVideo(current);
                localStorage.setItem("sentinelai_last_video_id", String(id));
                if (current.status === "completed") {
                    const [reportData, eventData] = await Promise.all([api.getVideoReport(id), api.getVideoEvents(id)]);
                    if (cancelled) return;
                    setReport(reportData);
                    setEvents(eventData);
                    setAlerts(eventData
                        .filter(event => event.severity === "critical" || event.severity === "warning")
                        .map(event => ({
                            id: event.id,
                            video_id: id,
                            type: event.event_type,
                            severity: event.severity,
                            timestamp: event.timestamp,
                            track_id: event.track_id,
                            status: "active",
                        })));
                }
            } catch (cause) {
                if (!cancelled && cause instanceof Error && cause.message.includes("404")) {
                    localStorage.removeItem("sentinelai_last_video_id");
                    setVideo(null);
                    setReport(null);
                    setEvents([]);
                    setAlerts([]);
                } else if (!cancelled) {
                    setError("The monitoring service could not be reached. Refresh the page or contact your system support person.");
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        }
        void load();
        return () => { cancelled = true; };
    }, []);

    const reviewCount = events.filter(event => event.severity === "critical" || event.severity === "warning").length;

    return <div className="page-stack">
        <div className="page-heading page-heading-row">
            <div><div className="eyebrow"><span className="eyebrow-mark"/> SECURITY OPERATIONS</div><h1>Security overview<span className="heading-period">.</span></h1><p>Your surveillance workspace at a glance.</p></div>
            <Link className="button button-primary" to="/analysis"><span className="button-plus">+</span> Analyze a video</Link>
        </div>

        {error && <div className="inline-notice notice-error"><span className="notice-icon">!</span><div><strong>Workspace temporarily unavailable</strong><p>{error}</p></div></div>}

        <section className="metric-grid" aria-label="Latest analysis statistics">
            <Metric label="Video duration" value={report ? `${report.video.duration_seconds.toFixed(1)}s` : "—"} detail="Analyzed footage" icon="track" tone="violet" />
            <Metric label="Frames checked" value={report ? report.video.frames.toLocaleString() : "—"} detail="From the latest recording" icon="people" tone="blue" />
            <Metric label="Possible concerns" value={report ? report.totals.events : "—"} detail="Moments flagged for review" icon="event" tone="teal" />
            <Metric label="Need your attention" value={reviewCount} detail="Alerts to check" icon="vehicle" tone={reviewCount ? "amber" : "rose"} />
        </section>

        <section className="dashboard-grid">
            <article className="panel latest-panel">
                <div className="panel-heading"><div><div className="eyebrow">LATEST RECORDING</div><h2>Video review</h2></div>{video && <span className={`status-pill ${video.status}`}><i/>{videoStatusName(video.status)}</span>}</div>
                {loading ? <div className="skeleton-block"/> : report && video ? <>
                    <div className="video-preview-card">
                        <img src={api.getVideoPreviewUrl(video.id)} alt="First frame from the analyzed surveillance video" onError={event => { event.currentTarget.style.display = "none"; }} />
                        <div className="preview-shade"/><div className="preview-copy"><span className="preview-label"><i/> VIDEO CHECK COMPLETE</span><strong>{video.filename}</strong><small>{report.video.duration_seconds.toFixed(1)} sec <b>·</b> {report.video.frames.toLocaleString()} frames checked</small></div>
                        <Link className="preview-open" to="/analysis" aria-label="Open video analysis">↗</Link>
                    </div>
                    <div className="latest-footer"><span><span className="mini-pulse"/> Objects checked <b>·</b> Possible concerns flagged <b>·</b> Please review</span><Link to="/reports">Review video <span>→</span></Link></div>
                </> : video?.status === "processing" ? <div className="empty-state compact"><div className="loader-ring"/><strong>Checking the recording</strong><span>Return to the video page to see when the review is complete.</span><Link className="button button-secondary" to="/analysis">View progress</Link></div> : <div className="empty-state"><div className="empty-icon">▧</div><strong>{video?.status === "failed" ? "This recording could not be checked" : "Your workspace is ready"}</strong><span>{video?.status === "failed" ? "Try another recording or contact your system support person." : "Choose a recording to check for possible safety concerns."}</span><Link className="button button-primary" to="/analysis">Choose a video <span>→</span></Link></div>}
            </article>

            <article className="panel activity-panel">
                <div className="panel-heading"><div><div className="eyebrow">ACTIVITY FEED</div><h2>Recent alerts</h2></div><Link className="text-link" to="/alerts">View all <span>→</span></Link></div>
                {loading ? <div className="skeleton-list"><i/><i/><i/></div> : alerts.length ? <div className="activity-list">{alerts.slice(0, 5).map(alert => <div className="activity-row" key={alert.id}><span className={`activity-symbol ${alert.severity}`}>{alert.severity === "critical" ? "!" : "↗"}</span><span className="activity-main"><strong>{findingName(alert.type)}</strong><small>{alert.timestamp.toFixed(1)} sec into the video</small></span><span className={`severity-tag ${alert.severity}`}>{alert.severity === "critical" ? "HIGH PRIORITY" : "REVIEW"}</span></div>)}</div> : <div className="empty-state small"><div className="quiet-check">✓</div><strong>No alerts to review</strong><span>No possible concerns were flagged in the latest recording.</span></div>}
                <Link className="activity-bottom-link" to="/events">Open event timeline <span>→</span></Link>
            </article>
        </section>

        <section className="panel object-panel">
            <div className="panel-heading"><div><div className="eyebrow">SETTING & CONTEXT</div><h2>What the scene may show</h2></div></div>
            {report ? <SceneAssessment assessment={report.context_assessment} /> : <div className="empty-inline">Upload a video to generate a scene summary and context review.</div>}
        </section>

        <div className="dashboard-footnote"><span>Computer-generated alerts can be wrong or miss activity. Check the footage before taking action.</span><Link to="/settings">Email alerts & help <span>→</span></Link></div>
    </div>;
}

function Metric({ label, value, detail, icon, tone }: { label: string; value: number | string; detail: string; icon: string; tone: string }) {
    return <article className="metric-card"><div className={`metric-icon ${tone}`} aria-hidden="true">{icon === "people" ? "♙" : icon === "vehicle" ? "◈" : icon === "track" ? "⌁" : "◷"}</div><div className="metric-info"><span>{label}</span><strong>{value}</strong><small>{detail}</small></div><span className="metric-arrow">↗</span></article>;
}
