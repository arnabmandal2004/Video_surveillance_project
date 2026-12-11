import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api";
import SceneAssessment from "../components/SceneAssessment";
import { findingName } from "../utils/operatorText";
import type { AnalysisReport } from "../types";

export default function Reports() {
    const [report, setReport] = useState<AnalysisReport | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        let alive = true;
        api.getCurrentVideo().then(video => video?.status === "completed" ? api.getVideoReport(video.id) : null).then(value => { if (alive) setReport(value); }).catch(() => { if (alive) setError("The video report could not be loaded. Refresh the page and try again."); });
        return () => { alive = false; };
    }, []);
    return <div className="page-stack">
        <div className="page-heading"><div className="eyebrow"><span className="eyebrow-mark"/> VIDEO REVIEW</div><h1>Video report<span className="heading-period">.</span></h1><p>Review the recording, flagged moments, and the system’s scene estimate.</p></div>
        {error && <div className="inline-notice notice-error"><span className="notice-icon">!</span><div><strong>Report unavailable</strong><p>{error}</p></div></div>}
        {!report ? <section className="panel"><div className="empty-state"><div className="empty-icon">▤</div><strong>No video report yet</strong><span>Choose and analyze a video to review its footage and any possible concerns.</span><Link to="/analysis" className="button button-primary">Choose a video →</Link></div></section> : <>
            <section className="panel report-summary"><div className="report-title-row"><div><div className="eyebrow">RECORDING REVIEW</div><h2>{report.filename}</h2><p>Review the flagged moments below and confirm them against the footage.</p></div></div><div className="report-facts"><Fact label="Video length" value={`${report.video.duration_seconds.toFixed(2)} sec`}/><Fact label="Frames checked" value={report.video.frames.toLocaleString()}/><Fact label="Scene estimate" value={report.context_assessment?.scene && report.context_assessment.scene !== "unavailable" ? report.context_assessment.scene.replace(/\b\w/g, letter => letter.toUpperCase()) : "Unavailable"}/><Fact label="Possible concerns" value={String(report.totals.events)}/></div></section>
            <section className="panel"><div className="panel-heading"><div><div className="eyebrow">MOMENTS TO REVIEW</div><h2>Possible concerns</h2></div>{report.totals.events > 0 && <Link className="text-link" to="/alerts">Open alerts →</Link>}</div>{Object.entries(report.events).length ? <div className="class-grid">{Object.entries(report.events).map(([name, count]) => <div className="class-tile" key={name}><span className="class-glyph glyph-2">◷</span><span className="class-copy"><strong>{count}</strong><small>{findingName(name)}</small></span></div>)}</div> : <div className="empty-inline">No possible concerns were flagged. Automated checks may miss activity, so review important footage.</div>}</section>
            <section className="panel"><div className="panel-heading"><div><div className="eyebrow">VIDEO EVIDENCE</div><h2>Annotated recording</h2></div><span className="panel-note">Highlighted boxes show what the system noticed</span></div><video className="analysis-video report-video" controls preload="metadata" src={api.getAnnotatedVideoUrl(report.video_id)} /></section>
            <section className="panel"><div className="panel-heading"><div><div className="eyebrow">SCENE ASSESSMENT</div><h2>Threat context</h2></div></div><SceneAssessment assessment={report.context_assessment} /></section>
        </>}
    </div>;
}

function Fact({label,value}:{label:string;value:string}) { return <div><span>{label}</span><strong>{value}</strong></div>; }
