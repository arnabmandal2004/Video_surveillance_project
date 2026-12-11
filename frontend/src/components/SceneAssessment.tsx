import type { AnalysisReport } from "../types";

type Props = {
    assessment?: AnalysisReport["context_assessment"];
};

export default function SceneAssessment({ assessment }: Props) {
    const scene = assessment?.scene?.trim();
    const hasScene = Boolean(scene && scene !== "unavailable");
    const share = assessment?.scene_share;
    const isConsistent = assessment?.scene_consistent ?? (share != null && share >= 0.67);
    const sampledFrames = assessment?.sampled_frames ?? 0;

    if (!hasScene) {
        return <div className="scene-assessment scene-assessment-unavailable">
            <div className="scene-assessment-mark">?</div>
            <div className="scene-assessment-copy">
                <strong>Setting information is unavailable</strong>
                <p>{assessment?.explanation || "This recording was reviewed before setting information was available. Analyze it again to add a setting estimate."}</p>
            </div>
        </div>;
    }

    const expectedUse = assessment?.expected_use_context_verified ?? assessment?.expected_shooting_range_detected ?? false;
    const expectedUseContexts = assessment?.expected_use_contexts ?? [];
    const sceneTitle = isConsistent
        ? scene!.replace(/\b\w/g, letter => letter.toUpperCase())
        : "Unclear setting";

    return <div className="scene-assessment">
        <div className="scene-assessment-top">
            <div className="scene-assessment-mark">⌖</div>
            <div className="scene-assessment-copy">
                <span className="scene-assessment-kicker">{isConsistent ? "MOST COMMON VISUAL SETTING" : "SCENE CLASSIFICATION · UNCERTAIN"}</span>
                <strong>{sceneTitle}</strong>
                <p>{sampledFrames} frames sampled · {isConsistent
                    ? `same scene led in ${Math.round((share ?? 0) * 100)}% of samples`
                    : `leading guess appeared in only ${Math.round((share ?? 0) * 100)}% of samples`}</p>
            </div>
            <span className={`scene-context-status ${expectedUse ? "verified" : "unverified"}`}>
                {expectedUse ? "SETTING MATCH FOUND" : "NO SETTING MATCH"}
            </span>
        </div>
        {expectedUseContexts.length > 0 && <div className="scene-alternatives">
            <span>Matched context</span>
            {expectedUseContexts.map(item => <span className="scene-chip" key={`${item.item}-${item.scene}`}>
                {item.item.replace(/_/g, " ")} · {item.scene}
            </span>)}
        </div>}
        <p className="scene-stability-explanation">
            {assessment?.scene_explanation || (isConsistent
                ? `The same setting suggestion appeared in ${Math.round((share ?? 0) * 100)}% of the selected frames.`
                : `The setting suggestions differed between frames. The leading suggestion appeared in only ${Math.round((share ?? 0) * 100)}%, so the exact place is not shown.`)}
        </p>
        <p className="scene-assessment-explanation">
            {assessment?.explanation || (expectedUse
                ? "Expected-use context was found. This is a contextual clue, not a guarantee about intent."
                : "No setting match was found. This does not prove that a threat is present or absent. Review any flagged item and the activity around it.")}
        </p>
        <small className="scene-assessment-method">The setting is estimated from selected frames. Darkness, camera angle, or blocked views can make it difficult to recognize.</small>
    </div>;
}
