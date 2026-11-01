import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api";
import type { AnalysisReport } from "../types";

export default function Analytics() {
    const [report, setReport] = useState<AnalysisReport | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        let alive = true;
        api.getCurrentVideo().then(video => video?.status === "completed" ? api.getVideoReport(video.id) : null).then(value => { if (alive) setReport(value); }).catch(cause => { if (alive) setError(cause instanceof Error ? cause.message : "Could not load report."); });
        return () => { alive = false; };
    }, []);

    return <div className="page-stack">
        <div className="page-heading page-heading-row"><div><div className="eyebrow"><span className="eyebrow-mark"/> MODEL OUTPUT</div><h1>Analytics<span className="heading-period">.</span></h1><p>Explore detections and activity from your latest analyzed clip.</p></div>{report && <Link className="button button-secondary" to="/reports">Open full report <span>→</span></Link>}</div>
        {error && <div className="inline-notice notice-error"><span className="notice-icon">!</span><div><strong>Could not load analytics</strong><p>{error}</p></div></div>}
        {!report ? <section className="panel"><div className="empty-state"><div className="empty-icon">⌁</div><strong>No analysis data yet</strong><span>Upload and analyze a video to see track and class statistics here.</span><Link to="/analysis" className="button button-primary">Go to video analysis →</Link></div></section> : <>
            <section className="metric-grid analytics-metrics">
                <Metric label="Video duration" value={`${report.video.duration_seconds.toFixed(1)}s`} detail="Analyzed footage"/>
                <Metric label="Frames analyzed" value={report.video.frames.toLocaleString()} detail="Source video frames"/>
                <Metric label="Video length" value={`${report.video.duration_seconds.toFixed(1)}s`} detail={`${report.video.frames.toLocaleString()} total frames`}/>
                <Metric label="Detected events" value={report.totals.events} detail="Rule-based event flags"/>
            </section>
            <section className="content-grid analytics-content">
                <article className="panel"><div className="panel-heading"><div><div className="eyebrow">SCENE ASSESSMENT</div><h2>Expected-use context</h2></div></div>
                    <div className="empty-inline">{report.context_assessment?.expected_shooting_range_detected ? "Shooting range detected. Firearm matches are treated as expected use." : "No expected-use context was verified. Review potential threat findings."}</div>
                </article>
                <article className="panel"><div className="panel-heading"><div><div className="eyebrow">CLIP DETAILS</div><h2>Video profile</h2></div></div>
                    <Info label="Source file" value={report.filename}/><Info label="Frame rate" value={`${report.video.fps.toFixed(2)} fps`}/><Info label="Resolution" value={report.video.width && report.video.height ? `${report.video.width} × ${report.video.height}` : "Not reported"}/><Info label="Expected-use context" value={report.context_assessment?.expected_shooting_range_detected ? "Shooting range" : "Unverified"}/><Info label="Processing status" value={report.status}/>
                </article>
            </section>
            <section className="panel"><div className="panel-heading"><div><div className="eyebrow">EVENT CLASSIFICATION</div><h2>Events detected</h2></div><span className="panel-note">Based on the configured rules</span></div>
                {Object.entries(report.events).length ? <div className="class-grid">{Object.entries(report.events).map(([name, count]) => <div className="class-tile" key={name}><span className="class-glyph glyph-2">◷</span><span className="class-copy"><strong>{count}</strong><small>{name.replace(/_/g, " ")}</small></span></div>)}</div> : <div className="empty-inline">No security events were reported for this clip.</div>}
            </section>
        </>}
    </div>;
}

function Metric({ label, value, detail }: {label:string; value:string|number; detail:string}) { return <article className="metric-card"><div className="metric-info"><span>{label}</span><strong>{value}</strong><small>{detail}</small></div><span className="metric-arrow">↗</span></article>; }
function Info({label,value}:{label:string;value:string}) { return <div className="info-row"><span>{label}</span><strong title={value}>{value}</strong></div>; }
