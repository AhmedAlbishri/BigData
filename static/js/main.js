/**
 * Emotion-Aware Accessibility Demo — main.js
 *
 * Responsibilities:
 *  1. Request camera access and stream video to the preview element
 *  2. Capture frames periodically and send to the server via Socket.IO
 *  3. Receive emotion classification results
 *  4. Map emotion + focused form field → context-aware audio (Web Speech API)
 */

(function () {
  "use strict";

  // ── Configuration ──────────────────────────────────────────────────────────
  const FRAME_INTERVAL_MS = 2000;   // Send a frame every 2 seconds
  const SPEAK_COOLDOWN_MS = 12000;  // Min gap between spoken messages (per field)
  const JPEG_QUALITY      = 0.65;   // JPEG compression for frame upload

  // ── State ──────────────────────────────────────────────────────────────────
  let currentEmotion  = "neutral";
  let currentField    = null;          // data-field value of focused input
  let isSpeaking      = false;
  let cameraActive    = false;
  let videoStream     = null;

  // Tracks last time we spoke for each field+emotion combo to avoid repetition
  const lastSpoken = {};   // key: `${field}__${emotion}` → timestamp

  // ── DOM references ─────────────────────────────────────────────────────────
  const video           = document.getElementById("camera-video");
  const canvas          = document.getElementById("capture-canvas");
  const ctx             = canvas.getContext("2d");
  const emotionBadge    = document.getElementById("emotion-badge");
  const cameraOverlay   = document.getElementById("camera-overlay");
  const accessBar       = document.getElementById("accessibility-bar");
  const barText         = document.getElementById("bar-text");
  const speakingIndicator = document.getElementById("speaking-indicator");
  const cameraToggleBtn = document.getElementById("camera-toggle-btn");

  // ── Context-Aware Help Messages ────────────────────────────────────────────
  // Format: HELP_MESSAGES[fieldName][emotion] = string | [string, string, ...]
  const HELP_MESSAGES = {
    name: {
      frustrated: [
        "No rush at all! Please type your first and last name in this field.",
        "Take your time. Your full name helps us identify you correctly.",
      ],
      angry: [
        "We understand this can be frustrating. Simply type your full name here.",
        "Please enter the name you go by, first and last.",
      ],
      happy: "Wonderful! Please enter your full name to get started.",
      neutral: "Please type your first and last name here.",
    },
    dob: {
      frustrated: [
        "No worries! Enter your date of birth — for example, January 15, 1950.",
        "Type your birthday here. For instance: 01/15/1950.",
      ],
      angry: [
        "Your date of birth helps us find your medical records. Example: 01/15/1950.",
        "Please enter the day, month, and year you were born.",
      ],
      happy: "Great progress! Now please enter your date of birth.",
      neutral: "Please enter your date of birth, for example 01/15/1950.",
    },
    phone: {
      frustrated: [
        "No problem! Enter your phone number with the area code, like 555-123-4567.",
        "Your phone number helps us contact you about your appointment.",
      ],
      angry: [
        "Almost there! Please type your phone number including the area code.",
        "A phone number lets us send you a reminder about your visit.",
      ],
      happy: "You're doing great! Enter your phone number with area code.",
      neutral: "Please enter your phone number, including area code.",
    },
    doctor: {
      frustrated: [
        "Click the dropdown menu to choose your doctor or department.",
        "Use the list to select which doctor you would like to see.",
      ],
      angry: [
        "Let's pick your doctor together. Click the dropdown and choose from the list.",
        "Select the doctor or department you need from the dropdown.",
      ],
      happy: "Nearly there! Choose your doctor from the dropdown list.",
      neutral: "Please select your doctor or department from the list.",
    },
    appt_date: {
      frustrated: [
        "Click the calendar icon to choose a date for your appointment.",
        "Select a day that works for you from the calendar.",
      ],
      angry: [
        "We'll get this sorted! Click the date field and pick your preferred day.",
        "Choose an appointment date by clicking the calendar.",
      ],
      happy: "Looking good! Please choose your preferred appointment date.",
      neutral: "Click the calendar to select your appointment date.",
    },
    appt_time: {
      frustrated: [
        "Choose a morning or afternoon time slot from the dropdown.",
        "Pick a time that is convenient for you.",
      ],
      angry: [
        "Almost done! Select a time slot for your appointment.",
        "Morning or afternoon — choose whichever time works best for you.",
      ],
      happy: "Almost finished! Please pick your preferred time.",
      neutral: "Please select a time slot for your appointment.",
    },
    reason: {
      frustrated: [
        "Just a few words is fine! Briefly describe the reason for your visit.",
        "You can keep it short — for example: 'routine checkup' or 'back pain'.",
      ],
      angry: [
        "Last step! Tell us in a few words why you are coming in today.",
        "A short description helps the doctor prepare for your visit.",
      ],
      happy: "Last field! Briefly describe the reason for your visit.",
      neutral: "Please describe the reason for your visit in a few words.",
    },
  };

  const EMOTION_ICONS = {
    happy:       "😊",
    neutral:     "😐",
    frustrated:  "😟",
    angry:       "😠",
  };

  const EMOTION_LABELS = {
    happy:       "Happy",
    neutral:     "Neutral",
    frustrated:  "Frustrated",
    angry:       "Angry",
  };

  // ── Socket.IO ──────────────────────────────────────────────────────────────
  const socket = io();

  socket.on("connect", () => {
    console.log("[Socket] Connected:", socket.id);
    updateBar("Camera-based emotion detection is ready. Click a field to begin.", false);
  });

  socket.on("disconnect", () => {
    console.warn("[Socket] Disconnected");
    updateBar("Connection lost. Please refresh the page.", true);
  });

  socket.on("emotion_result", ({ emotion }) => {
    if (emotion !== currentEmotion) {
      console.log("[Emotion]", currentEmotion, "→", emotion);
      currentEmotion = emotion;
      updateEmotionBadge(emotion);
    }
    maybeSpeak(emotion, currentField);
  });

  // ── Camera ─────────────────────────────────────────────────────────────────
  async function startCamera() {
    try {
      videoStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: "user" },
        audio: false,
      });
      video.srcObject = videoStream;
      await video.play();
      cameraOverlay.style.display = "none";
      cameraActive = true;
      cameraToggleBtn.textContent = "Turn Camera Off";
      console.log("[Camera] Started");
    } catch (err) {
      console.error("[Camera] Access denied or unavailable:", err);
      cameraOverlay.textContent = "Camera unavailable. Emotion detection disabled.";
    }
  }

  function stopCamera() {
    if (videoStream) {
      videoStream.getTracks().forEach(t => t.stop());
      videoStream = null;
    }
    video.srcObject = null;
    cameraActive = false;
    cameraOverlay.style.display = "flex";
    cameraOverlay.textContent = "Camera is off";
    cameraToggleBtn.textContent = "Turn Camera On";
    currentEmotion = "neutral";
    updateEmotionBadge("neutral");
  }

  cameraToggleBtn.addEventListener("click", () => {
    if (cameraActive) stopCamera();
    else startCamera();
  });

  // ── Frame Capture & Emit ───────────────────────────────────────────────────
  function captureAndSendFrame() {
    if (!cameraActive || !socket.connected) return;
    if (video.readyState < video.HAVE_CURRENT_DATA) return;

    canvas.width  = video.videoWidth  || 320;
    canvas.height = video.videoHeight || 240;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const base64 = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    socket.emit("analyze_frame", { image: base64 });
  }

  setInterval(captureAndSendFrame, FRAME_INTERVAL_MS);

  // ── Emotion Badge Update ───────────────────────────────────────────────────
  function updateEmotionBadge(emotion) {
    emotionBadge.className = "emotion-badge " + emotion;
    emotionBadge.textContent = (EMOTION_ICONS[emotion] || "❓") + " " + (EMOTION_LABELS[emotion] || "Unknown");

    // Also update emotion badge element id class
    const badge = document.getElementById("emotion-badge");
    if (badge) {
      badge.className = emotion;
      badge.innerHTML = `<span>${EMOTION_ICONS[emotion] || "❓"}</span> ${EMOTION_LABELS[emotion] || emotion}`;
    }
  }

  // ── Accessibility Status Bar ───────────────────────────────────────────────
  function updateBar(text, isAlert) {
    barText.textContent = text;
    if (isAlert) {
      accessBar.classList.add("alert");
      accessBar.querySelector(".bar-icon").textContent = "⚠️";
    } else {
      accessBar.classList.remove("alert");
      accessBar.querySelector(".bar-icon").textContent = "🔊";
    }
  }

  // ── Speech (Web Speech API) ────────────────────────────────────────────────
  function speak(text) {
    if (!("speechSynthesis" in window)) {
      console.warn("[TTS] Web Speech API not supported.");
      return;
    }
    window.speechSynthesis.cancel(); // Stop any ongoing speech

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate   = 0.88;   // Slightly slower for elderly users
    utterance.pitch  = 1.0;
    utterance.volume = 1.0;

    // Prefer a clear English voice if available
    const voices = window.speechSynthesis.getVoices();
    const preferred = voices.find(v =>
      v.lang.startsWith("en") && (v.name.includes("Female") || v.name.includes("Google") || v.name.includes("Samantha"))
    ) || voices.find(v => v.lang.startsWith("en"));
    if (preferred) utterance.voice = preferred;

    utterance.onstart = () => {
      isSpeaking = true;
      speakingIndicator.classList.add("visible");
      updateBar("🎙️ " + text, false);
    };
    utterance.onend = () => {
      isSpeaking = false;
      speakingIndicator.classList.remove("visible");
    };
    utterance.onerror = () => {
      isSpeaking = false;
      speakingIndicator.classList.remove("visible");
    };

    window.speechSynthesis.speak(utterance);
  }

  // Pick a random item from an array (or return string as-is)
  function pickMessage(msgEntry) {
    if (Array.isArray(msgEntry)) {
      return msgEntry[Math.floor(Math.random() * msgEntry.length)];
    }
    return msgEntry;
  }

  // ── Context-Aware Speak Logic ──────────────────────────────────────────────
  function maybeSpeak(emotion, field) {
    if (!field) return;

    const fieldMessages = HELP_MESSAGES[field];
    if (!fieldMessages) return;

    // Only speak on actionable emotions
    if (emotion === "neutral") return;

    const key = `${field}__${emotion}`;
    const now  = Date.now();

    // Respect cooldown per field+emotion
    if (lastSpoken[key] && now - lastSpoken[key] < SPEAK_COOLDOWN_MS) return;

    const msgEntry = fieldMessages[emotion];
    if (!msgEntry) return;

    const text = pickMessage(msgEntry);
    lastSpoken[key] = now;
    speak(text);
  }

  // ── Field Focus Tracking ───────────────────────────────────────────────────
  function initFieldTracking() {
    document.querySelectorAll("[data-field]").forEach(el => {
      el.addEventListener("focus", e => {
        const field = e.target.dataset.field;
        currentField = field;
        console.log("[Field] Focused:", field);

        // Speak a neutral greeting the first time a field is focused
        const fieldMessages = HELP_MESSAGES[field];
        if (fieldMessages) {
          const neutralKey = `${field}__first_visit`;
          if (!lastSpoken[neutralKey]) {
            lastSpoken[neutralKey] = Date.now();
            const neutralMsg = fieldMessages["neutral"] || fieldMessages["happy"];
            if (neutralMsg) {
              setTimeout(() => speak(pickMessage(neutralMsg)), 400);
            }
          }
        }
      });

      el.addEventListener("blur", () => {
        currentField = null;
      });
    });
  }

  // ── Progress Bar ───────────────────────────────────────────────────────────
  function updateProgress() {
    const fields = document.querySelectorAll("[data-field]");
    let filled = 0;
    fields.forEach(f => {
      if (f.value && f.value.trim() !== "") filled++;
    });
    const pct = Math.round((filled / fields.length) * 100);
    const bar = document.querySelector(".progress-bar-inner");
    const label = document.querySelector(".progress-label");
    if (bar) bar.style.width = pct + "%";
    if (label) label.textContent = `Form Progress: ${pct}% complete (${filled} of ${fields.length} fields)`;

    if (pct === 100) {
      speak("Excellent! All fields are filled in. You can now submit your appointment request.");
    }
  }

  function initProgressTracking() {
    document.querySelectorAll("[data-field]").forEach(el => {
      el.addEventListener("change", updateProgress);
      el.addEventListener("input", updateProgress);
    });
  }

  // ── Init ───────────────────────────────────────────────────────────────────
  function init() {
    // Ensure voices are loaded (Chrome loads them async)
    if ("speechSynthesis" in window) {
      window.speechSynthesis.getVoices(); // trigger load
      window.speechSynthesis.addEventListener("voiceschanged", () => {
        window.speechSynthesis.getVoices();
      });
    }

    initFieldTracking();
    initProgressTracking();
    startCamera();

    // Welcome message after a short delay (let page settle)
    setTimeout(() => {
      speak(
        "Welcome to the Patient Appointment Registration form. " +
        "This system will provide audio guidance as you fill in each field. " +
        "Please click on the first field to begin."
      );
    }, 1800);
  }

  // Run after DOM is ready
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

})();
