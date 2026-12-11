import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { api } from "../services/api";

const rows = [
    ["Recorded video model", "MODEL_PATH or local VisDrone checkpoint"],
    ["Live threat models", "YOLO-World + HF YOLO11n gun/knife · local CPU"],
    ["Object tracker", "BoT-SORT"],
    ["Recorded confidence", "0.35 default · CONF_THRESHOLD"],
    ["Loitering duration", "30 seconds default · LOITERING_SECONDS"],
    ["Loitering displacement", "40 pixels default · LOITERING_DISTANCE"],
    ["Storage database", "MongoDB Atlas · MONGODB_DATABASE"],
];

export default function Settings() {
    const [sendingTest, setSendingTest] = useState(false);
    async function sendTestEmail() {
        setSendingTest(true);
        try {
            const result = await api.sendTestAlertEmail();
            toast.success(`Test alert email sent to ${result.recipient}.`);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not send the test email.");
        } finally {
            setSendingTest(false);
        }
    }
    return <div className="page-stack">
        <div className="page-heading"><div className="eyebrow"><span className="eyebrow-mark"/> WORKSPACE</div><h1>System settings<span className="heading-period">.</span></h1><p>Runtime configuration and service information for this local instance.</p></div>
        <section className="panel"><div className="panel-heading"><div><div className="eyebrow">ACTIVE CONFIGURATION</div><h2>Inference & storage</h2></div><span className="status-pill"><i/> Local instance</span></div>{rows.map(([label,value])=><div className="info-row settings-row" key={label}><span>{label}</span><strong>{value}</strong></div>)}<div className="settings-note">MongoDB Atlas connection credentials are loaded from the root .env file. This screen shows configuration labels only; edit .env and restart the backend to change runtime settings.</div></section>
        <section className="panel"><div className="panel-heading"><div><div className="eyebrow">INCIDENT NOTIFICATIONS</div><h2>Email delivery</h2></div><button className="button button-primary" onClick={() => void sendTestEmail()} disabled={sendingTest}>{sendingTest ? "Sending test…" : "Send test email"}</button></div><p className="settings-copy">Potential incidents are emailed to <code>ALERT_EMAIL_TO</code> with the captured evidence image attached. Configure SMTP in the root <code>.env</code>, restart the backend, then send a test here to verify delivery.</p><div className="settings-note">The test button sends an actual email to the configured receiver. The backend will only send threat alerts after an incident is recorded; false detections still require human review.</div></section>
        <section className="content-grid"><article className="panel"><div className="panel-heading"><div><div className="eyebrow">RECORDED VIDEO</div><h2>Activity rules</h2></div></div><p className="settings-copy">The web analysis flow currently enables loitering detection for people tracks. It uses bounding box bottom-centers and image-space pixels. Restricted-zone detection exists in the Python package but is disabled in the web workflow.</p><Link to="/analysis" className="text-link">Open video analysis →</Link></article><article className="panel"><div className="panel-heading"><div><div className="eyebrow">LIVE CAMERA</div><h2>Detection coverage</h2></div></div><p className="settings-copy">The live camera shows common objects from the COCO detector and separately checks for potential weapons and sustained physical altercations. Expected-use context can reduce some utensil and tool alerts. Results are advisory and need human review.</p><Link to="/live" className="text-link">Open live monitor →</Link></article></section>
    </div>;
}
