import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { api } from "../services/api";

const pages = [
    { to: "/dashboard", label: "Overview", icon: "grid" },
    { to: "/analysis", label: "Review a video", icon: "film" },
    { to: "/live", label: "Live camera", icon: "camera" },
    { to: "/alerts", label: "Alerts", icon: "alert" },
    { to: "/events", label: "Timeline", icon: "clock" },
    { to: "/analytics", label: "Insights", icon: "chart" },
    { to: "/reports", label: "Video report", icon: "file" },
    { to: "/settings", label: "Notifications", icon: "settings" },
];

const titles: Record<string, string> = {
    "/dashboard": "Overview",
    "/analysis": "Review a video",
    "/live": "Live camera",
    "/alerts": "Alerts",
    "/events": "Timeline",
    "/analytics": "Insights",
    "/reports": "Video report",
    "/settings": "Notifications",
};

function Icon({ name, size = 18 }: { name: string; size?: number }) {
    const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
    const paths: Record<string, ReactNode> = {
        grid: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></>,
        film: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4"/></>,
        camera: <><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6H9l1.4-2h3.2L15 6h2.5A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.2"/></>,
        alert: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></>,
        clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></>,
        chart: <><path d="M4 19V5m0 14h17"/><path d="m7 15 4-4 3 2 6-7"/><path d="M16 6h4v4"/></>,
        file: <><path d="M6 3.5h8l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 20V5a1.5 1.5 0 0 1 2-1.5Z"/><path d="M14 4v4h4M8 13h8M8 17h8"/></>,
        settings: <><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.1 1.9-1.6 2.8-2.2-.3-.2.1-1.2 1.4h-3.2L11 19.2l-.2-.1-2.2.3L7 16.6l1.1-1.9L8 14.5l-1.3-1v-3l1.8-1.2.1-.2-.3-2.2 2.8-1.6 1.9 1.1h.2l1.9-1.1 2.8 1.6-.3 2.2.1.2 1.8 1.2v3l-1.8 1.2Z"/></>,
    };
    return <svg {...common}>{paths[name] ?? paths.grid}</svg>;
}

export default function Layout() {
    const location = useLocation();
    const title = titles[location.pathname] ?? "SentinelAI";
    const [backendStatus, setBackendStatus] = useState<"checking" | "online" | "offline">("checking");
    useEffect(() => {
        let alive = true;
        api.getBackendHealth().then(() => { if (alive) setBackendStatus("online"); }).catch(() => { if (alive) setBackendStatus("offline"); });
        return () => { alive = false; };
    }, []);
    return (
        <div className="app-shell">
            <aside className="sidebar">
                <NavLink to="/dashboard" className="brand" aria-label="SentinelAI overview">
                    <span className="brand-mark"><span /></span>
                    <span className="brand-copy"><strong>sentinel<span>ai</span></strong><small>SECURITY MONITORING</small></span>
                </NavLink>

                <nav className="sidebar-nav" aria-label="Main navigation">
                    {pages.map((item) => <NavLink key={item.to} to={item.to} className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}>
                        <Icon name={item.icon} /><span>{item.label}</span>{item.to === "/alerts" && <i className="nav-indicator" />}
                    </NavLink>)}
                </nav>
            </aside>

            <div className="main-column">
                <header className="topbar">
                    <div className="breadcrumb"><span>Workspace</span><b>/</b><strong>{title}</strong></div>
                    <div className="topbar-actions"><span className="local-badge"><i className={backendStatus} />{backendStatus === "online" ? "SYSTEM ONLINE" : backendStatus === "offline" ? "SYSTEM OFFLINE" : "CHECKING SYSTEM"}</span><span className="topbar-divider"/><span className="today-label">Security monitoring workspace</span></div>
                </header>
                <main className="main-content"><Outlet /></main>
                <footer className="app-footer"><span>SentinelAI <b>·</b> Security monitoring workspace</span><span><i className="footer-dot"/> Ready for review</span></footer>
            </div>
        </div>
    );
}
