import { useState } from "react";
import { toast } from "react-toastify";
import { api } from "../services/api";

export default function Settings() {
    const [sendingTest, setSendingTest] = useState(false);
    async function sendTestEmail() {
        setSendingTest(true);
        try {
            const result = await api.sendTestAlertEmail();
            toast.success(`Test alert email sent to ${result.recipient}.`);
        } catch {
            toast.error("The test email was not sent. Check the email notification settings or ask your system support person for help.");
        } finally {
            setSendingTest(false);
        }
    }
    return <div className="page-stack">
        <div className="page-heading"><div className="eyebrow"><span className="eyebrow-mark"/> NOTIFICATIONS & HELP</div><h1>Notifications<span className="heading-period">.</span></h1><p>Check how incident emails are working and see what this system currently reviews.</p></div>
        <section className="panel"><div className="panel-heading"><div><div className="eyebrow">EMAIL ALERTS</div><h2>Send a test message</h2></div><button className="button button-primary" onClick={() => void sendTestEmail()} disabled={sendingTest}>{sendingTest ? "Sending test…" : "Send test email"}</button></div><p className="settings-copy">This sends a real test email to the address selected for incident alerts. Ask your system administrator to update the email settings if the message does not arrive.</p><div className="settings-note">When an alert is sent, it includes a still image from the flagged moment. Alerts are suggestions and must be checked against the video.</div></section>
        <section className="panel"><div className="panel-heading"><div><div className="eyebrow">CURRENT CHECKS</div><h2>What SentinelAI looks for</h2></div></div><div className="settings-copy"><p>For uploaded videos and the live camera, SentinelAI checks for common objects, possible weapons, and possible physical fights. It can flag moments for a person to review.</p><p>It does not currently identify theft or road accidents, and it can miss events or raise false alerts. Always confirm a finding using the original footage.</p></div></section>
    </div>;
}
