import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api";
import SceneAssessment from "../components/SceneAssessment";
import { findingName } from "../utils/operatorText";
import type { AnalysisReport } from "../types";

export default function Analytics() {
    const [report, setReport] = useState<AnalysisReport | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        let alive = true;
        api.getCurrentVideo().then(video => video?.status === "completed" ? api.getVideoReport(video.id) : null).then(value => { if (alive) setReport(value); }).catch(() => { if (alive) setError("The video summary could not be loaded. Refresh the page and try again."); });
        return () => { alive = false; };
    }, []);

    return <div className="page-stack">
        <div className="page-heading page-heading-row"><div><div className="eyebrow"><span className="eyebrow-mark"/> VIDEO SUMMARY</div><h1>Insights<span className="heading-period">.</span></h1><p>A quick summary of the latest recording and the moments flagged for review.</p></div>{report && <Link className="button button-secondary" to="/reports">Review video <span>→</span></Link>}</div>
        {error && <div className="inline-notice notice-error"><span className="notice-icon">!</span><div><strong>Could not load analytics</strong><p>{error}</p></div></div>}
        {!report ? <section className="panel"><div className="empty-state"><div className="empty-icon">⌁</div><strong>No video summary yet</strong><span>Choose a video to see its length, possible concerns, and scene estimate.</span><Link to="/analysis" className="button button-primary">Choose a video →</Link></div></section> : <>
            <section className="metric-grid analytics-metrics">
                <Metric label="Video length" value={`${report.video.duration_seconds.toFixed(1)} sec`} detail="Recording checked"/>
                <Metric label="Frames checked" value={report.video.frames.toLocaleString()} detail="Frames reviewed by the system"/>
                <Metric label="Possible concerns" value={report.totals.events} detail="Moments to review"/>
            </section>
            <section className="content-grid analytics-content">
                <article className="panel"><div className="panel-heading"><div><div className="eyebrow">SETTING & CONTEXT</div><h2>What the scene may show</h2></div></div>
                    <SceneAssessment assessment={report.context_assessment} />
                </article>
                <article className="panel"><div className="panel-heading"><div><div className="eyebrow">CLIP DETAILS</div><h2>Video profile</h2></div></div>
                    <Info label="File name" value={report.filename}/><Info label="Video size" value={report.video.width && report.video.height ? `${report.video.width} × ${report.video.height}` : "Not reported"}/><Info label="Scene estimate" value={report.context_assessment?.scene && report.context_assessment.scene !== "unavailable" ? report.context_assessment.scene : "Unavailable"}/><Info label="Review status" value={report.status === "completed" ? "Ready" : report.status}/>
                </article>
            </section>
            <section className="panel"><div className="panel-heading"><div><div className="eyebrow">MOMENTS TO CHECK</div><h2>Possible concerns</h2></div></div>
                {Object.entries(report.events).length ? <div className="class-grid">{Object.entries(report.events).map(([name, count]) => <div className="class-tile" key={name}><span className="class-glyph glyph-2">◷</span><span className="class-copy"><strong>{count}</strong><small>{findingName(name)}</small></span></div>)}</div> : <div className="empty-inline">No possible concerns were flagged. Automated checks can miss activity, so review important footage.</div>}
            </section>
        </>}
    </div>;
}

function Metric({ label, value, detail }: {label:string; value:string|number; detail:string}) { return <article className="metric-card"><div className="metric-info"><span>{label}</span><strong>{value}</strong><small>{detail}</small></div><span className="metric-arrow">↗</span></article>; }
function Info({label,value}:{label:string;value:string}) { return <div className="info-row"><span>{label}</span><strong title={value}>{value}</strong></div>; }
