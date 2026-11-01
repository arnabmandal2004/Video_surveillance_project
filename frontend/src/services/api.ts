import {
    Video,
    EventItem,
    AlertItem,
    AnalysisReport,
    AnalysisStatus,
    LiveDetectionResponse,
    VideoListResponse,
} from "../types";
import { toast } from "react-toastify";


const API_BASE =
    (
        import.meta.env.VITE_API_BASE ||
        "http://localhost:8000"
    ).replace(/\/$/, "");

const recentErrorToasts = new Map<string, number>();

function showErrorToast(key: string, message: string) {
    const now = Date.now();
    if ((recentErrorToasts.get(key) ?? 0) > now) return;
    recentErrorToasts.set(key, now + 10_000);
    toast.error(message, { toastId: key });
}


async function request<T>(
    path: string,
    options?: RequestInit
): Promise<T> {

    let response: Response;
    try {
        response = await fetch(`${API_BASE}${path}`, options);
    } catch {
        const message = "Cannot reach SentinelAI. Check that the backend is running and MongoDB Atlas is configured.";
        showErrorToast("sentinel-api-unreachable", message);
        throw new Error(message);
    }

    if (!response.ok) {
        const text = await response.text();
        let message = `Request failed (${response.status}).`;
        try {
            const body = JSON.parse(text) as { detail?: unknown };
            if (typeof body.detail === "string") message = body.detail;
            else if (Array.isArray(body.detail)) {
                message = body.detail.map((issue: { msg?: string }) => issue.msg ?? "Invalid request").join(". ");
            }
        } catch {
            if (text && text.length < 240) message = text;
        }
        showErrorToast(`sentinel-api-${response.status}-${path}`, message);
        throw new Error(message);
    }

    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
}


export const api = {

    getBackendHealth: (): Promise<{ status: string }> => {
        return request<{ status: string }>("/");
    },

    // ========================================================
    // VIDEO
    // ========================================================

    uploadVideo: async (
        file: File
    ): Promise<Video> => {

        const formData = new FormData();

        formData.append(
            "file",
            file
        );

        return request<Video>(
            "/api/videos/upload",
            {
                method: "POST",
                body: formData,
            }
        );
    },


    analyzeVideo: async (
        videoId: number
    ): Promise<AnalysisStatus> => {

        return request<AnalysisStatus>(
            `/api/videos/${videoId}/analyze`,
            {
                method: "POST",
            }
        );
    },


    getVideo: (
        videoId: number
    ): Promise<Video> => {

        return request<Video>(
            `/api/videos/${videoId}`
        );
    },

    getVideos: (skip = 0, limit = 20, status?: Video["status"]): Promise<VideoListResponse> => {
        const query = new URLSearchParams({ skip: String(skip), limit: String(limit) });
        if (status) query.set("status", status);
        return request<VideoListResponse>(`/api/videos?${query.toString()}`);
    },

    getLatestVideo: async (): Promise<Video | null> => {
        const result = await request<VideoListResponse>("/api/videos?skip=0&limit=1");
        return result.items[0] ?? null;
    },

    getCurrentVideo: async (): Promise<Video | null> => {
        const result = await request<VideoListResponse>("/api/videos?skip=0&limit=100");
        const savedId = Number(localStorage.getItem("sentinelai_last_video_id"));
        const selected = result.items.find(item => item.id === savedId) ?? result.items[0] ?? null;
        if (selected) localStorage.setItem("sentinelai_last_video_id", String(selected.id));
        else localStorage.removeItem("sentinelai_last_video_id");
        return selected;
    },


    getVideoReport: (
        videoId: number
    ): Promise<AnalysisReport> => {

        return request<AnalysisReport>(
            `/api/videos/${videoId}/report`
        );
    },


    getVideoEvents: (
        videoId: number
    ): Promise<EventItem[]> => {

        return request<EventItem[]>(
            `/api/videos/${videoId}/events`
        );
    },


    getAlerts: (videoId?: number): Promise<AlertItem[]> => {

        return request<AlertItem[]>(
            videoId ? `/api/alerts?video_id=${videoId}` : "/api/alerts"
        );
    },

    sendTestAlertEmail: (): Promise<{ status: string; recipient: string; message: string }> =>
        request("/api/alerts/test-email", { method: "POST" }),


    getEvents: (): Promise<EventItem[]> => {

        return request<EventItem[]>(
            "/api/events"
        );
    },


    deleteVideo: async (
        videoId: number
    ): Promise<void> => {

        await request(`/api/videos/${videoId}`, { method: "DELETE" });
    },


    // ========================================================
    // GENERATED VIDEO
    // ========================================================

    getAnnotatedVideoUrl: (
        videoId: number
    ): string => {

        return `${API_BASE}/generated/${videoId}_annotated.mp4`;
    },

    getVideoPreviewUrl: (
        videoId: number
    ): string => {
        return `${API_BASE}/api/videos/${videoId}/preview`;
    },


    getReportUrl: (
        videoId: number
    ): string => {

        return `${API_BASE}/generated/${videoId}_report.json`;
    },


    getEventsFileUrl: (
        videoId: number
    ): string => {

        return `${API_BASE}/generated/${videoId}_events.json`;
    },


    // ========================================================
    // LIVE CAMERA
    // ========================================================

    liveHealth: async (): Promise<{
        status: string;
        message: string;
    }> => {

        return request(
            "/api/live/health"
        );
    },


    detectLiveFrame: async (
        blob: Blob
    ): Promise<LiveDetectionResponse> => {

        const formData = new FormData();

        formData.append(
            "file",
            blob,
            "webcam.jpg"
        );

        return request<LiveDetectionResponse>(
            "/api/live/detect",
            {
                method: "POST",
                body: formData,
            }
        );
    },
};
