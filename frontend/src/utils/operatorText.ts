const FINDING_NAMES: Record<string, string> = {
    threat_gun: "Possible firearm detected",
    threat_weapon: "Possible weapon detected",
    threat_knife: "Possible knife or blade detected",
    threat_scissors: "Possible sharp tool detected",
    threat_fight: "Possible physical fight detected",
    loitering: "Possible prolonged loitering",
    restricted_zone: "Possible entry into a restricted area",
};

const FINDING_DETAILS: Record<string, string> = {
    threat_gun: "A firearm-like object was flagged. Review the video around this time to confirm what is visible.",
    threat_weapon: "An object may be a weapon. Review the video around this time before taking action.",
    threat_knife: "A knife-like object was flagged. Check the object and its setting in the footage.",
    threat_scissors: "A sharp tool was flagged. Check whether it is appropriate for the setting.",
    threat_fight: "Movement may show a physical altercation. Review the surrounding moments to confirm.",
    loitering: "A person stayed in one area longer than expected. Review the location and circumstances.",
    restricted_zone: "Someone may have entered a marked area. Review the footage and applicable site rules.",
};

export function findingName(type: string): string {
    return FINDING_NAMES[type] ?? type.replace(/^threat_/, "Possible ").replace(/_/g, " ").replace(/\b\w/g, letter => letter.toUpperCase());
}

export function findingDetails(type: string): string {
    return FINDING_DETAILS[type] ?? "This moment was flagged for review. Check the footage and confirm what happened.";
}

export function priorityName(severity: string): string {
    if (severity === "critical") return "High priority";
    if (severity === "warning") return "Needs review";
    return "For review";
}

export function videoStatusName(status: string): string {
    if (status === "completed") return "Ready to review";
    if (status === "processing") return "Being analyzed";
    if (status === "failed") return "Analysis needs attention";
    return status.replace(/_/g, " ");
}
