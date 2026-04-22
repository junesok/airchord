# AirChord

카메라 앞에서 손만 움직이면 음악이 됩니다.

검지손가락으로 화면 속 원형 영역을 터치하듯 가리키면 코드와 멜로디를 연주할 수 있습니다. 악기 없이, 터치 없이.

## 사용법

- **왼쪽 원** — 코드 (C / G / Am / F)
- **오른쪽 원** — 멜로디 (C Major Pentatonic)
- **하단 − / + 버튼** — 옥타브 조절
- **주먹** — 소리 끄기

양손을 동시에 사용할 수 있습니다.

## 실행

```bash
npm install
npm run dev
```

## 사용한 오픈소스

| 라이브러리 | 용도 |
|---|---|
| [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) | 카메라에서 손 관절 위치 감지 |
| [Tone.js](https://github.com/Tonejs/Tone.js) | 웹 오디오 합성 (코드, 멜로디 음색) |
| [Vite](https://github.com/vitejs/vite) | 빌드 도구 |
