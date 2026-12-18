
const recordBtn = document.getElementById("recordBtn");
const stopBtn = document.getElementById("stopBtn");
const audioFile = document.getElementById("audioFile");
const audioPlayer = document.getElementById("audioPlayer");
const analyseBtn = document.getElementById("analyseBtn");

const recordStatus = document.getElementById("recordStatus");
const recordVisual = document.getElementById("recordVisual");
const timerDisplay = document.getElementById("timer");
const toast = document.getElementById("toast");

let mediaRecorder = null;
let mediaStream = null;
let recordedChunks = [];
let audioBlob = null;
let audioURL = null;
let timerInterval = null;
let recordingStart = 0;
let recordingSeconds = 0;
let busy = false;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => {
    toast.classList.remove("show");
  }, 3500);
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function setAudio(blob, name) {
  if (audioURL) URL.revokeObjectURL(audioURL);

  audioBlob = blob;
  audioURL = URL.createObjectURL(blob);

  audioPlayer.src = audioURL;
  document.getElementById("audioName").textContent = name;
  document.getElementById("fileInfo").textContent = name;

  analyseBtn.disabled = false;
  document.getElementById("audioDuration").textContent = "Audio ready";

  document.getElementById("resultStatus").textContent = "READY TO ANALYSE";

  resetResults();
}

function resetResults() {
  document.getElementById("mainEmotion").textContent = "No analysis yet";
  document.getElementById("emotionIcon").textContent = "◎";
  document.getElementById("emotionDescription").textContent =
    "Your audio is ready. Select Analyse voice to explore its acoustic characteristics.";

  document.getElementById("scoreList").innerHTML =
    '<div class="empty-results">Your analysis indicators will appear here.</div>';

  ["energy", "pitch", "steady"].forEach(name => {
    document.getElementById(name + "Value").textContent = "—";
    document.getElementById(name + "Bar").style.width = "0%";
  });
}

recordBtn.addEventListener("click", startRecording);
stopBtn.addEventListener("click", stopRecording);

async function startRecording() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    showToast("Microphone recording is not supported in this browser.");
    return;
  }

  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });

    recordedChunks = [];

    const mimeTypes = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4"
    ];

    const supportedType = mimeTypes.find(type =>
      MediaRecorder.isTypeSupported(type)
    );

    mediaRecorder = supportedType
      ? new MediaRecorder(mediaStream, { mimeType: supportedType })
      : new MediaRecorder(mediaStream);

    mediaRecorder.ondataavailable = event => {
      if (event.data && event.data.size > 0) {
        recordedChunks.push(event.data);
      }
    };

    mediaRecorder.onstop = () => {
      const blob = new Blob(recordedChunks, {
        type: mediaRecorder.mimeType || "audio/webm"
      });

      if (blob.size > 0) {
        setAudio(blob, "Microphone recording");
        showToast("Recording ready for analysis.");
      } else {
        showToast("The recording was empty. Please try again.");
      }

      mediaStream?.getTracks().forEach(track => track.stop());
      mediaStream = null;
    };

    mediaRecorder.start();

    recordingStart = Date.now();
    recordingSeconds = 0;

    recordBtn.disabled = true;
    stopBtn.disabled = false;
    audioFile.disabled = true;

    recordStatus.textContent = "Recording in progress...";
    recordVisual.classList.add("recording");

    timerInterval = setInterval(() => {
      recordingSeconds = Math.floor((Date.now() - recordingStart) / 1000);
      timerDisplay.textContent = formatTime(recordingSeconds);

      if (recordingSeconds >= 60) stopRecording();
    }, 250);

  } catch (error) {
    showToast("Microphone access was unavailable. Check your browser permissions.");
  }
}

function stopRecording() {
  if (!mediaRecorder || mediaRecorder.state !== "recording") return;

  mediaRecorder.stop();
  clearInterval(timerInterval);

  recordBtn.disabled = false;
  stopBtn.disabled = true;
  audioFile.disabled = false;

  recordStatus.textContent = "Recording completed";
  recordVisual.classList.remove("recording");
}

audioFile.addEventListener("change", event => {
  const file = event.target.files[0];
  if (!file) return;

  if (!file.type.startsWith("audio/")) {
    showToast("Please select a valid audio file.");
    audioFile.value = "";
    return;
  }

  if (file.size > 25 * 1024 * 1024) {
    showToast("Please choose an audio file smaller than 25 MB.");
    audioFile.value = "";
    return;
  }

  setAudio(file, file.name);
  showToast("Audio uploaded successfully.");
});

analyseBtn.addEventListener("click", analyseAudio);

async function analyseAudio() {
  if (!audioBlob || busy) return;

  busy = true;
  analyseBtn.disabled = true;
  analyseBtn.textContent = "Analysing...";

  document.getElementById("resultStatus").textContent = "ANALYSING";

  try {
    const arrayBuffer = await audioBlob.arrayBuffer();
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) {
      throw new Error("Web Audio API is not supported.");
    }

    const context = new AudioContextClass();

    try {
      await context.resume();

      const audioBuffer = await context.decodeAudioData(arrayBuffer);
      const features = extractFeatures(audioBuffer);
      const result = estimateTone(features);

      displayResults(features, result);
    } finally {
      await context.close();
    }

  } catch (error) {
    console.error("Audio analysis error:", error);
    showToast("Could not analyse this audio format. Try a WAV or MP3 file.");
    document.getElementById("resultStatus").textContent = "ANALYSIS FAILED";
  } finally {
    busy = false;
    analyseBtn.disabled = !audioBlob;
    analyseBtn.textContent = "✦ Analyse voice";
  }
}

// Extract simple acoustic characteristics from audio.
function extractFeatures(buffer) {
  const channel = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;

  const frameSize = Math.floor(sampleRate * 0.04);
  const energies = [];
  const pitches = [];

  for (let start = 0; start + frameSize < channel.length; start += frameSize) {
    let sumSquares = 0;
    let zeroCrossings = 0;

    for (let i = 0; i < frameSize; i++) {
      const current = channel[start + i];
      const previous = channel[start + i - 1] || 0;

      sumSquares += current * current;

      if ((current >= 0 && previous < 0) ||
          (current < 0 && previous >= 0)) {
        zeroCrossings++;
      }
    }

    const rms = Math.sqrt(sumSquares / frameSize);
    const zcr = zeroCrossings / frameSize;

    energies.push(rms);

    // Ignore very quiet sections when estimating pitch.
    if (rms > 0.015) {
      const pitch = estimatePitch(channel, start, frameSize, sampleRate);
      if (pitch > 65 && pitch < 500) pitches.push(pitch);
    }
  }

  if (energies.length < 5) {
    throw new Error("Audio recording is too short.");
  }

  const averageEnergy =
    energies.reduce((a, b) => a + b, 0) / energies.length;

  const sortedEnergy = [...energies].sort((a, b) => a - b);
  const energyVariation = standardDeviation(energies);

  const voicedPitches = pitches.filter(p => p > 0);
  const averagePitch = voicedPitches.length
    ? voicedPitches.reduce((a, b) => a + b, 0) / voicedPitches.length
    : 0;

  const pitchVariation = voicedPitches.length > 1
    ? standardDeviation(voicedPitches) / (averagePitch || 1)
    : 0;

  const quietFrames = energies.filter(e => e < 0.008).length;
  const quietRatio = quietFrames / energies.length;

  const normalizedEnergy = Math.min(1, averageEnergy / 0.16);
  const normalizedPitchVariation = Math.min(1, pitchVariation / 0.5);
  const normalizedSteadiness = Math.max(
    0,
    1 - Math.min(1, energyVariation / (averageEnergy + 0.001))
  );

  return {
    averageEnergy,
    averagePitch,
    energyVariation,
    pitchVariation,
    quietRatio,
    normalizedEnergy,
    normalizedPitchVariation,
    normalizedSteadiness,
    duration: buffer.duration,
    frames: energies.length,
    loudness: sortedEnergy[Math.floor(sortedEnergy.length * 0.9)]
  };
}

function estimatePitch(data, start, frameSize, sampleRate) {
  // Basic autocorrelation pitch estimate.
  const minLag = Math.floor(sampleRate / 500);
  const maxLag = Math.min(
    Math.floor(sampleRate / 65),
    Math.floor(frameSize / 2)
  );

  let bestLag = -1;
  let bestCorrelation = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let correlation = 0;
    let energyA = 0;
    let energyB = 0;

    for (let i = 0; i < frameSize - lag; i++) {
      const a = data[start + i];
      const b = data[start + i + lag];

      correlation += a * b;
      energyA += a * a;
      energyB += b * b;
    }

    const normalized = correlation /
      Math.sqrt((energyA * energyB) || 1);

    if (normalized > bestCorrelation) {
      bestCorrelation = normalized;
      bestLag = lag;
    }
  }

  if (bestLag < 0 || bestCorrelation < 0.55) return 0;

  return sampleRate / bestLag;
}

function standardDeviation(values) {
  if (!values.length) return 0;

  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((sum, value) =>
    sum + Math.pow(value - mean, 2), 0
  ) / values.length;

  return Math.sqrt(variance);
}

// These are illustrative acoustic indicators, not validated emotion predictions.
function estimateTone(features) {
  const energy = features.normalizedEnergy;
  const variation = features.normalizedPitchVariation;
  const steadiness = features.normalizedSteadiness;

  const scores = {
    "Upbeat / animated": 20 + energy * 40 + variation * 35,
    "Subdued / soft": 20 + (1 - energy) * 45 + (1 - variation) * 20,
    "Tense / intense": 15 + energy * 35 + variation * 20 +
      (1 - steadiness) * 25,
    "Calm / steady": 20 + (1 - energy) * 25 + steadiness * 40,
    "Expressive": 15 + variation * 55 + energy * 20
  };

  const entries = Object.entries(scores).map(([name, score]) => ({
    name,
    score: Math.round(Math.min(95, Math.max(5, score)))
  }));

  entries.sort((a, b) => b.score - a.score);

  const descriptions = {
    "Upbeat / animated":
      "The sample has relatively energetic vocal characteristics and/or noticeable pitch movement.",
    "Subdued / soft":
      "The sample has relatively low vocal energy or limited pitch movement.",
    "Tense / intense":
      "The sample shows a combination of vocal energy and acoustic variation. This does not establish stress or anger.",
    "Calm / steady":
      "The sample has comparatively steady acoustic characteristics.",
    "Expressive":
      "The voice shows noticeable pitch variation, which can occur in expressive speech."
  };

  const icons = {
    "Upbeat / animated": "☀",
    "Subdued / soft": "☁",
    "Tense / intense": "⚡",
    "Calm / steady": "◉",
    "Expressive": "〰"
  };

  return {
    primary: entries[0].name,
    scores: entries,
    description: descriptions[entries[0].name],
    icon: icons[entries[0].name]
  };
}

function displayResults(features, result) {
  document.getElementById("mainEmotion").textContent = result.primary;
  document.getElementById("emotionIcon").textContent = result.icon;
  document.getElementById("emotionDescription").textContent = result.description;
  document.getElementById("resultStatus").textContent = "ANALYSIS COMPLETE";

  setMetric("energy", features.normalizedEnergy);
  setMetric("pitch", features.normalizedPitchVariation);
  setMetric("steady", features.normalizedSteadiness);

  document.getElementById("scoreList").innerHTML = result.scores.map(item => `
    <div class="score-item">
      <div>
        <span>${escapeHTML(item.name)}</span>
        <strong>${item.score}/100</strong>
      </div>
      <div class="track">
        <div style="width:${item.score}%"></div>
      </div>
    </div>
  `).join("");

  document.getElementById("audioDuration").textContent =
    `Duration: ${features.duration.toFixed(1)} seconds`;

  showToast("Acoustic analysis completed.");
}

function setMetric(name, value) {
  const percentage = Math.round(value * 100);

  document.getElementById(name + "Value").textContent =
    percentage + "/100";

  document.getElementById(name + "Bar").style.width =
    percentage + "%";
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

audioPlayer.addEventListener("loadedmetadata", () => {
  if (Number.isFinite(audioPlayer.duration)) {
    document.getElementById("audioDuration").textContent =
      `Duration: ${audioPlayer.duration.toFixed(1)} seconds`;
  }
});

window.addEventListener("beforeunload", () => {
  clearInterval(timerInterval);
  mediaStream?.getTracks().forEach(track => track.stop());

  if (audioURL) URL.revokeObjectURL(audioURL);
});
