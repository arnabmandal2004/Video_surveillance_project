"""
Video I/O utilities. Streaming-friendly (no full-video load into RAM).
"""
import os
import subprocess
import cv2
from dataclasses import dataclass


@dataclass
class VideoInfo:
    path: str
    fps: float
    width: int
    height: int
    frame_count: int
    duration_sec: float


def open_video(path: str) -> cv2.VideoCapture:
    if not os.path.exists(path):
        raise FileNotFoundError(f"Video not found: {path}")
    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        raise IOError(f"Failed to open video: {path}")
    return cap


def get_video_info(path: str) -> VideoInfo:
    cap = open_video(path)
    try:
        fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        duration = frame_count / fps if fps > 0 else 0.0
        return VideoInfo(path=path, fps=fps, width=width, height=height,
                          frame_count=frame_count, duration_sec=duration)
    finally:
        cap.release()


def frame_generator(path: str):
    """
    Yields (frame_idx, timestamp_sec, frame_bgr) one at a time.
    Caller is responsible for breaking out of the loop if needed.
    """
    cap = open_video(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    idx = 0
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            timestamp = idx / fps
            yield idx, timestamp, frame
            idx += 1
    finally:
        cap.release()


class BrowserVideoWriter:
    """Pipe OpenCV BGR frames into H.264 so generated MP4s play in browsers."""

    def __init__(self, output_path: str, fps: float, width: int, height: int):
        try:
            from imageio_ffmpeg import get_ffmpeg_exe
        except ImportError as exc:
            raise RuntimeError(
                "Install the backend requirements to encode browser-playable H.264 video."
            ) from exc

        command = [
            get_ffmpeg_exe(), "-hide_banner", "-loglevel", "error", "-y",
            "-f", "rawvideo", "-pix_fmt", "bgr24",
            "-video_size", f"{width}x{height}", "-framerate", str(fps),
            "-i", "pipe:0", "-an", "-c:v", "libx264", "-preset", "veryfast",
            "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            safe_path(output_path),
        ]
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        self.process = subprocess.Popen(
            command, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL, creationflags=creationflags,
        )
        self.width = width
        self.height = height

    def isOpened(self) -> bool:
        return self.process.poll() is None

    def write(self, frame) -> None:
        if not self.isOpened() or self.process.stdin is None:
            raise RuntimeError("H.264 video encoder stopped before writing all frames.")
        if frame.shape[:2] != (self.height, self.width):
            raise ValueError("Annotated frame dimensions changed during video encoding.")
        self.process.stdin.write(frame.tobytes())

    def release(self) -> None:
        if self.process.stdin and not self.process.stdin.closed:
            self.process.stdin.close()
        return_code = self.process.wait(timeout=300)
        if return_code:
            raise RuntimeError(f"H.264 video encoding failed (ffmpeg exit {return_code}).")


def make_video_writer(output_path: str, fps: float, width: int, height: int):
    safe_output_path = safe_path(output_path)
    return BrowserVideoWriter(safe_output_path, fps, width, height)


def safe_path(path: str) -> str:
    """Ensure parent directory exists; return normalized (Windows-safe) path string."""
    norm = os.path.normpath(path)
    parent = os.path.dirname(norm)
    if parent:
        os.makedirs(parent, exist_ok=True)
    return norm
