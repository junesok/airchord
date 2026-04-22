// Landmark indices: 0=wrist, 4=thumb tip, 8=index tip, 12=middle tip, 16=ring tip, 20=pinky tip
// PIP joints: 6=index pip, 10=middle pip, 14=ring pip, 18=pinky pip

class VelocityTracker {
  constructor(bufferSize = 7) {
    this.buf = [];
    this.size = bufferSize;
  }

  push(y, t) {
    this.buf.push({ y, t });
    if (this.buf.length > this.size) this.buf.shift();
  }

  velocity() {
    if (this.buf.length < 2) return 0;
    const first = this.buf[0];
    const last = this.buf[this.buf.length - 1];
    const dt = last.t - first.t;
    return dt > 0 ? (last.y - first.y) / dt : 0;
  }
}

export class GestureRecognizer {
  constructor() {
    this.trackers = {
      Left: new VelocityTracker(),
      Right: new VelocityTracker(),
    };
    this.drumCooldown = { Left: false, Right: false };
  }

  recognize(landmarks, handedness, timestamp) {
    const lm = landmarks;
    const tracker = this.trackers[handedness];
    tracker.push(lm[0].y, timestamp);
    const velY = tracker.velocity();

    const fingers = this._extendedFingers(lm);
    const extendedCount = fingers.filter(Boolean).length;
    const isFist = extendedCount === 0;
    const isPeace = fingers[0] && fingers[1] && !fingers[2] && !fingers[3]; // V sign
    const pinchDist = this._pinchDist(lm);

    // 드럼 타격: 빠른 하강 + 쿨다운
    let isDrumStroke = false;
    if (velY > 0.003 && !this.drumCooldown[handedness]) {
      isDrumStroke = true;
      this.drumCooldown[handedness] = true;
      setTimeout(() => {
        this.drumCooldown[handedness] = false;
      }, 280);
    }

    return {
      handedness,
      wrist: lm[0],
      indexTip: lm[8],
      fingers,
      extendedCount,
      pinchDist,
      isFist,
      isPeace,
      isDrumStroke,
    };
  }

  _extendedFingers(lm) {
    // [index, middle, ring, pinky] — tip.y < pip.y → 손가락이 펴진 상태
    return [
      [8, 6],
      [12, 10],
      [16, 14],
      [20, 18],
    ].map(([tip, pip]) => lm[tip].y < lm[pip].y);
  }

  _pinchDist(lm) {
    return Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y);
  }
}
