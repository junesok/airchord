import { HandDetector } from './HandDetector.js';
import { GestureRecognizer } from './GestureRecognizer.js';
import { AudioEngine, LEFT_ZONES, PENTA_SCALES } from './AudioEngine.js';

const CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4],
  [0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],
  [13,17],[17,18],[18,19],[19,20],
  [0,17],
];

const HAND_COLORS = { Left: '#22ffaa', Right: '#ff5577' };

export class App {
  constructor() {
    this._detector   = new HandDetector();
    this._recognizer = new GestureRecognizer();
    this._audio      = new AudioEngine();

    this._currentZones = { Left: null, Right: null };
    this._octave       = 0; // 전역 옥타브: -2 ~ +2

    this._video  = document.getElementById('camera');
    this._canvas = document.getElementById('overlay');
    this._ctx    = this._canvas.getContext('2d');

    this._bindEvents();
  }

  _bindEvents() {
    document.getElementById('start-btn').addEventListener('click', () => this._start());
    document.getElementById('oct-down').addEventListener('click', () => this._changeOctave(-1));
    document.getElementById('oct-up').addEventListener('click',   () => this._changeOctave(+1));
  }

  async _start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      });
      this._video.srcObject = stream;
      await this._video.play();
    } catch {
      alert('카메라 권한이 필요합니다.');
      return;
    }

    await this._audio.start();

    document.getElementById('splash').classList.add('hidden');
    this._showLoading('MediaPipe 모델 로딩 중...');
    await this._detector.init();

    this._hideLoading();
    document.getElementById('controls').classList.remove('hidden');
    document.getElementById('note-display').classList.remove('hidden');

    this._video.addEventListener('loadedmetadata', () => this._syncCanvasSize());
    this._syncCanvasSize();
    this._tick();
  }

  _syncCanvasSize() {
    const W = this._video.videoWidth || 1280;
    const H = this._video.videoHeight || 720;
    if (this._canvas.width !== W || this._canvas.height !== H) {
      this._canvas.width  = W;
      this._canvas.height = H;
    }
  }

  _tick() {
    requestAnimationFrame(() => this._tick());
    if (!this._detector.ready || this._video.readyState < 2) return;

    this._syncCanvasSize();
    const ts      = performance.now();
    const results = this._detector.detect(this._video, ts);
    if (!results) return;

    const { landmarks, handednesses } = results;
    this._drawFrame(landmarks, handednesses);
    this._processGestures(landmarks, handednesses, ts);
    this._updateHandStatus(landmarks.length);
  }

  // ── 제스처 처리 ────────────────────────────────────────────

  _processGestures(landmarks, handednesses, ts) {
    const present = new Set();
    const W = this._canvas.width;
    const H = this._canvas.height;

    landmarks.forEach((lm, i) => {
      const handedness = handednesses[i][0].categoryName;
      present.add(handedness);
      const gesture = this._recognizer.recognize(lm, handedness, ts);
      this._processPiano(gesture, handedness, W, H);
    });

    ['Left', 'Right'].forEach(h => {
      if (!present.has(h)) this._releaseHand(h);
    });
  }

  _processPiano(gesture, handedness, W, H) {
    const octaveShift = this._octave;

    if (gesture.isFist) {
      this._audio.releaseZone(handedness);
      this._currentZones[handedness] = null;
      this._updateChordDisplay(handedness, null);
      return;
    }

    const zone = this._getTwoCircleZone(gesture.indexTip.x, gesture.indexTip.y, W, H);

    if (zone.type === 'chord') {
      this._currentZones[handedness] = { type: 'chord', sectorIdx: zone.sectorIdx };
      this._audio.updateChordZone(zone.sectorIdx, handedness, 0.65, octaveShift);
      this._updateChordDisplay(handedness, this._audio.getActiveChordLabel(handedness));
    } else if (zone.type === 'melody') {
      const baseNote = PENTA_SCALES['C'][zone.sectorIdx];
      this._currentZones[handedness] = { type: 'melody', sectorIdx: zone.sectorIdx };
      this._audio.updateMelodyNote(baseNote, handedness, 0.7, octaveShift);
      this._updateChordDisplay(handedness, this._audio.getActiveMelodyLabel(handedness));
    } else {
      this._audio.releaseZone(handedness);
      this._currentZones[handedness] = null;
      this._updateChordDisplay(handedness, null);
    }
  }

  _changeOctave(delta) {
    const next = this._octave + delta;
    if (next < -2 || next > 2) return;
    this._octave = next;
    // 현재 울리는 음을 새 옥타브로 즉시 재트리거
    this._audio.releaseAll();
    this._currentZones = { Left: null, Right: null };
    this._updateOctaveDisplay();
  }

  _updateOctaveDisplay() {
    const label = this._octave === 0 ? 'OCT  0'
      : this._octave > 0 ? `OCT +${this._octave}`
      : `OCT ${this._octave}`;
    document.getElementById('oct-display').textContent = label;
    document.getElementById('oct-down').disabled = this._octave <= -2;
    document.getElementById('oct-up').disabled   = this._octave >= 2;
  }

  _releaseHand(handedness) {
    this._audio.releaseZone(handedness);
    this._currentZones[handedness] = null;
    this._updateChordDisplay(handedness, null);
  }

  // ── 원형 존 파라미터 ───────────────────────────────────────

  _getCircleParams(W, H) {
    const R      = Math.min(W, H) * 0.23;
    const rInner = R * 0.28;
    return [
      { cx: W * 0.25, cy: H * 0.62, R, rInner, N: 4, circleType: 'chord'  },
      { cx: W * 0.75, cy: H * 0.62, R, rInner, N: 5, circleType: 'melody' },
    ];
  }

  _getTwoCircleZone(tipX, tipY, W, H) {
    const hx = (1 - tipX) * W;
    const hy = tipY * H;
    let best     = null;
    let bestDist = Infinity;

    for (const c of this._getCircleParams(W, H)) {
      const dx   = hx - c.cx;
      const dy   = hy - c.cy;
      const dist = Math.hypot(dx, dy);
      if (dist > c.R * 1.25 || dist >= bestDist) continue;
      bestDist = dist;

      if (dist < c.rInner) {
        best = { type: 'center' };
      } else {
        const angle     = (Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI);
        const sectorIdx = Math.floor((angle / (2 * Math.PI)) * c.N);
        best = { type: c.circleType, sectorIdx };
      }
    }
    return best ?? { type: 'outside' };
  }

  // ── UI ─────────────────────────────────────────────────────

  _updateHandStatus(count) {
    const el = document.getElementById('hand-status');
    if (count > 0) {
      el.textContent = `✋ ${count}개 손 인식 중`;
      el.className   = 'hand-status active';
    } else {
      el.textContent = '손을 화면에 보여주세요';
      el.className   = 'hand-status inactive';
    }
  }

  _updateChordDisplay(handedness, label) {
    const el = document.getElementById(handedness === 'Left' ? 'note-left' : 'note-right');
    if (el) el.textContent = label || '';
  }

  _showLoading(msg) {
    document.getElementById('loading-msg').textContent = msg;
    document.getElementById('loading').classList.remove('hidden');
  }
  _hideLoading() {
    document.getElementById('loading').classList.add('hidden');
  }

  // ── 캔버스 렌더링 ──────────────────────────────────────────

  _drawFrame(landmarks, handednesses) {
    const { _ctx: ctx, _canvas: canvas } = this;
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    this._drawPianoCircles(W, H);

    landmarks.forEach((lm, i) => {
      const handedness = handednesses[i][0].categoryName;
      this._drawHand(lm, HAND_COLORS[handedness], W, H);
    });
  }

  // ── Piano 두 원 ────────────────────────────────────────────

  _drawPianoCircles(W, H) {
    const circles    = this._getCircleParams(W, H);
    const rightZones = PENTA_SCALES['C'].map(n => ({ label: n.replace(/\d+$/, '') }));

    const ctx = this._ctx;
    ctx.font         = '11px monospace';
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle    = 'rgba(255,255,255,0.28)';
    ctx.fillText('CHORD', circles[0].cx, circles[0].cy - circles[0].R - 10);
    ctx.fillText('MELODY  (C pentatonic)', circles[1].cx, circles[1].cy - circles[1].R - 10);

    this._drawSingleCircle(circles[0], LEFT_ZONES, 'chord');
    this._drawSingleCircle(circles[1], rightZones,  'melody');
  }

  _drawSingleCircle({ cx, cy, R, rInner, N }, zonesData, circleType) {
    const ctx = this._ctx;

    const active = [];
    Object.entries(this._currentZones).forEach(([hand, zone]) => {
      if (zone && zone.type === circleType) {
        active.push({ sector: zone.sectorIdx, hand });
      }
    });

    // 도넛 세그먼트 (비활성=반투명, 활성=컬러)
    for (let i = 0; i < N; i++) {
      const a0  = (i / N) * Math.PI * 2 - Math.PI / 2;
      const a1  = ((i + 1) / N) * Math.PI * 2 - Math.PI / 2;
      const hit = active.find(a => a.sector === i);

      ctx.beginPath();
      ctx.arc(cx, cy, R, a0, a1);
      ctx.arc(cx, cy, rInner, a1, a0, true);
      ctx.closePath();

      if (hit) {
        ctx.fillStyle   = HAND_COLORS[hit.hand] + '33';
        ctx.fill();
        ctx.strokeStyle = HAND_COLORS[hit.hand] + 'bb';
        ctx.lineWidth   = 2;
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        ctx.fill();
      }
    }

    // 섹터 분할선
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth   = 1;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rInner, cy + Math.sin(a) * rInner);
      ctx.lineTo(cx + Math.cos(a) * R,      cy + Math.sin(a) * R);
      ctx.stroke();
    }

    // 바깥 원
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth   = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    // 레이블
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < N; i++) {
      const zone     = zonesData[i];
      const midAngle = ((i + 0.5) / N) * Math.PI * 2 - Math.PI / 2;
      const lx = cx + Math.cos(midAngle) * R * 0.65;
      const ly = cy + Math.sin(midAngle) * R * 0.65;
      const hit      = active.find(a => a.sector === i);
      const isActive = !!hit;
      ctx.font      = `${isActive ? 'bold' : '400'} ${isActive ? 21 : 17}px monospace`;
      ctx.fillStyle = isActive ? HAND_COLORS[hit.hand] : 'rgba(255,255,255,0.7)';
      ctx.fillText(zone.label, lx, ly);
    }

    // 중앙 무음 영역
    ctx.beginPath();
    ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
    ctx.fillStyle   = 'rgba(255,255,255,0.04)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth   = 1;
    ctx.stroke();
    ctx.font      = '12px monospace';
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillText('✕', cx, cy);
  }

  // ── 손 스켈레톤 ────────────────────────────────────────────

  _drawHand(lm, color, W, H) {
    const ctx = this._ctx;
    ctx.strokeStyle = color + '77';
    ctx.lineWidth   = 2;
    CONNECTIONS.forEach(([a, b]) => {
      ctx.beginPath();
      ctx.moveTo((1 - lm[a].x) * W, lm[a].y * H);
      ctx.lineTo((1 - lm[b].x) * W, lm[b].y * H);
      ctx.stroke();
    });
    lm.forEach((pt, idx) => {
      const x     = (1 - pt.x) * W;
      const y     = pt.y * H;
      const isKey = idx === 0 || idx % 4 === 0;
      ctx.beginPath();
      ctx.arc(x, y, isKey ? 6 : 3, 0, Math.PI * 2);
      ctx.fillStyle = isKey ? color : color + '99';
      ctx.fill();
    });

    // 검지 끝(landmark 8) 강조
    const tip = lm[8];
    const tx  = (1 - tip.x) * W;
    const ty  = tip.y * H;
    ctx.beginPath();
    ctx.arc(tx, ty, 11, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth   = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(tx, ty, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
}
