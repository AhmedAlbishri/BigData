"""
Emotion Detector module using the FER (Facial Expression Recognition) library.
Maps raw FER emotions to a simplified set: happy, frustrated, angry, neutral.
"""

import base64
import logging

import cv2
import numpy as np

logger = logging.getLogger(__name__)

# Lazy-loaded FER detector (avoids slow TF import at module load time)
_detector = None


def _get_detector():
    global _detector
    if _detector is None:
        try:
            from fer import FER
            _detector = FER(mtcnn=False)
            logger.info("FER detector loaded successfully.")
        except Exception as exc:
            logger.error("Failed to load FER detector: %s", exc)
            _detector = None
    return _detector


# Map FER's 7-class output to our 4-class output
_EMOTION_MAP = {
    "happy": "happy",
    "neutral": "neutral",
    "surprise": "neutral",
    "angry": "angry",
    "fear": "frustrated",
    "disgust": "frustrated",
    "sad": "frustrated",
}


def _map_emotion(raw: str) -> str:
    return _EMOTION_MAP.get(raw, "neutral")


def detect_from_base64(b64_image: str) -> str:
    """
    Decode a base64-encoded JPEG/PNG image and return the dominant emotion.

    Returns one of: 'happy', 'angry', 'frustrated', 'neutral'.
    Falls back to 'neutral' on any error (no face, bad image, model failure).
    """
    try:
        # Strip data-URI prefix if present (data:image/jpeg;base64,...)
        if "," in b64_image:
            b64_image = b64_image.split(",", 1)[1]

        image_bytes = base64.b64decode(b64_image)
        nparr = np.frombuffer(image_bytes, np.uint8)
        frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)

        if frame is None:
            return "neutral"

        detector = _get_detector()
        if detector is None:
            return "neutral"

        results = detector.detect_emotions(frame)
        if not results:
            return "neutral"

        # Pick the face with the highest detection confidence
        best = max(results, key=lambda r: r.get("box", [0, 0, 0, 0])[2])
        emotions = best.get("emotions", {})
        if not emotions:
            return "neutral"

        dominant = max(emotions, key=emotions.get)
        mapped = _map_emotion(dominant)
        logger.debug("Raw emotion: %s → mapped: %s", dominant, mapped)
        return mapped

    except Exception as exc:
        logger.warning("Emotion detection error: %s", exc)
        return "neutral"
