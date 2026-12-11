import LiveDetectionPanel from "../components/LiveDetectionPanel";

export default function LiveFeeds() {
    return <div className="page-stack live-page">
        <div className="page-heading live-intro"><div className="eyebrow"><span className="eyebrow-mark"/> LIVE CAMERA</div><h1>Live camera<span className="heading-period">.</span></h1><p>Check a connected camera for common objects, possible weapons, and possible physical fights. Review every alert against the video.</p></div>
        <div className="live-model-strip"><span><small>WHAT THIS CHECKS</small><strong>Objects and possible safety concerns</strong></span><div className="live-model-pills"><span>Common objects</span><span>Possible weapons</span><span>Possible fights</span></div></div>
        <div className="live-panel-shell"><LiveDetectionPanel /></div>
    </div>;
}
