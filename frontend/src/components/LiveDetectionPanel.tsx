import {
    useEffect,
    useRef,
    useState,
} from "react";

import { api } from "../services/api";
import { toast } from "react-toastify";
import { findingName } from "../utils/operatorText";

import {
    LiveDetection,
    LiveThreatAlert,
} from "../types";


const DETECTION_INTERVAL_MS = 500;


export default function LiveDetectionPanel() {

    // ========================================================
    // REFS
    // ========================================================

    const videoRef =
        useRef<HTMLVideoElement | null>(
            null
        );

    const overlayCanvasRef =
        useRef<HTMLCanvasElement | null>(
            null
        );

    const captureCanvasRef =
        useRef<HTMLCanvasElement | null>(
            null
        );

    const streamRef =
        useRef<MediaStream | null>(
            null
        );

    const timerRef =
        useRef<number | null>(
            null
        );

    const detectingRef =
        useRef(false);


    // ========================================================
    // STATE
    // ========================================================

    const [
        cameraRunning,
        setCameraRunning,
    ] = useState(false);

    const [
        detections,
        setDetections,
    ] = useState<LiveDetection[]>([]);

    const [
        error,
        setError,
    ] = useState("");

    const [
        lastDetectionTime,
        setLastDetectionTime,
    ] = useState("");

    const [
        cameraLoading,
        setCameraLoading,
    ] = useState(false);

    const [
        threatAlert,
        setThreatAlert,
    ] = useState<LiveThreatAlert | null>(
        null
    );

    const [
        alertVisible,
        setAlertVisible,
    ] = useState(false);


    // ========================================================
    // START CAMERA
    // ========================================================

    async function startCamera() {

        setError("");
        setCameraLoading(true);

        try {

            if (
                !navigator.mediaDevices ||
                !navigator.mediaDevices.getUserMedia
            ) {

                throw new Error(
                    "Webcam access is not supported by this browser."
                );
            }

            const stream =
                await navigator.mediaDevices.getUserMedia(
                    {
                        video: {
                            width: {
                                ideal: 1280,
                            },
                            height: {
                                ideal: 720,
                            },
                            facingMode: "user",
                        },
                        audio: false,
                    }
                );

            streamRef.current =
                stream;

            const video =
                videoRef.current;

            if (!video) {

                throw new Error(
                    "Video element is unavailable."
                );
            }

            video.srcObject =
                stream;

            await video.play();

            setCameraRunning(true);

        } catch (err) {

            console.error(err);

            const cameraMessage = err instanceof DOMException && err.name === "NotAllowedError"
                ? "Camera access was blocked. Allow camera permission in your browser settings, then try again."
                : err instanceof DOMException && err.name === "NotFoundError"
                    ? "No camera was found. Connect or enable a camera, then try again."
                    : "The camera could not start. Check that it is connected, allowed in your browser, and not being used by another app.";

            toast.error(
                cameraMessage,
                { toastId: "sentinel-camera-start-error" }
            );

            setError(
                cameraMessage
            );

        } finally {

            setCameraLoading(false);
        }
    }


    // ========================================================
    // STOP CAMERA
    // ========================================================

    function stopCamera() {

        if (
            timerRef.current !== null
        ) {

            window.clearInterval(
                timerRef.current
            );

            timerRef.current =
                null;
        }

        detectingRef.current =
            false;

        if (streamRef.current) {

            streamRef.current
                .getTracks()
                .forEach(
                    (track) =>
                        track.stop()
                );

            streamRef.current =
                null;
        }

        const video =
            videoRef.current;

        if (video) {

            video.pause();

            video.srcObject =
                null;
        }

        setCameraRunning(false);

        setDetections([]);

        setThreatAlert(null);

        setAlertVisible(false);

        clearOverlay();
    }


    // ========================================================
    // CLEANUP
    // ========================================================

    useEffect(() => {

        return () => {

            if (
                timerRef.current !== null
            ) {

                window.clearInterval(
                    timerRef.current
                );
            }

            if (streamRef.current) {

                streamRef.current
                    .getTracks()
                    .forEach(
                        (track) =>
                            track.stop()
                    );
            }
        };

    }, []);


    // ========================================================
    // DETECTION LOOP
    // ========================================================

    useEffect(() => {

        if (!cameraRunning) {
            return;
        }

        timerRef.current =
            window.setInterval(
                () => {
                    void detectCurrentFrame();
                },
                DETECTION_INTERVAL_MS
            );

        return () => {

            if (
                timerRef.current !== null
            ) {

                window.clearInterval(
                    timerRef.current
                );

                timerRef.current =
                    null;
            }
        };

    }, [cameraRunning]);


    // ========================================================
    // DETECT CURRENT FRAME
    // ========================================================

    async function detectCurrentFrame() {

        if (
            detectingRef.current
        ) {
            return;
        }

        const video =
            videoRef.current;

        const captureCanvas =
            captureCanvasRef.current;

        if (
            !video ||
            !captureCanvas ||
            video.readyState <
            HTMLMediaElement.HAVE_CURRENT_DATA
        ) {
            return;
        }

        if (
            video.videoWidth === 0 ||
            video.videoHeight === 0
        ) {
            return;
        }

        detectingRef.current =
            true;

        try {

            captureCanvas.width =
                video.videoWidth;

            captureCanvas.height =
                video.videoHeight;

            const context =
                captureCanvas.getContext(
                    "2d"
                );

            if (!context) {
                return;
            }

            context.drawImage(
                video,
                0,
                0,
                captureCanvas.width,
                captureCanvas.height
            );


            const blob =
                await new Promise<Blob | null>(
                    (resolve) => {

                        captureCanvas.toBlob(
                            resolve,
                            "image/jpeg",
                            0.78
                        );
                    }
                );


            if (!blob) {
                return;
            }


            const result =
                await api.detectLiveFrame(
                    blob
                );


            setDetections(
                result.detections
            );


            setLastDetectionTime(
                new Date().toLocaleTimeString()
            );


            drawDetections(
                result.detections,
                result.width,
                result.height
            );


            // ------------------------------------------------
            // THREAT ALERT
            // ------------------------------------------------

            if (
                result.threat_alert
            ) {

                const newAlert =
                    result.threat_alert;

                setThreatAlert(
                    newAlert
                );

                setAlertVisible(
                    true
                );

                const emailStatus = newAlert.email?.sent
                    ? "An evidence image was emailed to the configured recipient."
                    : "The image was saved, but the email could not be delivered. Check the notification settings.";
                toast.warning(`Potential safety concern detected. ${emailStatus}`, {
                    toastId: `live-alert-${newAlert.filename}`,
                    autoClose: 9000,
                });


                /*
                 * Automatically hide the visible alert
                 * after 4 seconds.
                 *
                 * The screenshot remains available.
                 */
                window.setTimeout(
                    () => {
                        setAlertVisible(
                            false
                        );
                    },
                    4000
                );
            }

        } catch (err) {

            console.error(err);

            setError(
                err instanceof Error
                    ? err.message
                    : "Live detection failed."
            );

        } finally {

            detectingRef.current =
                false;
        }
    }


    // ========================================================
    // DRAW DETECTIONS
    // ========================================================

    function drawDetections(
        items: LiveDetection[],
        sourceWidth: number,
        sourceHeight: number
    ) {

        const canvas =
            overlayCanvasRef.current;

        if (!canvas) {
            return;
        }

        canvas.width =
            sourceWidth;

        canvas.height =
            sourceHeight;


        const context =
            canvas.getContext(
                "2d"
            );

        if (!context) {
            return;
        }


        context.clearRect(
            0,
            0,
            sourceWidth,
            sourceHeight
        );


        for (
            const detection
            of items
        ) {

            const [
                x1,
                y1,
                x2,
                y2,
            ] = detection.bbox;


            const isThreat =
                detection.is_threat;


            context.lineWidth =
                isThreat
                    ? 5
                    : 4;


            context.strokeStyle =
                isThreat
                    ? "#ff2d2d"
                    : detection.threat_level === "SAFE"
                        ? "#36e27b"
                        : "#f59e0b";


            context.strokeRect(
                x1,
                y1,
                x2 - x1,
                y2 - y1
            );


            const label = `${detection.display_name} • ${isThreat ? "POSSIBLE CONCERN" : detection.threat_level === "SAFE" ? "EXPECTED HERE" : detection.threat_level === "REVIEW" ? "PLEASE CHECK" : "OBJECT SEEN"}`;


            context.font =
                "bold 18px Arial";


            const metrics =
                context.measureText(
                    label
                );


            const labelWidth =
                metrics.width +
                16;


            const labelHeight =
                30;


            const labelY =
                Math.max(
                    0,
                    y1 -
                    labelHeight
                );


            context.fillStyle =
                isThreat
                    ? "rgba(220, 30, 30, 0.95)"
                    : "rgba(20, 120, 65, 0.90)";


            context.fillRect(
                x1,
                labelY,
                labelWidth,
                labelHeight
            );


            context.fillStyle =
                "#ffffff";


            // The video and overlay canvas are mirrored together for a
            // selfie-style preview. Counter-flip only the glyphs so the
            // annotation remains readable while its box stays aligned.
            context.save();
            context.translate(2 * x1 + labelWidth, 0);
            context.scale(-1, 1);
            context.fillText(
                label,
                x1 + 8,
                labelY + 21
            );
            context.restore();
        }
    }


    // ========================================================
    // CLEAR OVERLAY
    // ========================================================

    function clearOverlay() {

        const canvas =
            overlayCanvasRef.current;

        if (!canvas) {
            return;
        }

        const context =
            canvas.getContext(
                "2d"
            );

        if (!context) {
            return;
        }

        context.clearRect(
            0,
            0,
            canvas.width,
            canvas.height
        );
    }


    // ========================================================
    // SUMMARY
    // ========================================================

    const threatCount =
        detections.filter(
            (item) =>
                item.is_threat
        ).length;


    const highestThreat =
        detections.some(
            (item) =>
                item.threat_level ===
                "HIGH"
        )
            ? "HIGH"
            : detections.some((item) => item.is_threat)
                ? "THREAT"
                : detections.length
                    ? "REVIEW"
                    : "NO MATCH";


    // ========================================================
    // RENDER
    // ========================================================

    return (

        <div
            style={{
                display:
                    "grid",
                gap:
                    "20px",
            }}
        >

            {/* ================================================= */}
            {/* THREAT ALERT                                     */}
            {/* ================================================= */}

            {alertVisible &&
                threatAlert && (

                    <div
                        style={{
                            padding:
                                "18px 20px",
                            borderRadius:
                                "14px",
                            background:
                                "linear-gradient(135deg, rgba(127,29,29,0.95), rgba(185,28,28,0.88))",
                            border:
                                "2px solid rgba(248,113,113,0.8)",
                            boxShadow:
                                "0 12px 35px rgba(220,38,38,0.25)",
                            color:
                                "#ffffff",
                            display:
                                "flex",
                            flexWrap:
                                "wrap",
                            alignItems:
                                "center",
                            justifyContent:
                                "space-between",
                            gap:
                                "16px",
                        }}
                    >

                        <div>

                            <div
                                style={{
                                    fontSize:
                                        "24px",
                                    fontWeight:
                                        900,
                                    marginBottom:
                                        "6px",
                                }}
                            >
                                Possible safety concern
                            </div>

                            <div
                                style={{
                                    fontSize:
                                        "15px",
                                }}
                            >
                                {findingName(`threat_${threatAlert.object}`)}
                            </div>

                            <div
                                style={{
                                    marginTop:
                                        "6px",
                                    fontSize:
                                        "13px",
                                    opacity:
                                        0.9,
                                }}
                            >
                                Review the image and video around this moment to confirm what happened.
                            </div>

                        </div>


                        <a
                            href={
                                `${(
                                    import.meta.env.VITE_API_BASE ||
                                    "http://localhost:8000"
                                ).replace(/\/$/, "")}${threatAlert.snapshot_url}`
                            }
                            target="_blank"
                            rel="noreferrer"
                            style={{
                                display:
                                    "inline-flex",
                                alignItems:
                                    "center",
                                textDecoration:
                                    "none",
                                padding:
                                    "11px 16px",
                                borderRadius:
                                    "9px",
                                background:
                                    "#ffffff",
                                color:
                                    "#991b1b",
                                fontWeight:
                                    800,
                            }}
                        >
                            View flagged image
                        </a>

                    </div>
                )
            }


            {/* ================================================= */}
            {/* CONTROLS                                         */}
            {/* ================================================= */}

            <div
                style={{
                    display:
                        "flex",
                    flexWrap:
                        "wrap",
                    gap:
                        "12px",
                    alignItems:
                        "center",
                }}
            >

                {!cameraRunning ? (

                    <button
                        onClick={
                            startCamera
                        }
                        disabled={
                            cameraLoading
                        }
                        style={{
                            border:
                                "none",
                            borderRadius:
                                "10px",
                            padding:
                                "12px 20px",
                            fontWeight:
                                700,
                            cursor:
                                cameraLoading
                                    ? "wait"
                                    : "pointer",
                            background:
                                "#2563eb",
                            color:
                                "#ffffff",
                        }}
                    >
                        {cameraLoading
                            ? "Starting camera…"
                            : "Start camera"}
                    </button>

                ) : (

                    <button
                        onClick={
                            stopCamera
                        }
                        style={{
                            border:
                                "none",
                            borderRadius:
                                "10px",
                            padding:
                                "12px 20px",
                            fontWeight:
                                700,
                            cursor:
                                "pointer",
                            background:
                                "#dc2626",
                            color:
                                "#ffffff",
                        }}
                    >
                        Stop camera
                    </button>
                )}


                <span
                    style={{
                        fontSize:
                            "14px",
                        color:
                            cameraRunning
                                ? "#36e27b"
                                : "#94a3b8",
                    }}
                >
                    {cameraRunning
                        ? "● Camera is on"
                        : "● Camera is off"}
                </span>

            </div>


            {/* ================================================= */}
            {/* ERROR                                             */}
            {/* ================================================= */}

            {error && (

                <div
                    style={{
                        padding:
                            "12px 14px",
                        borderRadius:
                            "10px",
                        background:
                            "rgba(220,38,38,0.12)",
                        border:
                            "1px solid rgba(220,38,38,0.35)",
                        color:
                            "#fca5a5",
                    }}
                >
                    {error}
                </div>
            )}


            {/* ================================================= */}
            {/* CAMERA                                            */}
            {/* ================================================= */}

            <div
                style={{
                    position:
                        "relative",
                    width:
                        "100%",
                    maxWidth:
                        "1100px",
                    aspectRatio:
                        "16 / 9",
                    borderRadius:
                        "16px",
                    overflow:
                        "hidden",
                    background:
                        "#050912",
                    border:
                        "1px solid rgba(148,163,184,0.15)",
                }}
            >

                <video
                    ref={
                        videoRef
                    }
                    muted
                    playsInline
                    autoPlay
                    style={{
                        width:
                            "100%",
                        height:
                            "100%",
                        objectFit:
                            "cover",
                        display:
                            "block",
                        transform: "scaleX(-1)",
                    }}
                />


                <canvas
                    ref={
                        overlayCanvasRef
                    }
                    style={{
                        position:
                            "absolute",
                        inset:
                            0,
                        width:
                            "100%",
                        height:
                            "100%",
                        pointerEvents:
                            "none",
                    }}
                />


                <canvas
                    ref={
                        captureCanvasRef
                    }
                    style={{
                        display:
                            "none",
                    }}
                />


                {!cameraRunning && (

                    <div
                        style={{
                            position:
                                "absolute",
                            inset:
                                0,
                            display:
                                "flex",
                            alignItems:
                                "center",
                            justifyContent:
                                "center",
                            color:
                                "#64748b",
                            fontSize:
                                "18px",
                            textAlign:
                                "center",
                            padding:
                                "20px",
                        }}
                    >
                        Select “Start camera” to begin checking this feed.
                    </div>
                )}

            </div>


            {/* ================================================= */}
            {/* STATUS CARDS                                      */}
            {/* ================================================= */}

            <div
                style={{
                    display:
                        "grid",
                    gridTemplateColumns:
                        "repeat(auto-fit, minmax(180px, 1fr))",
                    gap:
                        "14px",
                }}
            >

                <StatusCard
                    label="Objects seen"
                    value={
                        detections.length
                    }
                />


                <StatusCard
                    label="Possible concerns"
                    value={
                        threatCount
                    }
                    danger={
                        threatCount >
                        0
                    }
                />


                <StatusCard
                    label="Current status"
                    value={highestThreat === "HIGH" || highestThreat === "THREAT" ? "Review a concern" : highestThreat === "REVIEW" ? "Check detections" : "No concern flagged"}
                    danger={
                        highestThreat === "HIGH" || highestThreat === "THREAT"
                    }
                />


                <StatusCard
                    label="Latest camera check"
                    value={
                        lastDetectionTime ||
                        "Waiting"
                    }
                />

            </div>


            {/* ================================================= */}
            {/* LAST SAVED SNAPSHOT                               */}
            {/* ================================================= */}

            {threatAlert && (

                <section
                    style={{
                        padding:
                            "18px",
                        borderRadius:
                            "14px",
                        background:
                            "#0b111d",
                        border:
                            "1px solid rgba(239,68,68,0.25)",
                    }}
                >

                    <div
                        style={{
                            display:
                                "flex",
                            alignItems:
                                "center",
                            justifyContent:
                                "space-between",
                            gap:
                                "12px",
                            flexWrap:
                                "wrap",
                            marginBottom:
                                "12px",
                        }}
                    >

                        <div>

                            <h3
                                style={{
                                    margin:
                                        0,
                                    fontSize:
                                        "18px",
                                }}
                            >
                                Latest alert image
                            </h3>

                            <div
                                style={{
                                    marginTop:
                                        "5px",
                                    color:
                                        "#94a3b8",
                                    fontSize:
                                        "13px",
                                }}
                            >
                                {findingName(`threat_${threatAlert.object}`)} · Please confirm against the video.
                            </div>

                        </div>


                        <a
                            href={
                                `${(
                                    import.meta.env.VITE_API_BASE ||
                                    "http://localhost:8000"
                                ).replace(/\/$/, "")}${threatAlert.snapshot_url}`
                            }
                            target="_blank"
                            rel="noreferrer"
                            style={{
                                color:
                                    "#93c5fd",
                                fontWeight:
                                    700,
                                textDecoration:
                                    "none",
                            }}
                        >
                            Open full-size image
                        </a>

                    </div>


                    <img
                        src={
                            `${(
                                import.meta.env.VITE_API_BASE ||
                                "http://localhost:8000"
                            ).replace(/\/$/, "")}${threatAlert.snapshot_url}`
                        }
                        alt="Latest threat snapshot"
                        style={{
                            width:
                                "100%",
                            maxWidth:
                                "700px",
                            maxHeight:
                                "450px",
                            objectFit:
                                "contain",
                            borderRadius:
                                "10px",
                            display:
                                "block",
                            background:
                                "#050912",
                        }}
                    />

                </section>
            )}


            {/* ================================================= */}
            {/* DETECTION RESULTS                                */}
            {/* ================================================= */}

            <div
                style={{
                    display:
                        "grid",
                    gap:
                        "10px",
                }}
            >

                <h3
                    style={{
                        margin:
                            0,
                        fontSize:
                            "18px",
                    }}
                >
                    Objects and possible concerns
                </h3>


                {detections.length ===
                    0 ? (

                    <div
                        style={{
                            padding:
                                "18px",
                            borderRadius:
                                "12px",
                            background:
                                "#0b111d",
                            color:
                                "#94a3b8",
                        }}
                    >
                        No objects or possible concerns were found in the latest camera check. This does not guarantee that nothing was missed.
                    </div>

                ) : (

                    detections.map(
                        (
                            detection,
                            index
                        ) => (

                            <div
                                key={
                                    `${detection.class_name}-${index}`
                                }
                                style={{
                                    display:
                                        "flex",
                                    alignItems:
                                        "center",
                                    justifyContent:
                                        "space-between",
                                    gap:
                                        "14px",
                                    padding:
                                        "14px 16px",
                                    borderRadius:
                                        "12px",
                                    background:
                                        "#0b111d",
                                    border:
                                        detection.is_threat
                                            ? "1px solid rgba(239,68,68,0.5)"
                                            : "1px solid rgba(54,226,123,0.25)",
                                }}
                            >

                                <div>

                                    <div
                                        style={{
                                            fontWeight:
                                                700,
                                        }}
                                    >
                                        {
                                            detection.display_name
                                        }
                                    </div>

                                </div>


                                <div
                                    style={{
                                        fontWeight:
                                            800,
                                        color:
                                            detection.is_threat
                                                ? "#f87171"
                                                : detection.threat_level === "SAFE"
                                                    ? "#36e27b"
                                                    : "#f59e0b",
                                    }}
                                >
                                    {detection.is_threat
                                        ? "POSSIBLE CONCERN · REVIEW"
                                        : detection.threat_level === "SAFE"
                                            ? "EXPECTED HERE"
                                            : detection.threat_level === "REVIEW"
                                                ? "PLEASE CHECK"
                                                : "OBJECT SEEN"}
                                </div>

                            </div>
                        )
                    )
                )}

            </div>

        </div>
    );
}


// ============================================================
// STATUS CARD
// ============================================================

function StatusCard(
    props: {
        label: string;
        value: string | number;
        danger?: boolean;
    }
) {

    return (

        <div
            style={{
                padding:
                    "16px",
                borderRadius:
                    "12px",
                background:
                    "#0b111d",
                border:
                    "1px solid rgba(148,163,184,0.12)",
            }}
        >

            <div
                style={{
                    color:
                        "#94a3b8",
                    fontSize:
                        "13px",
                    marginBottom:
                        "8px",
                }}
            >
                {props.label}
            </div>


            <div
                style={{
                    fontSize:
                        "22px",
                    fontWeight:
                        800,
                    color:
                        props.danger
                            ? "#f87171"
                            : "#f8fafc",
                }}
            >
                {props.value}
            </div>

        </div>
    );
}
