"""
Emotion-Aware Accessibility Demo
Patient Appointment Registration — Flask + Flask-SocketIO server
"""

import logging
import os

import eventlet
eventlet.monkey_patch()  # Must be before other imports for async to work

from flask import Flask, render_template, request, jsonify
from flask_socketio import SocketIO, emit

from emotion_detector import detect_from_base64

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

app = Flask(__name__)
app.secret_key = os.urandom(24)

socketio = SocketIO(
    app,
    cors_allowed_origins="*",
    async_mode="eventlet",
    logger=False,
    engineio_logger=False,
)


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/submit", methods=["POST"])
def submit():
    """Handle appointment form submission."""
    form_data = {
        "name": request.form.get("name", "").strip(),
        "dob": request.form.get("dob", "").strip(),
        "phone": request.form.get("phone", "").strip(),
        "doctor": request.form.get("doctor", "").strip(),
        "appt_date": request.form.get("appt_date", "").strip(),
        "appt_time": request.form.get("appt_time", "").strip(),
        "reason": request.form.get("reason", "").strip(),
    }
    logger.info("Appointment submitted: %s", form_data)
    return render_template("confirmation.html", data=form_data)


# ---------------------------------------------------------------------------
# SocketIO events
# ---------------------------------------------------------------------------

@socketio.on("connect")
def on_connect():
    logger.info("Client connected: %s", request.sid)
    emit("connected", {"status": "ok"})


@socketio.on("disconnect")
def on_disconnect():
    logger.info("Client disconnected: %s", request.sid)


@socketio.on("analyze_frame")
def handle_frame(data):
    """
    Receive a base64-encoded camera frame from the browser,
    run emotion detection, and emit the result back.

    Expected payload: { "image": "<base64 string>" }
    Emits: { "emotion": "<happy|angry|frustrated|neutral>" }
    """
    b64_image = data.get("image", "")
    if not b64_image:
        emit("emotion_result", {"emotion": "neutral"})
        return

    emotion = detect_from_base64(b64_image)
    emit("emotion_result", {"emotion": emotion})


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    logger.info("Starting server on http://0.0.0.0:%d", port)
    socketio.run(app, host="0.0.0.0", port=port, debug=False)
