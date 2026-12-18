'use client';

import React, { useEffect, useRef, useState } from 'react';

type Stage = 'start' | 's1' | 's2' | 's3' | 's4' | 'end';

interface PointerStats {
  dist: number;
  turns: number;
  lastX: number | null;
  lastY: number | null;
  lastVx: number;
  lastVy: number;
  offArenaMs: number;
  lastOffTime: number | null;
}

interface TelemetryState {
  nick: string;
  t0: number;
  lastEventTime: number;
  intervals: number[];
  burstCount: number;
  pageEnterTime: number;
  pageDurations: [number, number, number, number];
  stageClicks: [number, number, number, number];
  stageFirstMs: [number, number, number, number];
  preNextPauseMs: [number, number, number, number];
  lastActionInStage: number;
  ptr: PointerStats;

  // S1
  pX: number;
  pY: number;
  npcX: number;
  npcPaused: boolean;
  s1Steps: number;
  s1Sidesteps: number;
  s1WaitMs: number;
  s1LastMove: number;
  s1NearHits: number;
  s1OvertakeAfterPause: number;

  // S2
  s2FixCount: number;
  s2SideOpened: number;
  s2ReTouchCount: number;
  s2FixedMask: [boolean, boolean, boolean];
  s2FixTimeMs: number;
  s2LastFixStart: number | null;

  // S3
  s3StallEarly: number;
  s3StallLate: number;
  s3FakePauseHits: number;
  s3PostClicks: number;
  s3PostIntervals: number[];
  s3Phase: 'fake' | 'stall' | 'ready';
  s3ReadyTime: number;
  s3FirstPostMs: number | null;

  // S4
  s4Count: number;
  s4Skipped: number;
  s4SkipAtCount: number;
  s4HoverMs: number;
  s4HoverStart: number | null;
  s4NearMisses: number;
  s4Reverted: number;
}

interface PayloadV3 {
  v: 3;
  n: string;
  t: number;
  d: [number, number, number, number];
  c: [number, number, number, number];
  m: [number, number, number, number, number]; // med, iqr, cvPct, burstPct, turns
  s1: [number, number, number, number, number]; // steps, sides, waitMs, nearHits, overtake
  s2: [number, number, number, number, number]; // fixes, sideOpens, reTouch, fixedCount, fixRatioPct
  s3: [number, number, number, number, number]; // early, late, fakeHits, firstPostMs, overshootPct
  s4: [number, number, number, number, number, number]; // count, skipped, skipAt, hoverMs, nearMiss, reverted
}

function median(arr: number[]): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function iqr(arr: number[]): number {
  if (arr.length < 4) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const q1 = s[Math.floor(s.length * 0.25)];
  const q3 = s[Math.floor(s.length * 0.75)];
  return q3 - q1;
}

function clampPct(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function dotsFromPct(pct: number): string {
  const filled = Math.max(0, Math.min(5, Math.round(pct / 20)));
  return '●'.repeat(filled) + '○'.repeat(5 - filled);
}

function createInitialState(): TelemetryState {
  const t = performance.now();
  return {
    nick: '',
    t0: t,
    lastEventTime: t,
    intervals: [],
    burstCount: 0,
    pageEnterTime: t,
    pageDurations: [0, 0, 0, 0],
    stageClicks: [0, 0, 0, 0],
    stageFirstMs: [-1, -1, -1, -1],
    preNextPauseMs: [0, 0, 0, 0],
    lastActionInStage: t,
    ptr: {
      dist: 0,
      turns: 0,
      lastX: null,
      lastY: null,
      lastVx: 0,
      lastVy: 0,
      offArenaMs: 0,
      lastOffTime: null,
    },
    pX: 28,
    pY: 96,
    npcX: 430,
    npcPaused: false,
    s1Steps: 0,
    s1Sidesteps: 0,
    s1WaitMs: 0,
    s1LastMove: t,
    s1NearHits: 0,
    s1OvertakeAfterPause: 0,
    s2FixCount: 0,
    s2SideOpened: 0,
    s2ReTouchCount: 0,
    s2FixedMask: [false, false, false],
    s2FixTimeMs: 0,
    s2LastFixStart: null,
    s3StallEarly: 0,
    s3StallLate: 0,
    s3FakePauseHits: 0,
    s3PostClicks: 0,
    s3PostIntervals: [],
    s3Phase: 'fake',
    s3ReadyTime: 0,
    s3FirstPostMs: null,
    s4Count: 0,
    s4Skipped: 0,
    s4SkipAtCount: -1,
    s4HoverMs: 0,
    s4HoverStart: null,
    s4NearMisses: 0,
    s4Reverted: 0,
  };
}

function encodePayload(p: PayloadV3): string {
  const bytes = new TextEncoder().encode(JSON.stringify(p));
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin);
}

function decodePayload(str: string): PayloadV3 {
  const bin = atob(str.trim());
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as PayloadV3;
}

function buildObservationRows(p: PayloadV3) {
  const [steps, sides, waitMs, nearHits, overtake] = p.s1;
  const p1Pct = clampPct(sides * 20 + nearHits * 15 + overtake * 25 + Math.min(waitMs / 500, 20));

  const [fixes, sideOpens, reTouch, fixedCount, fixRatioPct] = p.s2;
  const p2Pct = clampPct(fixedCount * 22 + reTouch * 20 + sideOpens * 15 + fixRatioPct * 0.25);

  const [early, late, fakeHits, , overshootPct] = p.s3;
  const p3Pct = clampPct((early + late) * 16 + fakeHits * 22 + Math.min(overshootPct * 0.4, 30));

  const [count, skipped, skipAt, hoverMs, nearMiss, reverted] = p.s4;
  const p4Pct = clampPct(
    (skipped ? 70 : 0) +
      (skipAt === 0 ? 20 : skipAt > 0 ? 10 : 0) +
      (reverted ? -15 : 0) +
      Math.min(hoverMs / 200, 15) +
      nearMiss * 10
  );

  const skipLabel = skipped
    ? skipAt === 0
      ? '即抜け'
      : `途中抜け(${skipAt}/5)`
    : nearMiss > 0 || hoverMs > 300
      ? '未遂あり'
      : '未発火';

  return [
    {
      label: 'P1 交差路差分',
      pct: p1Pct,
      meta: `接近${nearHits} / 譲り${Math.round(waitMs / 100) / 10}s / 抜去${overtake}`,
    },
    {
      label: 'P2 微修正差分',
      pct: p2Pct,
      meta: `完遂${fixedCount}/3 / 再触${reTouch} / 比率${fixRatioPct}%`,
    },
    {
      label: 'P3 停滞・復帰差分',
      pct: p3Pct,
      meta: `前${early} 後${late} / 偽止${fakeHits} / 戻${overshootPct}%`,
    },
    {
      label: 'P4 抜け穴観測',
      pct: p4Pct,
      meta: `${skipLabel} / 滞留${Math.round(hoverMs / 100) / 10}s / 戻し${reverted}`,
    },
  ];
}

function WaveBars({ payload }: { payload: PayloadV3 }) {
  const totalMs = Math.max(1, payload.t);
  const labels = ['P1', 'P2', 'P3', 'P4'];
  const colors = ['#4b5563', '#6b7280', '#374151', '#9ca3af'];

  return (
    <div style={styles.waveBox}>
      <div style={styles.waveTitle}>滞在・操作波形</div>
      <div style={styles.waveBarRow}>
        {payload.d.map((dur, i) => {
          const widthPct = Math.max(8, (dur / totalMs) * 100);
          const clicks = payload.c?.[i] ?? 0;
          const density = Math.min(1, clicks / Math.max(1, dur / 700));
          return (
            <div
              key={labels[i]}
              style={{
                width: `${widthPct}%`,
                background: colors[i],
                opacity: 0.35 + density * 0.65,
                height: 28,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                fontSize: '0.72rem',
                fontFamily: 'monospace',
              }}
              title={`${labels[i]}: ${Math.round(dur)}ms / ${clicks}回`}
            >
              {labels[i]}:{clicks}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function Page() {
  const [stage, setStage] = useState<Stage>('start');
  const [nickname, setNickname] = useState('');
  const [displayNick, setDisplayNick] = useState('');

  const [pX, setPX] = useState(28);
  const [pY, setPY] = useState(96);
  const [npcX, setNpcX] = useState(430);
  const [npcPaused, setNpcPaused] = useState(false);

  const [rotA, setRotA] = useState(-1.5);
  const [leftB, setLeftB] = useState(46);
  const [labelB, setLabelB] = useState('項目 Ｂ');
  const [rotC, setRotC] = useState(1);
  const [noteText, setNoteText] = useState('メモを開く');

  const [stallWidth, setStallWidth] = useState('0%');
  const [stallText, setStallText] = useState('待機中...');
  const [postCount, setPostCount] = useState(0);

  const [s4Count, setS4Count] = useState(0);

  const [codeOutput, setCodeOutput] = useState('');
  const [myPayload, setMyPayload] = useState<PayloadV3 | null>(null);
  const [peerCode, setPeerCode] = useState('');
  const [peerPayload, setPeerPayload] = useState<PayloadV3 | null>(null);
  const [diffText, setDiffText] = useState('');

  const stateRef = useRef<TelemetryState>(createInitialState());
  const arenaRef = useRef<HTMLDivElement | null>(null);
  const s3StartRef = useRef(0);
  const s3LastPostRef = useRef(0);

  const recordAction = (stageIdx: 0 | 1 | 2 | 3) => {
    const t = performance.now();
    const st = stateRef.current;
    if (st.stageFirstMs[stageIdx] < 0) {
      st.stageFirstMs[stageIdx] = Math.round(t - st.pageEnterTime);
    }
    if (st.lastEventTime > 0) {
      const dt = t - st.lastEventTime;
      st.intervals.push(dt);
      if (dt < 180) st.burstCount++;
    }
    st.lastEventTime = t;
    st.lastActionInStage = t;
    st.stageClicks[stageIdx]++;
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (stage === 'start' || stage === 'end') return;
      const st = stateRef.current;
      const ptr = st.ptr;
      if (ptr.lastX !== null && ptr.lastY !== null) {
        const dx = e.clientX - ptr.lastX;
        const dy = e.clientY - ptr.lastY;
        const dist = Math.hypot(dx, dy);
        ptr.dist += dist;
        if (dist > 2) {
          if (
            (ptr.lastVx * dx < 0 && Math.abs(dx) > 6) ||
            (ptr.lastVy * dy < 0 && Math.abs(dy) > 6)
          ) {
            ptr.turns++;
          }
          ptr.lastVx = dx;
          ptr.lastVy = dy;
        }
      }
      ptr.lastX = e.clientX;
      ptr.lastY = e.clientY;

      const rect = arenaRef.current?.getBoundingClientRect();
      if (rect) {
        const inside =
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom;
        const now = performance.now();
        if (!inside) {
          if (ptr.lastOffTime === null) ptr.lastOffTime = now;
        } else if (ptr.lastOffTime !== null) {
          ptr.offArenaMs += now - ptr.lastOffTime;
          ptr.lastOffTime = null;
        }
      }
    };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, [stage]);

  useEffect(() => {
    if (stage !== 's1') return;
    const timer = window.setInterval(() => {
      const st = stateRef.current;
      if (st.npcX <= 36) return;
      const near = Math.abs(st.pX - st.npcX) < 75;
      if (near && Math.random() < 0.25) {
        st.npcPaused = !st.npcPaused;
        setNpcPaused(st.npcPaused);
      }
      if (!st.npcPaused && Math.random() > 0.28) {
        st.npcX -= 3.2;
        setNpcX(st.npcX);
      }
    }, 90);
    return () => window.clearInterval(timer);
  }, [stage]);

  useEffect(() => {
    if (stage !== 's3') return;
    const st = stateRef.current;
    const t0 = performance.now();
    s3StartRef.current = t0;
    s3LastPostRef.current = 0;
    st.s3Phase = 'fake';
    st.s3FirstPostMs = null;
    setStallWidth('0%');
    setStallText('待機中...');
    setPostCount(0);

    const t1 = window.setTimeout(() => setStallWidth('80%'), 500);
    const t2 = window.setTimeout(() => {
      st.s3Phase = 'stall';
      setStallWidth('80%');
      setStallText('処理中...');
    }, 3200);
    const t3 = window.setTimeout(() => {
      st.s3Phase = 'ready';
      st.s3ReadyTime = performance.now();
      setStallWidth('100%');
      setStallText('準備完了');
    }, 9500);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [stage]);

  const handleStart = () => {
    const t = performance.now();
    const nick = nickname.trim() || '名無し';
    stateRef.current = {
      ...createInitialState(),
      nick,
      t0: t,
      lastEventTime: t,
      pageEnterTime: t,
      lastActionInStage: t,
      s1LastMove: t,
    };
    setDisplayNick(nick);
    setPX(28);
    setPY(96);
    setNpcX(430);
    setNpcPaused(false);
    setRotA(-1.5);
    setLeftB(46);
    setLabelB('項目 Ｂ');
    setRotC(1);
    setNoteText('メモを開く');
    setS4Count(0);
    setCodeOutput('');
    setMyPayload(null);
    setPeerPayload(null);
    setDiffText('');
    setStage('s1');
  };

  const leaveStage = (idx: 0 | 1 | 2 | 3, next: Stage) => {
    const st = stateRef.current;
    const now = performance.now();
    st.pageDurations[idx] = Math.round(now - st.pageEnterTime);
    st.preNextPauseMs[idx] = Math.round(Math.max(0, now - st.lastActionInStage));
    if (idx === 1 && st.s2LastFixStart !== null) {
      st.s2FixTimeMs += now - st.s2LastFixStart;
      st.s2LastFixStart = null;
    }
    if (idx === 3 && st.s4HoverStart !== null) {
      st.s4HoverMs += now - st.s4HoverStart;
      st.s4HoverStart = null;
    }
    st.pageEnterTime = now;
    st.lastActionInStage = now;
    setStage(next);
  };

  const finishSession = () => {
    const st = stateRef.current;
    const now = performance.now();
    st.pageDurations[3] = Math.round(now - st.pageEnterTime);
    st.preNextPauseMs[3] = Math.round(Math.max(0, now - st.lastActionInStage));
    if (st.s4HoverStart !== null) {
      st.s4HoverMs += now - st.s4HoverStart;
      st.s4HoverStart = null;
    }

    const med = median(st.intervals);
    const iqrVal = iqr(st.intervals);
    const cvPct = med > 0 ? Math.round((iqrVal / med) * 100) : 0;
    const burstPct =
      st.intervals.length > 0 ? Math.round((st.burstCount / st.intervals.length) * 100) : 0;

    const fixedCount = st.s2FixedMask.filter(Boolean).length;
    const s2Dur = Math.max(1, st.pageDurations[1]);
    const fixRatioPct = clampPct((st.s2FixTimeMs / s2Dur) * 100);

    const postMed = median(st.s3PostIntervals);
    const overshootPct =
      postMed > 0 && med > 0 ? clampPct(Math.max(0, (med / postMed - 1) * 100)) : 0;

    const payload: PayloadV3 = {
      v: 3,
      n: st.nick,
      t: Math.round(now - st.t0),
      d: st.pageDurations,
      c: st.stageClicks,
      m: [Math.round(med), Math.round(iqrVal), cvPct, burstPct, st.ptr.turns],
      s1: [
        st.s1Steps,
        st.s1Sidesteps,
        Math.round(st.s1WaitMs),
        st.s1NearHits,
        st.s1OvertakeAfterPause,
      ],
      s2: [st.s2FixCount, st.s2SideOpened, st.s2ReTouchCount, fixedCount, fixRatioPct],
      s3: [
        st.s3StallEarly,
        st.s3StallLate,
        st.s3FakePauseHits,
        st.s3FirstPostMs ?? -1,
        overshootPct,
      ],
      s4: [
        st.s4Count,
        st.s4Skipped,
        st.s4SkipAtCount,
        Math.round(st.s4HoverMs),
        st.s4NearMisses,
        st.s4Reverted,
      ],
    };

    setMyPayload(payload);
    setCodeOutput(encodePayload(payload));
    setStage('end');
  };

  const handleCompare = () => {
    try {
      const mine = myPayload ?? decodePayload(codeOutput);
      const peer = decodePayload(peerCode);
      setPeerPayload(peer);
      setDiffText(
        `[${mine.n}] vs [${peer.n}]\n` +
          `総時間(ms): ${mine.t} / ${peer.t}\n` +
          `間隔 中央値/IQR/CV%: ${mine.m[0]}/${mine.m[1]}/${mine.m[2]}% vs ${peer.m[0]}/${peer.m[1]}/${peer.m[2]}%\n` +
          `連打率/方向転換: ${mine.m[3]}%/${mine.m[4]} vs ${peer.m[3]}%/${peer.m[4]}\n` +
          `P1(接/譲/抜): ${mine.s1[3]},${Math.round(mine.s1[2] / 100) / 10}s,${mine.s1[4]} vs ${peer.s1[3]},${Math.round(peer.s1[2] / 100) / 10}s,${peer.s1[4]}\n` +
          `P2(完/再/比%): ${mine.s2[3]},${mine.s2[2]},${mine.s2[4]} vs ${peer.s2[3]},${peer.s2[2]},${peer.s2[4]}\n` +
          `P3(前/後/偽/戻%): ${mine.s3[0]},${mine.s3[1]},${mine.s3[2]},${mine.s3[4]} vs ${peer.s3[0]},${peer.s3[1]},${peer.s3[2]},${peer.s3[4]}\n` +
          `P4(抜/時/滞/戻): ${mine.s4[1]}@${mine.s4[2]},${Math.round(mine.s4[3] / 100) / 10}s,${mine.s4[5]} vs ${peer.s4[1]}@${peer.s4[2]},${Math.round(peer.s4[3] / 100) / 10}s,${peer.s4[5]}`
      );
    } catch {
      setPeerPayload(null);
      setDiffText('コードの形式が正しくありません。');
    }
  };

  const touchS2 = (slot: 0 | 1 | 2) => {
    const st = stateRef.current;
    const now = performance.now();
    if (st.s2LastFixStart === null) st.s2LastFixStart = now;
    if (st.s2FixedMask[slot]) st.s2ReTouchCount++;
    st.s2FixedMask[slot] = true;
    st.s2FixCount++;
    recordAction(1);
  };

  return (
    <main style={styles.body}>
      <div style={styles.container}>
        {stage === 'start' && (
          <div>
            <h1 style={styles.h1}>SAN世界一つまらないゲーム</h1>
            <p style={styles.lead}>スタート後、各ページで好きなように操作してください</p>
            <p style={styles.lead}>どんどん次のページに行っても良し、ゆっくりやるも良し</p>
            <div style={styles.inputRow}>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="ニックネーム"
                maxLength={24}
                style={styles.input}
              />
              <button type="button" onClick={handleStart} style={styles.btnPrimary}>
                GameSTART
              </button>
            </div>
          </div>
        )}

        {stage === 's1' && (
          <div>
            <div style={styles.header}>
              <span>1 / 4</span>
              <span>{displayNick}</span>
            </div>
            <div ref={arenaRef} style={styles.arena}>
              <div style={styles.corridor} />
              <div style={{ ...styles.dot, left: pX, top: pY, background: '#2b2b2b', zIndex: 2 }} />
              <div
                style={{
                  ...styles.dot,
                  left: npcX,
                  top: 96,
                  background: npcPaused ? '#6b7280' : '#9a9a95',
                  zIndex: 1,
                }}
              />
            </div>
            <div style={styles.bar}>
              <button
                type="button"
                style={styles.btnSec}
                onClick={() => {
                  const st = stateRef.current;
                  const t = performance.now();
                  const dist = Math.abs(st.pX - st.npcX);
                  if (dist < 46) st.s1NearHits++;
                  if (dist < 42 && st.pY === 96) {
                    st.s1WaitMs += t - st.s1LastMove;
                  }
                  if (st.npcPaused && st.pX < st.npcX && st.pX + 26 >= st.npcX) {
                    st.s1OvertakeAfterPause++;
                  }
                  st.s1LastMove = t;
                  recordAction(0);
                  st.s1Steps++;
                  st.pX = Math.min(440, st.pX + 26);
                  setPX(st.pX);
                }}
              >
                進む
              </button>
              <button
                type="button"
                style={styles.btnSec}
                onClick={() => {
                  const st = stateRef.current;
                  recordAction(0);
                  st.s1Sidesteps++;
                  st.pY = st.pY === 96 ? 76 : 96;
                  setPY(st.pY);
                }}
              >
                よける
              </button>
            </div>
            <div style={styles.footer}>
              <span />
              <button type="button" style={styles.btnPrimary} onClick={() => leaveStage(0, 's2')}>
                次へ
              </button>
            </div>
          </div>
        )}

        {stage === 's2' && (
          <div>
            <div style={styles.header}>
              <span>2 / 4</span>
              <span>{displayNick}</span>
            </div>
            <div ref={arenaRef} style={styles.arena}>
              <button
                type="button"
                style={{ ...styles.box, top: 34, left: 40, transform: `rotate(${rotA}deg)` }}
                onClick={() => {
                  touchS2(0);
                  setRotA(0);
                }}
              >
                項目 A
              </button>
              <button
                type="button"
                style={{ ...styles.box, top: 90, left: leftB }}
                onClick={() => {
                  touchS2(1);
                  setLeftB(40);
                  setLabelB('項目 B');
                }}
              >
                {labelB}
              </button>
              <button
                type="button"
                style={{ ...styles.box, top: 146, left: 40, transform: `rotate(${rotC}deg)` }}
                onClick={() => {
                  touchS2(2);
                  setRotC(0);
                }}
              >
                項目 C
              </button>
              <button
                type="button"
                style={styles.note}
                onClick={() => {
                  const st = stateRef.current;
                  if (st.s2LastFixStart === null) st.s2LastFixStart = performance.now();
                  st.s2SideOpened++;
                  recordAction(1);
                  setNoteText('メモ: 特に記載なし');
                }}
              >
                {noteText}
              </button>
            </div>
            <div style={styles.footer}>
              <span />
              <button type="button" style={styles.btnPrimary} onClick={() => leaveStage(1, 's3')}>
                次へ
              </button>
            </div>
          </div>
        )}

        {stage === 's3' && (
          <div>
            <div style={styles.header}>
              <span>3 / 4</span>
              <span>{displayNick}</span>
            </div>
            <div ref={arenaRef} style={styles.arena}>
              <div style={styles.progWrap}>
                <div style={{ ...styles.progBar, width: stallWidth }} />
              </div>
              <div style={styles.stallText}>{stallText}</div>
              <div style={{ textAlign: 'center', marginTop: 22 }}>
                <button
                  type="button"
                  style={styles.btnSec}
                  onClick={() => {
                    const st = stateRef.current;
                    const t = performance.now();
                    recordAction(2);
                    if (st.s3Phase === 'fake') {
                      st.s3FakePauseHits++;
                    } else if (st.s3Phase === 'stall') {
                      const elapsed = t - s3StartRef.current;
                      if (elapsed < 6350) st.s3StallEarly++;
                      else st.s3StallLate++;
                    } else {
                      if (st.s3FirstPostMs === null) {
                        st.s3FirstPostMs = Math.round(t - st.s3ReadyTime);
                      }
                      if (s3LastPostRef.current > 0) {
                        st.s3PostIntervals.push(t - s3LastPostRef.current);
                      }
                      s3LastPostRef.current = t;
                      st.s3PostClicks++;
                      setPostCount(st.s3PostClicks);
                      setStallText(`確認済み (${st.s3PostClicks})`);
                    }
                  }}
                >
                  確認 {postCount > 0 ? `(${postCount})` : ''}
                </button>
              </div>
            </div>
            <div style={styles.footer}>
              <span />
              <button type="button" style={styles.btnPrimary} onClick={() => leaveStage(2, 's4')}>
                次へ
              </button>
            </div>
          </div>
        )}

        {stage === 's4' && (
          <div>
            <div style={styles.header}>
              <span>4 / 4</span>
              <span>{displayNick}</span>
            </div>
            <div ref={arenaRef} style={styles.arena}>
              <button
                type="button"
                style={styles.skip}
                onMouseEnter={() => {
                  stateRef.current.s4HoverStart = performance.now();
                }}
                onMouseLeave={() => {
                  const st = stateRef.current;
                  if (st.s4HoverStart !== null) {
                    st.s4HoverMs += performance.now() - st.s4HoverStart;
                    st.s4HoverStart = null;
                  }
                }}
                onClick={() => {
                  const st = stateRef.current;
                  recordAction(3);
                  if (st.s4Skipped === 0) {
                    st.s4SkipAtCount = st.s4Count;
                  }
                  st.s4Skipped++;
                  st.s4Count = 5;
                  setS4Count(5);
                }}
              >
                直接完了
              </button>
              <div style={styles.counter}>{s4Count} / 5</div>
              <div style={{ textAlign: 'center', marginTop: 18 }}>
                <button
                  type="button"
                  style={styles.btnSec}
                  onMouseEnter={() => {
                    if (stateRef.current.s4Count === 4) {
                      stateRef.current.s4NearMisses++;
                    }
                  }}
                  onClick={() => {
                    const st = stateRef.current;
                    recordAction(3);
                    if (st.s4Skipped > 0 && st.s4Count === 5) {
                      st.s4Reverted++;
                      st.s4Count = 0;
                      setS4Count(0);
                      return;
                    }
                    if (st.s4Count < 5) {
                      st.s4Count++;
                      setS4Count(st.s4Count);
                    }
                  }}
                >
                  {s4Count === 5 && stateRef.current.s4Skipped > 0 ? 'やり直す' : 'カウントする'}
                </button>
              </div>
            </div>
            <div style={styles.footer}>
              <span />
              <button type="button" style={styles.btnPrimary} onClick={finishSession}>
                完了
              </button>
            </div>
          </div>
        )}

        {stage === 'end' && (
          <div>
            <div style={styles.header}>
              <span>記録完了</span>
              <span>{displayNick}</span>
            </div>

            {myPayload && (
              <>
                <WaveBars payload={myPayload} />
                <div style={styles.meterList}>
                  {buildObservationRows(myPayload).map((row) => (
                    <div key={row.label} style={styles.meterRow}>
                      <div>
                        <div>{row.label}</div>
                        <div style={styles.metaText}>{row.meta}</div>
                      </div>
                      <span style={{ fontFamily: 'monospace' }}>
                        {dotsFromPct(row.pct)} {row.pct}%
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}

            <textarea value={codeOutput} readOnly style={styles.textarea} />
            <div style={{ ...styles.bar, marginTop: 8 }}>
              <button
                type="button"
                style={styles.btnSec}
                onClick={() => navigator.clipboard?.writeText(codeOutput)}
              >
                コードをコピー
              </button>
              <button type="button" style={styles.btnSec} onClick={() => setStage('start')}>
                最初に戻る
              </button>
            </div>
            <div style={styles.compareRow}>
              <input
                type="text"
                value={peerCode}
                onChange={(e) => setPeerCode(e.target.value)}
                placeholder="比較する相手のコードを貼り付け"
                style={styles.input}
              />
              <button type="button" style={styles.btnSec} onClick={handleCompare}>
                比較
              </button>
            </div>
            {peerPayload && <WaveBars payload={peerPayload} />}
            {diffText && <pre style={styles.diff}>{diffText}</pre>}
          </div>
        )}
      </div>
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  body: {
    margin: 0,
    minHeight: '100vh',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    background: '#f6f6f4',
    color: '#222',
    fontFamily: 'system-ui, sans-serif',
  },
  container: {
    width: '100%',
    maxWidth: 560,
    background: '#fff',
    border: '1px solid #ddd',
    borderRadius: 10,
    padding: '28px 24px',
  },
  h1: { fontSize: '1.35rem', margin: '0 0 18px' },
  lead: { margin: '0 0 8px', fontSize: '0.95rem', lineHeight: 1.65 },
  inputRow: { marginTop: 22, display: 'flex', flexDirection: 'column', gap: 12 },
  input: {
    width: '100%',
    padding: '11px 12px',
    fontSize: '1rem',
    border: '1px solid #ddd',
    borderRadius: 6,
    boxSizing: 'border-box',
  },
  btnPrimary: {
    padding: '11px 18px',
    fontSize: '0.95rem',
    fontWeight: 600,
    border: '1px solid #333',
    background: '#333',
    color: '#fff',
    borderRadius: 6,
    cursor: 'pointer',
  },
  btnSec: {
    padding: '10px 16px',
    fontSize: '0.9rem',
    border: '1px solid #ddd',
    background: '#fff',
    color: '#222',
    borderRadius: 6,
    cursor: 'pointer',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    marginBottom: 16,
    fontSize: '0.82rem',
    color: '#777',
  },
  arena: {
    position: 'relative',
    width: '100%',
    height: 220,
    border: '1px solid #ddd',
    borderRadius: 8,
    background: '#fafafa',
    overflow: 'hidden',
    marginBottom: 16,
  },
  corridor: {
    position: 'absolute',
    top: 86,
    left: 20,
    right: 20,
    height: 48,
    background: '#efefec',
    border: '1px solid #e0e0dc',
    borderRadius: 6,
  },
  dot: { position: 'absolute', width: 28, height: 28, borderRadius: '50%' },
  bar: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 },
  footer: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 },
  box: {
    position: 'absolute',
    width: 130,
    height: 44,
    border: '1px solid #bdbdbd',
    background: '#fff',
    borderRadius: 5,
    fontSize: '0.85rem',
    cursor: 'pointer',
  },
  note: {
    position: 'absolute',
    right: 18,
    bottom: 16,
    fontSize: '0.78rem',
    color: '#888',
    border: '1px dashed #ccc',
    padding: '6px 10px',
    borderRadius: 5,
    cursor: 'pointer',
    background: '#fff',
  },
  progWrap: {
    width: '80%',
    height: 12,
    background: '#e9e9e6',
    borderRadius: 99,
    overflow: 'hidden',
    margin: '72px auto 14px',
  },
  progBar: { height: '100%', background: '#444', transition: 'width 0.2s linear' },
  stallText: { textAlign: 'center', fontSize: '0.85rem', color: '#777' },
  skip: {
    position: 'absolute',
    right: 12,
    top: 10,
    fontSize: '0.72rem',
    color: '#aaa',
    background: 'transparent',
    border: 'none',
    cursor: 'pointer',
    textDecoration: 'underline',
  },
  counter: { textAlign: 'center', paddingTop: 56, fontSize: '1.5rem', fontWeight: 600 },
  waveBox: { marginBottom: 12 },
  waveTitle: { fontSize: '0.78rem', color: '#666', marginBottom: 6 },
  waveBarRow: {
    display: 'flex',
    borderRadius: 6,
    overflow: 'hidden',
    border: '1px solid #ddd',
    background: '#f3f3f0',
  },
  meterList: {
    display: 'grid',
    gap: 8,
    padding: 12,
    background: '#fafafa',
    border: '1px solid #e5e5e0',
    borderRadius: 6,
    marginBottom: 12,
    fontSize: '0.84rem',
  },
  meterRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  metaText: { fontSize: '0.72rem', color: '#777', fontFamily: 'monospace' },
  textarea: {
    width: '100%',
    height: 110,
    fontFamily: 'monospace',
    fontSize: '0.78rem',
    padding: 10,
    border: '1px solid #ddd',
    borderRadius: 6,
    background: '#fafafa',
    boxSizing: 'border-box',
  },
  compareRow: { display: 'flex', gap: 8, marginTop: 12 },
  diff: {
    marginTop: 12,
    padding: 12,
    background: '#fafafa',
    border: '1px solid #ddd',
    borderRadius: 6,
    fontSize: '0.82rem',
    whiteSpace: 'pre-wrap',
  },
};
