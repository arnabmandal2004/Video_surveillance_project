import {
    useEffect,
    useState,
} from "react";

import { api } from "../services/api";
import { toast } from "react-toastify";
import SceneAssessment from "../components/SceneAssessment";
import { findingDetails, findingName, priorityName, videoStatusName } from "../utils/operatorText";

import {
    AnalysisReport,
    EventItem,
    Video,
} from "../types";


const POLL_INTERVAL = 3000;


export default function VideoAnalysis() {

    const [file, setFile] =
        useState<File | null>(null);

    const [video, setVideo] =
        useState<Video | null>(null);

    const [report, setReport] =
        useState<AnalysisReport | null>(
            null
        );

    const [events, setEvents] =
        useState<EventItem[]>([]);

    const [loading, setLoading] =
        useState(false);

    const [deleting, setDeleting] =
        useState(false);

    const [message, setMessage] =
        useState("");

    const [error, setError] =
        useState("");


    // ========================================================
    // RESTORE LAST VIDEO
    // ========================================================

    useEffect(() => {

        const savedId =
            localStorage.getItem(
                "sentinelai_last_video_id"
            );

        if (!savedId) {
            return;
        }

        const videoId =
            Number(savedId);

        if (
            !Number.isInteger(
                videoId
            )
        ) {
            return;
        }

        void restoreVideo(
            videoId
        );

    }, []);


    async function restoreVideo(
        videoId: number
    ) {

        try {
            // Resolve the saved selection against the live library first. A
            // deleted/cleared record must not leave the page polling a ghost ID.
            const library = await api.getVideos(0, 100);
            const currentVideo = library.items.find(item => item.id === videoId)
                ?? await api.getCurrentVideo();
            if (!currentVideo) {
                localStorage.removeItem("sentinelai_last_video_id");
                setVideo(null); setReport(null); setEvents([]);
                return;
            }
            localStorage.setItem("sentinelai_last_video_id", String(currentVideo.id));

            setVideo(
                currentVideo
            );

            if (
                currentVideo.status ===
                "completed"
            ) {

                const [
                    reportData,
                    eventData,
                ] =
                    await Promise.all([
                        api.getVideoReport(
                            currentVideo.id
                        ),

                        api.getVideoEvents(
                            currentVideo.id
                        ),
                    ]);

                setReport(
                    reportData
                );

                setEvents(
                    eventData
                );
            }

        } catch (err) {

            console.error(
                err
            );

            /*
             * The saved video may have been deleted.
             * Clear the stale localStorage reference.
             */
            localStorage.removeItem(
                "sentinelai_last_video_id"
            );

            setVideo(
                null
            );

            setReport(
                null
            );

            setEvents(
                []
            );
        }
    }


    // ========================================================
    // POLL PROCESSING
    // ========================================================

    useEffect(() => {

        if (
            !video ||
            video.status !==
            "processing"
        ) {
            return;
        }

        const timer =
            window.setInterval(
                async () => {

                    try {

                        const current =
                            await api.getVideo(
                                video.id
                            );

                        setVideo(
                            current
                        );

                        if (
                            current.status ===
                            "completed"
                        ) {

                            window.clearInterval(
                                timer
                            );

                            const [
                                reportData,
                                eventData,
                            ] =
                                await Promise.all([
                                    api.getVideoReport(
                                        current.id
                                    ),

                                    api.getVideoEvents(
                                        current.id
                                    ),
                                ]);

                            setReport(
                                reportData
                            );

                            setEvents(
                                eventData
                            );

                            setLoading(
                                false
                            );

                            setMessage(
                                "Analysis completed successfully."
                            );
                            toast.success("Video analysis completed.");
                        }


                        if (
                            current.status ===
                            "failed"
                        ) {

                            window.clearInterval(
                                timer
                            );

                            setLoading(
                                false
                            );

                            setError(
                                "This video could not be analyzed. Try another recording or ask your system support person for help."
                            );
                            toast.error("This video could not be analyzed. Try another recording or ask your system support person for help.", { toastId: `analysis-${video.id}-failed` });
                        }

                    } catch (err) {
                        if (err instanceof Error && err.message.includes("404")) {
                            window.clearInterval(timer);
                            localStorage.removeItem("sentinelai_last_video_id");
                            setVideo(null); setReport(null); setEvents([]); setLoading(false);
                            return;
                        }
                        console.error(err);
                    }

                },
                POLL_INTERVAL
            );


        return () => {

            window.clearInterval(
                timer
            );

        };

    }, [
        video?.id,
        video?.status,
    ]);


    // ========================================================
    // FILE CHANGE
    // ========================================================

    function handleFileChange(
        event:
            React.ChangeEvent<HTMLInputElement>
    ) {

        const selected =
            event.target.files?.[0]
            ?? null;

        setFile(
            selected
        );

        setVideo(
            null
        );

        setReport(
            null
        );

        setEvents(
            []
        );

        setLoading(
            false
        );

        setDeleting(
            false
        );

        setMessage(
            ""
        );

        setError(
            ""
        );
    }


    // ========================================================
    // ANALYZE
    // ========================================================

    async function handleAnalyze() {

        if (!file) {

            toast.error("Select a video file before starting analysis.");

            setError(
                "Please select a video."
            );

            return;
        }

        try {

            setError(
                ""
            );

            setMessage(
                "Uploading video..."
            );

            setLoading(
                true
            );

            setReport(
                null
            );

            setEvents(
                []
            );


            const uploaded =
                await api.uploadVideo(
                    file
                );


            localStorage.setItem(
                "sentinelai_last_video_id",
                String(
                    uploaded.id
                )
            );


            setVideo(
                uploaded
            );


            await api.analyzeVideo(
                uploaded.id
            );


            setVideo({
                ...uploaded,
                status:
                    "processing",
            });


            setMessage(
                "Video uploaded. Analysis is processing..."
            );
            toast.success("Video uploaded. Analysis has started.");

        } catch (err) {

            setLoading(
                false
            );

            setError("The video could not be uploaded or analyzed. Check that it is a supported video file, then try again.");
            toast.error("The video could not be uploaded or analyzed. Check that it is a supported video file, then try again.");
        }
    }


    // ========================================================
    // DELETE VIDEO
    // ========================================================

    async function handleDeleteVideo() {

        if (!video) {
            return;
        }

        const confirmed =
            window.confirm(
            `Remove "${video.filename}" from this workspace?\n\n` +
                "The recording and its review results will be removed. This cannot be undone."
            );

        if (!confirmed) {
            return;
        }

        try {

            setError(
                ""
            );

            setMessage(
                "Deleting video..."
            );

            setDeleting(
                true
            );

            setLoading(
                false
            );


            await api.deleteVideo(
                video.id
            );


            /*
             * Remove the saved "last video" reference
             * only if it points to this video.
             */
            const savedId =
                localStorage.getItem(
                    "sentinelai_last_video_id"
                );

            if (
                savedId ===
                String(video.id)
            ) {

                localStorage.removeItem(
                    "sentinelai_last_video_id"
                );
            }


            /*
             * Reset the current screen.
             */
            setFile(
                null
            );

            setVideo(
                null
            );

            setReport(
                null
            );

            setEvents(
                []
            );

            setMessage(
                "Video deleted successfully."
            );
            toast.success("Video and its saved analysis were deleted.");

        } catch (err) {

            console.error(
                err
            );

            setError("The video could not be removed. Please try again or ask your system support person for help.");

        } finally {

            setDeleting(
                false
            );
        }
    }


    // ========================================================
    // UI
    // ========================================================

    return (
        <>

            <div className="page-header">

                <div className="eyebrow"><span className="eyebrow-mark"/> RECORDING REVIEW</div>

                <h1>
                    Analyze a video<span className="heading-period">.</span>
                </h1>

                <p>
                    Check a recording for common objects, possible weapons, and possible fights. Review each flagged moment yourself.
                </p>

            </div>


            {/* ==================================================
                UPLOAD
            ================================================== */}

            <section className="upload-card">

                <div className="upload-title">
                    Choose a video recording
                </div>

                <p className="upload-description">
                    Select an MP4, AVI, or other supported video file from your device.
                </p>


                <div className="upload-row">

                    <label className="file-input">

                        <input
                            type="file"
                            accept="video/*"
                            onChange={
                                handleFileChange
                            }
                        />

                        <span>
                            {file
                                ? file.name
                                : "Browse for a video"}
                        </span>

                    </label>


                    <button
                        type="button"
                        className="analyze-button"
                        onClick={
                            handleAnalyze
                        }
                        disabled={
                            loading ||
                            deleting ||
                            !file
                        }
                    >
                        {loading
                            ? "Processing..."
                            : "Check this video"}
                    </button>

                </div>


                {message && (

                    <div className="info-message">
                        {message}
                    </div>

                )}


                {error && (

                    <div className="error-message">
                        {error}
                    </div>

                )}

            </section>


            {/* ==================================================
                VIDEO STATUS
            ================================================== */}

            {video && (

                <section className="status-card">

                    <div>

                        <strong>
                            {video.filename}
                        </strong>

                        <div className="muted">
                            Added to this workspace for review
                        </div>

                    </div>


                    <div
                        style={{
                            display:
                                "flex",
                            alignItems:
                                "center",
                            gap:
                                "12px",
                            flexWrap:
                                "wrap",
                            justifyContent:
                                "flex-end",
                        }}
                    >

                        <div
                            className={`status-badge ${video.status}`}
                        >
                            {videoStatusName(video.status)}
                        </div>

                        <button
                            type="button"
                            onClick={
                                handleDeleteVideo
                            }
                            disabled={
                                deleting
                            }
                            style={{
                                border:
                                    "none",
                                borderRadius:
                                    "8px",
                                padding:
                                    "10px 16px",
                                background:
                                    deleting
                                        ? "#7f1d1d"
                                        : "#dc2626",
                                color:
                                    "#ffffff",
                                fontWeight:
                                    700,
                                cursor:
                                    deleting
                                        ? "wait"
                                        : "pointer",
                            }}
                        >
                            {deleting
                                ? "Deleting..."
                                : "Remove video"}
                        </button>

                    </div>

                </section>

            )}


            {/* ==================================================
                REPORT
            ================================================== */}

            {report &&
                video && (

                    <>

                        {/* ==========================================
                            STATISTICS
                        ========================================== */}

                        <section className="stats-grid">

                            <StatCard
                                label="Video duration"
                                value={
                                    `${report.video.duration_seconds.toFixed(1)}s`
                                }
                            />

                            <StatCard
                                label="Frames checked"
                                value={
                                    report.video.frames
                                }
                            />

                            <StatCard label="Possible concerns" value={report.totals.events} />

                            <StatCard
                                label="Need your attention"
                                value={
                                    events.filter(
                                        (
                                            event
                                        ) =>
                                            event.severity === "critical" || event.severity === "warning"
                                    ).length
                                }
                            />

                        </section>


                        {/* ==========================================
                            OBJECTS + VIDEO INFO
                        ========================================== */}

                        <section className="content-grid">

                            <div className="panel">

                                <div className="panel-header">

                                    <div>

                                        <h2>
                                            What the scene may show
                                        </h2>

                                        <span>Scene findings explain the visual setting; flagged items still need operator review.</span>

                                    </div>

                                </div>


                                <SceneAssessment assessment={report.context_assessment} />

                            </div>


                            <div className="panel">

                                <div className="panel-header">

                                    <h2>Recording details</h2>

                                </div>


                                <InfoRow
                                    label="Duration"
                                    value={`${Number(
                                        report.video
                                            .duration_seconds
                                    ).toFixed(
                                        3
                                    )}s`}
                                />


                                <InfoRow
                                    label="Frames checked"
                                    value={String(
                                        report.video.frames
                                    )}
                                />


                                <InfoRow
                                    label="Resolution"
                                    value={report.video.width && report.video.height ? `${report.video.width} × ${report.video.height}` : "Not available"}
                                />


                                {report.context_assessment && <InfoRow
                                    label="Scene estimate"
                                    value={report.context_assessment.scene && report.context_assessment.scene !== "unavailable" ? report.context_assessment.scene.replace(/\b\w/g, letter => letter.toUpperCase()) : "Unavailable"}
                                />}

                            </div>

                        </section>


                        {/* ==========================================
                            ANALYZED VIDEO
                        ========================================== */}

                        <section className="panel video-panel">

                            <div className="panel-header">

                                <div>

                                    <h2>
                                        Analyzed Video
                                    </h2>

                                    <span>
                                        Highlighted boxes show what the system noticed. Use playback to check each moment.
                                    </span>

                                </div>

                            </div>


                            <video
                                className="analysis-video"
                                controls
                                src={
                                    api.getAnnotatedVideoUrl(
                                        video.id
                                    )
                                }
                            />

                        </section>


                        {/* ==========================================
                            EVENTS
                        ========================================== */}

                        <section className="panel">

                            <div className="panel-header">

                                <div>

                                    <h2>
                                        Possible concerns
                                    </h2>

                                    <span>
                                        {events.length} flagged for review
                                    </span>

                                </div>

                            </div>


                            {events.length ===
                                0 ? (

                                <div className="empty">
                                    No possible concerns were flagged. Automated checks can miss activity, so review important footage.
                                </div>

                            ) : (

                                <div className="event-list">

                                    {events.map(
                                        (
                                            event
                                        ) => (

                                            <div
                                                className="event-row"
                                                key={
                                                    event.id
                                                }
                                            >

                                                <div>

                                                    <strong>
                                                        {
                                                        findingName(
                                                                event.event_type
                                                            )
                                                        }
                                                    </strong>

                                                    <div className="muted">{findingDetails(event.event_type)} · {Number(event.timestamp).toFixed(2)} seconds into the video</div>

                                                </div>


                                                <div
                                                    className={`severity ${event.severity}`}
                                                >
                                                    {priorityName(event.severity)}
                                                </div>

                                            </div>

                                        )
                                    )}

                                </div>

                            )}

                        </section>

                    </>

                )}

        </>
    );
}


// ============================================================
// HELPERS
// ============================================================

function StatCard({
    label,
    value,
}: {
    label: string;
    value: number | string;
}) {

    return (

        <div className="stat-card">

            <div className="stat-label">
                {label}
            </div>

            <div className="stat-value">
                {typeof value === "number"
                    ? Number.isInteger(value) ? value : value.toFixed(2)
                    : value}
            </div>

        </div>

    );
}


function InfoRow({
    label,
    value,
}: {
    label: string;
    value: string;
}) {

    return (

        <div className="info-row">

            <span>
                {label}
            </span>

            <strong>
                {value}
            </strong>

        </div>

    );
}
