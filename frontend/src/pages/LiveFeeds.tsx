import LiveDetectionPanel from "../components/LiveDetectionPanel";

export default function LiveFeeds() {
    return <div className="page-stack live-page">
        <div className="page-heading live-intro"><div className="eyebrow"><span className="eyebrow-mark"/> LIVE OPERATIONS</div><h1>Live monitor<span className="heading-period">.</span></h1><p>Inspect a live webcam feed with frame-by-frame detection and potential threat alerts.</p></div>
        <div className="live-model-strip"><span><small>INFERENCE PROFILE</small><strong>Common-object detection with safety review</strong></span><div className="live-model-pills"><span>Everyday objects</span><span>Potential weapons</span><span>Physical altercations</span></div></div>
        <div className="live-panel-shell"><LiveDetectionPanel /></div>
    </div>;
}
