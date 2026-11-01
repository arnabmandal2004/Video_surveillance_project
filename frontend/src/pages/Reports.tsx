import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api";
import type { AnalysisReport } from "../types";

export default function Reports() {
    const [report, setReport] = useState<AnalysisReport | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        let alive = true;
        api.getCurrentVideo().then(video => video?.status === "completed" ? api.getVideoReport(video.id) : null).then(value => { if (alive) setReport(value); }).catch(cause => { if (alive) setError(cause instanceof Error ? cause.message : "Could not load report."); });
        return () => { alive = false; };
    }, []);
    return <div className="page-stack">
        <div className="page-heading"><div className="eyebrow"><span className="eyebrow-mark"/> REVIEW & EXPORT</div><h1>Analysis reports<span className="heading-period">.</span></h1><p>Inspect the generated evidence and download the structured result.</p></div>
        {error && <div className="inline-notice notice-error"><span className="notice-icon">!</span><div><strong>Report unavailable</strong><p>{error}</p></div></div>}
        {!report ? <section className="panel"><div className="empty-state"><div className="empty-icon">▤</div><strong>No generated report yet</strong><span>Complete a video analysis to review annotated footage and export its JSON report.</span><Link to="/analysis" className="button button-primary">Analyze a video →</Link></div></section> : <>
            <section className="panel report-summary"><div className="report-title-row"><div><div className="eyebrow">COMPLETED ANALYSIS · VIDEO {report.video_id}</div><h2>{report.filename}</h2><p>Generated surveillance analysis report</p></div><div className="report-actions"><a className="button button-secondary" href={api.getReportUrl(report.video_id)} target="_blank" rel="noreferrer">Preview JSON ↗</a><a className="button button-primary" href={api.getReportUrl(report.video_id)} download>↓ &nbsp;Download JSON</a></div></div><div className="report-facts"><Fact label="Duration" value={`${report.video.duration_seconds.toFixed(2)} sec`}/><Fact label="Frames analyzed" value={report.video.frames.toLocaleString()}/><Fact label="Scene context" value={report.context_assessment?.expected_shooting_range_detected ? "Shooting range" : "Unverified"}/><Fact label="Events" value={String(report.totals.events)}/></div></section>
            <section className="panel"><div className="panel-heading"><div><div className="eyebrow">ANNOTATED SOURCE</div><h2>Tracked video</h2></div><span className="panel-note">YOLO detection · BoT-SORT tracking</span></div><video className="analysis-video report-video" controls preload="metadata" src={api.getAnnotatedVideoUrl(report.video_id)} /></section>
            <section className="panel"><div className="panel-heading"><div><div className="eyebrow">SCENE ASSESSMENT</div><h2>Threat context</h2></div></div><div className="empty-inline">{report.context_assessment?.expected_shooting_range_detected ? "A shooting range was detected from persistent tire-backstop evidence. Firearm detections are treated as expected use in this clip." : "The scene context is unverified. Potential threats require operator review."}</div></section>
        </>}
    </div>;
}

function Fact({label,value}:{label:string;value:string}) { return <div><span>{label}</span><strong>{value}</strong></div>; }
