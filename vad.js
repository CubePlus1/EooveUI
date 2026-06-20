(function initVad(root) {
  function updateVoiceGate(gate, options) {
    const now = options.now;
    const level = options.level;
    const threshold = options.threshold;
    const minVoiceMs = options.minVoiceMs;

    if (level < threshold) {
      gate.voiceStartedAt = 0;
      return false;
    }

    if (!gate.voiceStartedAt) gate.voiceStartedAt = now;
    return now - gate.voiceStartedAt >= minVoiceMs;
  }

  function resetVoiceGate(gate) {
    gate.voiceStartedAt = 0;
  }

  const api = { updateVoiceGate, resetVoiceGate };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.JarvisVad = api;
})(typeof window !== "undefined" ? window : globalThis);
