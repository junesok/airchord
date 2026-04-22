import * as Tone from 'tone';

// 좌측 원: 4코드 (C Major 키, 시계 방향 C→G→Am→F)
export const LEFT_ZONES = [
  { label: 'C',  notes: ['C4', 'E4', 'G4'] },
  { label: 'G',  notes: ['G3', 'B3', 'D4'] },
  { label: 'Am', notes: ['A3', 'C4', 'E4'] },
  { label: 'F',  notes: ['F3', 'A3', 'C4'] },
];

// 우측 원: C Major Pentatonic 고정 (C D E G A)
export const PENTA_SCALES = {
  C: ['C4', 'D4', 'E4', 'G4', 'A4'],
};

export class AudioEngine {
  constructor() {
    this.initialized  = false;
    this.master       = null;
    this._activeZones = { Left: null, Right: null };
  }

  async start() {
    if (this.initialized) return;
    await Tone.start();

    this.master = new Tone.Gain(1).toDestination();

    // ── Chord Piano (좌측 원) ──────────────────────────────
    this._piano = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle8' },
      envelope: { attack: 0.04, decay: 0.5, sustain: 0.5, release: 2.5 },
      volume: -6,
    });
    this._piano.chain(new Tone.Reverb({ decay: 2.5, wet: 0.35 }), this.master);

    // ── Melody (우측 원) ───────────────────────────────────
    this._melody = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'sine' },
      envelope: { attack: 0.02, decay: 0.3, sustain: 0.6, release: 1.5 },
      volume: -4,
    });
    this._melody.chain(new Tone.Reverb({ decay: 1.5, wet: 0.25 }), this.master);

    this.initialized = true;
  }

  // ── Chord (좌측 원) ────────────────────────────────────────
  updateChordZone(sectorIdx, handedness, velocity = 0.65, octaveShift = 0) {
    if (!this.initialized) return;
    const z = this._activeZones[handedness];
    if (z && z.type === 'chord' && z.sectorIdx === sectorIdx && z.octave === octaveShift) return;

    const baseNotes = LEFT_ZONES[sectorIdx].notes;
    const notes     = octaveShift !== 0
      ? baseNotes.map(n => this._shiftNote(n, octaveShift))
      : baseNotes;

    this.releaseZone(handedness);
    this._piano.triggerAttack(notes, Tone.now(), velocity);
    this._activeZones[handedness] = { type: 'chord', sectorIdx, octave: octaveShift, notes };
  }

  // ── Melody (우측 원) ───────────────────────────────────────
  updateMelodyNote(baseNote, handedness, velocity = 0.7, octaveShift = 0) {
    if (!this.initialized) return;
    const z = this._activeZones[handedness];
    if (z && z.type === 'melody' && z.baseNote === baseNote && z.octave === octaveShift) return;

    const note = octaveShift !== 0 ? this._shiftNote(baseNote, octaveShift) : baseNote;

    this.releaseZone(handedness);
    this._melody.triggerAttack([note], Tone.now(), velocity);
    this._activeZones[handedness] = { type: 'melody', baseNote, octave: octaveShift, notes: [note] };
  }

  releaseZone(handedness) {
    const z = this._activeZones[handedness];
    if (!z) return;
    const synth = z.type === 'melody' ? this._melody : this._piano;
    synth.triggerRelease(z.notes, Tone.now());
    this._activeZones[handedness] = null;
  }

  getActiveChordLabel(handedness) {
    const z = this._activeZones[handedness];
    if (!z || z.type !== 'chord') return null;
    const label = LEFT_ZONES[z.sectorIdx].label;
    return z.octave > 0 ? label + ' ↑' : z.octave < 0 ? label + ' ↓' : label;
  }

  getActiveMelodyLabel(handedness) {
    const z = this._activeZones[handedness];
    if (!z || z.type !== 'melody') return null;
    return z.notes[0].replace(/\d+$/, '');
  }

  releaseAll() {
    if (!this.initialized) return;
    this._piano.releaseAll();
    this._melody.releaseAll();
  }

  _releaseAllZones() {
    ['Left', 'Right'].forEach(h => this.releaseZone(h));
  }

  _shiftNote(note, octaves) {
    const m = note.match(/^([A-G][#b]?)(\d+)$/);
    if (!m) return note;
    return m[1] + (parseInt(m[2]) + octaves);
  }
}
