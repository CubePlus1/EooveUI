const assert = require("assert");
const { resetVoiceGate, updateVoiceGate } = require("./vad");

function createGate() {
  return { voiceStartedAt: 0 };
}

{
  const gate = createGate();
  assert.equal(updateVoiceGate(gate, { now: 1000, level: 12, threshold: 8, minVoiceMs: 350 }), false);
  assert.equal(updateVoiceGate(gate, { now: 1250, level: 12, threshold: 8, minVoiceMs: 350 }), false);
  assert.equal(updateVoiceGate(gate, { now: 1350, level: 12, threshold: 8, minVoiceMs: 350 }), true);
}

{
  const gate = createGate();
  updateVoiceGate(gate, { now: 1000, level: 12, threshold: 8, minVoiceMs: 350 });
  assert.equal(updateVoiceGate(gate, { now: 1100, level: 4, threshold: 8, minVoiceMs: 350 }), false);
  assert.equal(gate.voiceStartedAt, 0);
  assert.equal(updateVoiceGate(gate, { now: 1300, level: 12, threshold: 8, minVoiceMs: 350 }), false);
}

{
  const gate = createGate();
  updateVoiceGate(gate, { now: 1000, level: 12, threshold: 8, minVoiceMs: 350 });
  resetVoiceGate(gate);
  assert.equal(gate.voiceStartedAt, 0);
}

console.log("vad tests passed");
