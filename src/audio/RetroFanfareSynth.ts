/**
 * 再生中のファンファーレを外部から安全停止・クリーンアップするためのハンドル
 */
export interface FanfarePlaybackHandle {
  stop: (fadeSec?: number) => void;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface ChordHit {
  readonly offsetSec: number;
  readonly durSec: number;
  readonly notes: readonly number[];
  readonly bassMidi: number;
  readonly gain: number;
}

/**
 * 90年代の日本のゲームセンターにあるレトロなメダルポーカー筐体風の
 * FM 音源／電子オルガン調ファンファーレ（約 5.5 秒・C メジャー・約 140 BPM）を再生する
 */
export function playRetroArcadeFanfare(
  ctx: AudioContext,
  destination: AudioNode,
  isSuper: boolean
): FanfarePlaybackHandle {
  const startTime = ctx.currentTime + 0.015;
  const totalDurationSec = 5.52;
  const endTime = startTime + totalDurationSec;

  const masterOut = ctx.createGain();
  masterOut.gain.setValueAtTime(1.0, startTime);
  masterOut.connect(destination);

  // ビブラート用 LFO（5.6Hz サイン波）
  const vibratoLfo = ctx.createOscillator();
  vibratoLfo.type = 'sine';
  vibratoLfo.frequency.setValueAtTime(5.6, startTime);

  const lightVibDepth = ctx.createGain();
  lightVibDepth.gain.setValueAtTime(6.5, startTime);
  vibratoLfo.connect(lightVibDepth);

  const deepVibDepth = ctx.createGain();
  deepVibDepth.gain.setValueAtTime(14, startTime);
  vibratoLfo.connect(deepVibDepth);

  const scheduledSources: AudioScheduledSourceNode[] = [vibratoLfo];
  let stopped = false;

  const spawnOrganBrassVoice = (
    midi: number,
    noteStart: number,
    noteDur: number,
    level: number,
    vibGain: GainNode,
    targetNode: AudioNode,
    cutoffAttackHz = 3350,
    cutoffHoldHz = 2650
  ): void => {
    const freq = midiToFreq(midi);
    const oscSq = ctx.createOscillator();
    const oscSaw = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    oscSq.type = 'square';
    oscSq.frequency.setValueAtTime(freq, noteStart);
    oscSq.detune.setValueAtTime(-5, noteStart);

    oscSaw.type = 'sawtooth';
    oscSaw.frequency.setValueAtTime(freq, noteStart);
    oscSaw.detune.setValueAtTime(6, noteStart);

    vibGain.connect(oscSq.detune);
    vibGain.connect(oscSaw.detune);

    // 2.5kHz〜3.5kHz 付近の抜け良いレトロ電子オルガン／シンセブラスフィルター
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(1.4, noteStart);
    filter.frequency.setValueAtTime(cutoffAttackHz, noteStart);
    filter.frequency.exponentialRampToValueAtTime(
      cutoffHoldHz,
      noteStart + Math.min(0.14, noteDur * 0.6)
    );

    const attackEnd = noteStart + Math.min(0.015, noteDur * 0.25);
    const releaseStart = Math.max(attackEnd, noteStart + noteDur - Math.min(0.06, noteDur * 0.3));
    const stopAt = noteStart + noteDur + 0.03;

    env.gain.setValueAtTime(0.0001, noteStart);
    env.gain.linearRampToValueAtTime(level, attackEnd);
    env.gain.setValueAtTime(level * 0.88, releaseStart);
    env.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    oscSq.connect(filter);
    oscSaw.connect(filter);
    filter.connect(env);
    env.connect(targetNode);

    oscSq.start(noteStart);
    oscSaw.start(noteStart);
    oscSq.stop(stopAt + 0.01);
    oscSaw.stop(stopAt + 0.01);
    scheduledSources.push(oscSq, oscSaw);
  };

  const spawnBassVoice = (midi: number, noteStart: number, noteDur: number, level: number): void => {
    const freq = midiToFreq(midi);
    const oscTri = ctx.createOscillator();
    const oscSq = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    oscTri.type = 'triangle';
    oscTri.frequency.setValueAtTime(freq, noteStart);

    oscSq.type = 'square';
    oscSq.frequency.setValueAtTime(freq, noteStart);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, noteStart);

    const stopAt = noteStart + noteDur + 0.03;
    env.gain.setValueAtTime(0.0001, noteStart);
    env.gain.linearRampToValueAtTime(level, noteStart + 0.012);
    env.gain.setValueAtTime(level * 0.85, Math.max(noteStart + 0.015, noteStart + noteDur * 0.7));
    env.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    oscTri.connect(filter);
    oscSq.connect(filter);
    filter.connect(env);
    env.connect(masterOut);

    oscTri.start(noteStart);
    oscSq.start(noteStart);
    oscTri.stop(stopAt + 0.01);
    oscSq.stop(stopAt + 0.01);
    scheduledSources.push(oscTri, oscSq);
  };

  // =========================================================================
  // 1. 0.0 〜 1.2秒: 低音から高音へ駆け上がる高速分散和音（Cメジャー 140 BPM）
  // =========================================================================
  const arpStep = 60 / 140 / 4; // 約 0.107s（16分音符）
  const arpNotes: readonly number[] = [
    60, // C4
    64, // E4
    67, // G4
    72, // C5
    76, // E5
    79, // G5
    84, // C6
    79, // G5
    81, // A5
    83, // B5
    84, // C6
  ];
  arpNotes.forEach((midi, idx) => {
    const t = startTime + idx * arpStep;
    const isLast = idx === arpNotes.length - 1;
    const dur = isLast ? 0.14 : arpStep * 0.92;
    spawnOrganBrassVoice(midi, t, dur, 0.11, lightVibDepth, masterOut, 3500, 2800);
  });
  // 駆け上がりの基盤を支えるベース音 C3 -> G3
  spawnBassVoice(48, startTime, 0.58, 0.13);
  spawnBassVoice(55, startTime + 0.6, 0.56, 0.13);

  // =========================================================================
  // 2. 1.2 〜 3.5秒: キャッチーな弾むメジャー和音リズム（タッタラッ、タッ、タッ、タッ、タッ）
  // =========================================================================
  const chordHits: readonly ChordHit[] = [
    // 前半: F -> F -> G! / C -> G -> C
    { offsetSec: 1.2, durSec: 0.11, notes: [65, 69, 72, 77], bassMidi: 53, gain: 0.075 }, // F
    { offsetSec: 1.33, durSec: 0.095, notes: [65, 69, 72, 77], bassMidi: 53, gain: 0.072 }, // F
    { offsetSec: 1.45, durSec: 0.24, notes: [67, 71, 74, 79], bassMidi: 55, gain: 0.082 }, // G
    { offsetSec: 1.74, durSec: 0.16, notes: [64, 67, 72, 76], bassMidi: 48, gain: 0.078 }, // C
    { offsetSec: 1.94, durSec: 0.16, notes: [62, 67, 71, 74], bassMidi: 55, gain: 0.078 }, // G
    { offsetSec: 2.14, durSec: 0.16, notes: [64, 67, 72, 79], bassMidi: 48, gain: 0.08 }, // C

    // 後半: F -> F -> G! / C -> F -> G7!
    { offsetSec: 2.34, durSec: 0.11, notes: [65, 69, 72, 81], bassMidi: 53, gain: 0.076 }, // F
    { offsetSec: 2.47, durSec: 0.095, notes: [65, 69, 72, 81], bassMidi: 53, gain: 0.074 }, // F
    { offsetSec: 2.59, durSec: 0.24, notes: [67, 71, 74, 83], bassMidi: 55, gain: 0.084 }, // G
    { offsetSec: 2.88, durSec: 0.16, notes: [64, 67, 72, 79], bassMidi: 48, gain: 0.08 }, // C
    { offsetSec: 3.07, durSec: 0.16, notes: [65, 69, 72, 81], bassMidi: 53, gain: 0.08 }, // F
    { offsetSec: 3.26, durSec: 0.19, notes: [67, 71, 74, 77, 83], bassMidi: 55, gain: 0.082 }, // G7
  ];

  for (const hit of chordHits) {
    const t = startTime + hit.offsetSec;
    for (const midi of hit.notes) {
      spawnOrganBrassVoice(midi, t, hit.durSec, hit.gain, lightVibDepth, masterOut, 3400, 2600);
    }
    spawnBassVoice(hit.bassMidi, t, hit.durSec + 0.02, 0.14);
  }

  // =========================================================================
  // 3. 3.5 〜 5.5秒: 豪華な C メジャー和音ロングトーン（トレモロ＋ビブラート＆綺麗フェード）
  // =========================================================================
  const finaleStart = startTime + 3.5;
  const finaleDur = 2.0;

  // トレモロ付きサブバス（AM変調 5.6Hz ±9%）
  const tremoloBus = ctx.createGain();
  tremoloBus.gain.setValueAtTime(1.0, finaleStart);

  const tremoloLfo = ctx.createOscillator();
  tremoloLfo.type = 'sine';
  tremoloLfo.frequency.setValueAtTime(5.6, finaleStart);
  const tremoloDepth = ctx.createGain();
  tremoloDepth.gain.setValueAtTime(0.09, finaleStart);
  tremoloLfo.connect(tremoloDepth);
  tremoloDepth.connect(tremoloBus.gain);

  const finaleFade = ctx.createGain();
  finaleFade.gain.setValueAtTime(1.0, finaleStart);
  finaleFade.gain.setValueAtTime(1.0, finaleStart + 1.05); // 4.55秒まで力強くキープ
  finaleFade.gain.exponentialRampToValueAtTime(0.0001, finaleStart + finaleDur);

  tremoloBus.connect(finaleFade);
  finaleFade.connect(masterOut);

  const finaleChordNotes: readonly number[] = isSuper
    ? [60, 64, 67, 72, 76, 79, 84] // C4, E4, G4, C5, E5, G5, C6
    : [60, 64, 67, 72, 76, 79]; // C4, E4, G4, C5, E5, G5

  for (const midi of finaleChordNotes) {
    spawnOrganBrassVoice(
      midi,
      finaleStart,
      finaleDur,
      0.065,
      deepVibDepth,
      tremoloBus,
      3500,
      2550
    );
  }
  // ベース音 C3（オクターブ補強で豪華な和音を形成）
  spawnBassVoice(48, finaleStart, finaleDur, 0.16);
  spawnBassVoice(36, finaleStart, finaleDur, 0.11);

  vibratoLfo.start(startTime);
  vibratoLfo.stop(endTime + 0.05);

  tremoloLfo.start(finaleStart);
  tremoloLfo.stop(endTime + 0.05);
  scheduledSources.push(tremoloLfo);

  const cleanupTimerId = window.setTimeout(() => {
    if (stopped) return;
    stopped = true;
    try {
      masterOut.disconnect();
    } catch {
      // ignore
    }
  }, Math.ceil((totalDurationSec + 0.18) * 1000));

  return {
    stop: (fadeSec = 0.05): void => {
      if (stopped) return;
      stopped = true;
      window.clearTimeout(cleanupTimerId);
      const t = ctx.currentTime;
      try {
        masterOut.gain.cancelScheduledValues(t);
        masterOut.gain.setValueAtTime(masterOut.gain.value, t);
        if (fadeSec > 0) {
          masterOut.gain.linearRampToValueAtTime(0.0001, t + fadeSec);
        } else {
          masterOut.gain.setValueAtTime(0.0001, t);
        }
        const stopAt = t + Math.max(0, fadeSec) + 0.02;
        for (const src of scheduledSources) {
          try {
            src.stop(stopAt);
          } catch {
            // already stopped
          }
        }
      } catch {
        // ignore
      }
      window.setTimeout(() => {
        try {
          masterOut.disconnect();
        } catch {
          // ignore
        }
      }, Math.ceil((Math.max(0, fadeSec) + 0.08) * 1000));
    },
  };
}
