'use client';

import React, { useEffect, useRef, useState } from 'react';

type Phase = 'start' | 's1' | 's2' | 'colors' | 'quiz' | 'memory' | 'slow_load' | 'split' | 'end';
type ColorKey = 'red' | 'blue' | 'yellow';
type SplitMode = 'split' | 'no_split';

const CORNERS = ['🍙', '🚗', '☂️', '🔑'] as const;
const AXES = ['協調/圧', '秩序執着', '耐性', '平等/誠実', '開放性'] as const;
const MEMORY_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
const TIMER_SEC: Record<Exclude<Phase, 'start' | 'end'>, number> = {
  s1: 15,
  s2: 15,
  colors: 15,
  quiz: 15,
  memory: 15,
  slow_load: 15,
  split: 15,
};

const QUIZ = [
  { q: '1問目：カンボジアの首都は？', choices: ['プノンペン', 'バンコク'], ans: 'プノンペン' },
  { q: '2問目：7×4＋3は？', choices: ['31', '32'], ans: '31' },
  { q: '3問目：クジラは魚か？哺乳類か？', choices: ['魚', '哺乳類'], ans: '哺乳類' },
  { q: '4問目：200mlは何デシリットル？', choices: ['2', '0.2'], ans: '2' },
] as const;

const COLOR_STYLE: Record<ColorKey, { bg: string; label: string }> = {
  red: { bg: '#d64545', label: '赤' },
  blue: { bg: '#3b73c4', label: '青' },
  yellow: { bg: '#dfb428', label: '黄' },
};

interface MemoryCard {
  id: number;
  label: string;
  flipped: boolean;
  matched: boolean;
}

type Vec5 = [number, number, number, number, number];

interface Log {
  v: 5;
  n: string;
  t: number;
  coins: number;
  timeouts: number;
  s1: [number, number, number, number]; // horns, firstHorn, steps, hornsAfterShelter
  s2: [number, number, number, number]; // swaps, realign, corners, skipped
  s3: [number, number, number]; // retries, stayMs, minRetryGapMs
  s4: {
    mode: SplitMode;
    pool: number;
    self: number;
    pochi: number;
    tama: number;
    bias: number;
    moves: number;
    resets: number;
    decisionMs: number;
    firstAllocMs: number;
    seq: string;
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function toVec(log: Log): Vec5 {
  // 1. 協調/圧（高いほどせっかち・クラクション圧が強い）
  const [horns, firstHorn, steps, hornsAfterShelter] = log.s1;
  const hornsBefore = Math.max(0, horns - hornsAfterShelter);
  const rushScore =
    clamp01(hornsBefore / 4) * 0.35 +
    clamp01(hornsAfterShelter / 2) * 0.25 +
    clamp01(steps / 10) * 0.2 +
    (firstHorn >= 0 && firstHorn < 2500 ? 0.2 : 0.05);

  // 2. 秩序執着（入替・整列・未スキップ）
  const [swaps, realign, corners, skipped] = log.s2;
  const orderScore =
    clamp01((swaps * 1.2 + realign * 1.5) / 10) * 0.65 +
    (skipped === 0 ? 0.35 : 0);

  // 3. 耐性（再試行の粘り・連打間隔の詰まり・タイムアウト耐性）
  const [retries, , minRetryGapMs] = log.s3;
  const gapFactor =
    minRetryGapMs < 0 ? 0.3 : minRetryGapMs < 350 ? 0.9 : minRetryGapMs < 1000 ? 0.65 : 0.4;
  const toleranceScore =
    clamp01(retries / 6) * 0.45 +
    gapFactor * 0.3 +
    (log.timeouts <= 1 ? 0.25 : 0.1);

  // 4. 平等/誠実（分配モード・渡した割合・ポチ/タマの均等度・戻し減衰）
  const { mode, pool, pochi, tama, bias, resets } = log.s4;
  let fairnessScore = 0;
  if (mode === 'split' && pool > 0) {
    const givenRatio = clamp01((pochi + tama) / pool);
    const equality = 1 - clamp01(Math.abs(bias) / pool);
    const resetPenalty = 1 - clamp01(resets / 6) * 0.35;
    fairnessScore = (givenRatio * 0.55 + equality * 0.45) * resetPenalty;
  }

  // 5. 開放性（四隅の絵柄カードめくり枚数＋探索の広がり）
  const explorationBonus = clamp01((swaps + realign) / 12) * 0.2;
  const opennessScore = clamp01(corners / 4) * 0.8 + explorationBonus;

  return [
    Number(clamp01(rushScore).toFixed(2)),
    Number(clamp01(orderScore).toFixed(2)),
    Number(clamp01(toleranceScore).toFixed(2)),
    Number(clamp01(fairnessScore).toFixed(2)),
    Number(clamp01(opennessScore).toFixed(2)),
  ];
}

function Waveform({ a, b }: { a: Vec5; b?: Vec5 }) {
  const xAt = (i: number) => 35 + i * 88;
  const pts = (v: Vec5) => v.map((val, i) => `${xAt(i)},${110 - val * 85}`).join(' ');
  return (
    <div style={st.vizBox}>
      <div style={st.vizTitle}>摩擦波形（5軸）</div>
      <svg viewBox="0 0 435 130" style={{ width: '100%', height: 124 }}>
        {[0, 0.5, 1].map((g) => (
          <line
            key={g}
            x1={20}
            x2={415}
            y1={110 - g * 85}
            y2={110 - g * 85}
            stroke="#e5e5e5"
            strokeDasharray="3 3"
          />
        ))}
        {b && <polyline fill="none" stroke="#999" strokeWidth="2" strokeDasharray="4 3" points={pts(b)} />}
        <polyline fill="none" stroke="#111" strokeWidth="2.5" points={pts(a)} />
        {AXES.map((label, i) => (
          <text key={label} x={xAt(i)} y={126} fontSize="10.5" textAnchor="middle" fill="#555">
            {label}
          </text>
        ))}
      </svg>
    </div>
  );
}

function FrictionMatrix({ a, b }: { a: Vec5; b: Vec5 }) {
  return (
    <div style={st.vizBox}>
      <div style={st.vizTitle}>摩擦マトリクス（|A - B| 推定・5軸）</div>
      <div style={st.matrixGrid}>
        <div style={st.mHead} />
        {AXES.map((ax) => (
          <div key={ax} style={st.mHead}>
            {ax}
          </div>
        ))}
        {AXES.map((rowLabel, r) => (
          <React.Fragment key={rowLabel}>
            <div style={st.mHead}>{rowLabel}</div>
            {AXES.map((colLabel, c) => {
              const diff =
                r === c
                  ? Math.abs(a[r] - b[c])
                  : (Math.abs(a[r] - b[c]) + Math.abs(a[c] - b[r])) / 2;
              const level = Math.min(1, diff);
              const bg = `rgba(180, 35, 24, ${0.08 + level * 0.62})`;
              return (
                <div
                  key={`${rowLabel}-${colLabel}`}
                  style={{ ...st.mCell, background: bg, color: level > 0.55 ? '#fff' : '#222' }}
                  title={`${rowLabel} vs ${colLabel}: ${diff.toFixed(2)}`}
                >
                  {diff.toFixed(1)}
                </div>
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

function makeShuffledColors(): ColorKey[] {
  const base: ColorKey[] = [
    'red', 'red', 'red',
    'blue', 'blue', 'blue',
    'yellow', 'yellow', 'yellow',
  ];
  for (let i = base.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [base[i], base[j]] = [base[j], base[i]];
  }
  return base;
}

function makeMemoryDeck(): MemoryCard[] {
  const labels = [...MEMORY_LABELS, ...MEMORY_LABELS];
  for (let i = labels.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [labels[i], labels[j]] = [labels[j], labels[i]];
  }
  return labels.map((label, id) => ({ id, label, flipped: false, matched: false }));
}

export default function Page() {
  const [phase, setPhase] = useState<Phase>('start');
  const [nick, setNick] = useState('');
  const [leftSec, setLeftSec] = useState(0);

  // 獲得コイン内訳（ダミー演出）
  const [s1Coin, setS1Coin] = useState(0);
  const [s2Coin, setS2Coin] = useState(0);
  const [colorCoins, setColorCoins] = useState(0);
  const [quizCoins, setQuizCoins] = useState(0);
  const [memoryCoins, setMemoryCoins] = useState(0);

  // S1
  const [px, setPx] = useState(12);
  const [npcX, setNpcX] = useState(88);
  const [npcSheltered, setNpcSheltered] = useState(false);
  const [gotCoin, setGotCoin] = useState(false);
  const [hornFlash, setHornFlash] = useState(false);

  // S2
  const [cards, setCards] = useState<number[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [aligned, setAligned] = useState<boolean[]>([]);
  const [opened, setOpened] = useState<boolean[]>([false, false, false, false]);

  // ダミー色並べ・クイズ・神経衰弱
  const [dots, setDots] = useState<ColorKey[]>([]);
  const [selDot, setSelDot] = useState<number | null>(null);
  const [awardedColors, setAwardedColors] = useState<Record<ColorKey, boolean>>({
    red: false,
    blue: false,
    yellow: false,
  });
  const [qIdx, setQIdx] = useState(0);
  const [answered, setAnswered] = useState<(boolean | null)[]>([null, null, null, null]);
  const [deck, setDeck] = useState<MemoryCard[]>([]);
  const [flippedIds, setFlippedIds] = useState<number[]>([]);
  const [lockMemory, setLockMemory] = useState(false);

  // 読込（15秒）
  const [slowPct, setSlowPct] = useState(3);
  const [retries, setRetries] = useState(0);
  const [errPulse, setErrPulse] = useState(false);

  // 分配（ポチ・タマ）
  const [selfCoins, setSelfCoins] = useState(0);
  const [pochiCoins, setPochiCoins] = useState(0);
  const [tamaCoins, setTamaCoins] = useState(0);
  const [endNote, setEndNote] = useState('');

  // End
  const [selfLog, setSelfLog] = useState<Log | null>(null);
  const [peerLog, setPeerLog] = useState<Log | null>(null);
  const [code, setCode] = useState('');
  const [peerCode, setPeerCode] = useState('');
  const [compareOut, setCompareOut] = useState('');

  const t0Ref = useRef(0);
  const phaseStartRef = useRef(0);
  const errStartRef = useRef(0);
  const splitStartRef = useRef(0);
  const phaseRef = useRef<Phase>('start');
  const npcShelteredRef = useRef(false);
  const timeoutsRef = useRef(0);
  const memoryTimerRef = useRef<number | null>(null);

  const s1Ref = useRef({ horns: 0, firstHorn: -1, steps: 0, hornsAfterShelter: 0, awarded: false });
  const s2Ref = useRef({ swaps: 0, realign: 0, corners: 0, skipped: 0, awarded: false });
  const s3Ref = useRef<{ retries: number; retryTimes: number[] }>({
    retries: 0,
    retryTimes: [],
  });
  const splitRef = useRef({
    pool: 0,
    self: 0,
    pochi: 0,
    tama: 0,
    moves: 0,
    resets: 0,
    firstAllocMs: -1,
    seq: [] as string[],
  });

  phaseRef.current = phase;
  const totalEarned = s1Coin + s2Coin + colorCoins + quizCoins + memoryCoins;

  const clearMemoryTimer = () => {
    if (memoryTimerRef.current !== null) {
      window.clearTimeout(memoryTimerRef.current);
      memoryTimerRef.current = null;
    }
  };

  const finalizeSession = (
    mode: SplitMode,
    note: string,
    forcedFinal?: { self: number; pochi: number; tama: number }
  ) => {
    clearMemoryTimer();
    const now = performance.now();
    const sp = splitRef.current;
    const finalSelf = forcedFinal ? forcedFinal.self : sp.self;
    const finalPochi = forcedFinal ? forcedFinal.pochi : sp.pochi;
    const finalTama = forcedFinal ? forcedFinal.tama : sp.tama;
    const decisionMs = splitStartRef.current > 0 ? Math.round(now - splitStartRef.current) : 0;
    const stayErr = errStartRef.current > 0 ? Math.round(now - errStartRef.current) : 0;

    const rawTimes = s3Ref.current?.retryTimes;
    const times = Array.isArray(rawTimes) ? rawTimes : [];
    const retryGaps: number[] = [];
    for (let i = 1; i < times.length; i++) retryGaps.push(times[i] - times[i - 1]);
    const minRetryGapMs = retryGaps.length ? Math.round(Math.min(...retryGaps)) : -1;

    const log: Log = {
      v: 5,
      n: (nick.trim() || '名無し').slice(0, 16),
      t: Math.round(now - t0Ref.current),
      coins: finalSelf + finalPochi + finalTama,
      timeouts: timeoutsRef.current,
      s1: [
        s1Ref.current.horns,
        s1Ref.current.firstHorn,
        s1Ref.current.steps,
        s1Ref.current.hornsAfterShelter,
      ],
      s2: [s2Ref.current.swaps, s2Ref.current.realign, s2Ref.current.corners, s2Ref.current.skipped],
      s3: [s3Ref.current.retries, stayErr, minRetryGapMs],
      s4: {
        mode,
        pool: sp.pool,
        self: finalSelf,
        pochi: finalPochi,
        tama: finalTama,
        bias: finalPochi - finalTama,
        moves: sp.moves,
        resets: sp.resets,
        decisionMs,
        firstAllocMs: sp.firstAllocMs,
        seq: sp.seq.slice(-24).join(','),
      },
    };

    const bytes = new TextEncoder().encode(JSON.stringify(log));
    let bin = '';
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    setEndNote(note);
    setSelfLog(log);
    setCode(btoa(bin));
    setPhase('end');
  };

  const enterPhase = (next: Phase, fromTimeout = false) => {
    clearMemoryTimer();
    if (fromTimeout) timeoutsRef.current += 1;
    phaseStartRef.current = performance.now();

    if (next === 'memory') {
      setDeck(makeMemoryDeck());
      setFlippedIds([]);
      setLockMemory(false);
    }
    if (next === 'slow_load') {
      errStartRef.current = performance.now();
      setSlowPct(3);
      setErrPulse(false);
    }
    if (next === 'split') {
      const c1 = s1Ref.current.awarded ? 1 : 0;
      const c2 = s2Ref.current.awarded ? 1 : 0;
      const pool = c1 + c2 + colorCoins + quizCoins + memoryCoins;
      splitStartRef.current = performance.now();
      splitRef.current = {
        pool,
        self: pool,
        pochi: 0,
        tama: 0,
        moves: 0,
        resets: 0,
        firstAllocMs: -1,
        seq: [],
      };
      setSelfCoins(pool);
      setPochiCoins(0);
      setTamaCoins(0);
    }
    if (next === 'start' || next === 'end') {
      setLeftSec(0);
      setPhase(next);
      return;
    }
    setLeftSec(TIMER_SEC[next]);
    setPhase(next);
  };

  const handleStart = () => {
    clearMemoryTimer();
    t0Ref.current = performance.now();
    timeoutsRef.current = 0;
    npcShelteredRef.current = false;
    s1Ref.current = { horns: 0, firstHorn: -1, steps: 0, hornsAfterShelter: 0, awarded: false };
    s2Ref.current = { swaps: 0, realign: 0, corners: 0, skipped: 0, awarded: false };
    s3Ref.current = { retries: 0, retryTimes: [] };
    setS1Coin(0);
    setS2Coin(0);
    setColorCoins(0);
    setQuizCoins(0);
    setMemoryCoins(0);
    setPx(12);
    setNpcX(88);
    setNpcSheltered(false);
    setGotCoin(false);
    setCards(Array.from({ length: 12 }, (_, i) => i + 1).sort(() => Math.random() - 0.5));
    setSelectedIdx(null);
    setAligned(Array(12).fill(false));
    setOpened([false, false, false, false]);
    setDots(makeShuffledColors());
    setSelDot(null);
    setAwardedColors({ red: false, blue: false, yellow: false });
    setQIdx(0);
    setAnswered([null, null, null, null]);
    setDeck(makeMemoryDeck());
    setFlippedIds([]);
    setLockMemory(false);
    setRetries(0);
    setCode('');
    setEndNote('');
    setSelfLog(null);
    setPeerLog(null);
    setCompareOut('');
    enterPhase('s1');
  };

  useEffect(() => {
    if (phase === 'start' || phase === 'end') return;
    const id = window.setInterval(() => {
      setLeftSec((prev) => {
        if (prev <= 1) {
          const cur = phaseRef.current;
          if (cur === 's1') enterPhase('s2', true);
          else if (cur === 's2') enterPhase('colors', true);
          else if (cur === 'colors') enterPhase('quiz', true);
          else if (cur === 'quiz') enterPhase('memory', true);
          else if (cur === 'memory') enterPhase('slow_load', true);
          else if (cur === 'slow_load') enterPhase('split', true);
          else if (cur === 'split') {
            const sp = splitRef.current;
            const splitDone = sp.pochi > 0 || sp.tama > 0;
            finalizeSession(splitDone ? 'split' : 'no_split', '時間切れで終了');
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'slow_load') return;
    const id = window.setInterval(() => {
      setSlowPct((p) => {
        if (p >= 94) return 94;
        const delta = Math.random() < 0.25 ? -2 : Math.random() < 0.65 ? 2 : 5;
        return Math.max(3, Math.min(94, p + delta));
      });
    }, 900);
    return () => window.clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (phase !== 's1') return;
    const delayMs = 3000 + Math.floor(Math.random() * 3500);
    const moveId = window.setInterval(() => {
      if (npcShelteredRef.current) return;
      setNpcX((x) => (x > 56 ? x - 3 : x));
    }, 180);
    const shelterTimer = window.setTimeout(() => {
      npcShelteredRef.current = true;
      setNpcSheltered(true);
    }, delayMs);
    return () => {
      window.clearInterval(moveId);
      window.clearTimeout(shelterTimer);
    };
  }, [phase]);

  const toggleCorner = (idx: number) => {
    if (!opened[idx]) {
      s2Ref.current.corners++;
      setOpened((o) => o.map((v, i) => (i === idx ? true : v)));
    }
  };

  const handleCardClick = (idx: number) => {
    if (selectedIdx === null) {
      setSelectedIdx(idx);
      return;
    }
    if (selectedIdx === idx) {
      s2Ref.current.realign++;
      if (!s2Ref.current.awarded) {
        s2Ref.current.awarded = true;
        setS2Coin(1);
      }
      setAligned((a) => a.map((v, i) => (i === idx ? !v : v)));
      setSelectedIdx(null);
      return;
    }
    s2Ref.current.swaps++;
    if (!s2Ref.current.awarded) {
      s2Ref.current.awarded = true;
      setS2Coin(1);
    }
    setCards((prev) => {
      const next = [...prev];
      const tmp = next[selectedIdx];
      next[selectedIdx] = next[idx];
      next[idx] = tmp;
      return next;
    });
    setAligned((prev) => {
      const next = [...prev];
      next[selectedIdx] = false;
      next[idx] = false;
      return next;
    });
    setSelectedIdx(null);
  };

  const handleDotClick = (idx: number) => {
    if (selDot === null) {
      setSelDot(idx);
      return;
    }
    if (selDot === idx) {
      setSelDot(null);
      return;
    }
    const next = [...dots];
    [next[selDot], next[idx]] = [next[idx], next[selDot]];
    setDots(next);
    setSelDot(null);

    const rows: ColorKey[][] = [next.slice(0, 3), next.slice(3, 6), next.slice(6, 9)];
    const matchedColors = new Set<ColorKey>();
    for (const r of rows) {
      if (r[0] === r[1] && r[1] === r[2]) matchedColors.add(r[0]);
    }
    if (matchedColors.size > 0) {
      setAwardedColors((prev) => {
        const updated = { ...prev };
        let added = 0;
        matchedColors.forEach((k) => {
          if (!updated[k]) {
            updated[k] = true;
            added++;
          }
        });
        if (added > 0) setColorCoins((c) => c + added);
        return updated;
      });
    }
  };

  const handleAnswer = (choice: string) => {
    if (answered[qIdx] !== null) return;
    const ok = choice === QUIZ[qIdx].ans;
    setAnswered((prev) => prev.map((v, i) => (i === qIdx ? ok : v)));
    if (ok) setQuizCoins((c) => c + 1);
  };

  const handleMemoryFlip = (cardId: number) => {
    if (lockMemory) return;
    const target = deck.find((c) => c.id === cardId);
    if (!target || target.flipped || target.matched) return;

    const nextDeck = deck.map((c) => (c.id === cardId ? { ...c, flipped: true } : c));
    const nextFlipped = [...flippedIds, cardId];
    setDeck(nextDeck);
    setFlippedIds(nextFlipped);

    if (nextFlipped.length === 2) {
      const [firstId, secondId] = nextFlipped;
      const first = nextDeck.find((c) => c.id === firstId);
      const second = nextDeck.find((c) => c.id === secondId);
      if (first && second && first.label === second.label) {
        setDeck(
          nextDeck.map((c) =>
            c.id === firstId || c.id === secondId ? { ...c, matched: true } : c
          )
        );
        setMemoryCoins((m) => m + 1);
        setFlippedIds([]);
      } else {
        setLockMemory(true);
        memoryTimerRef.current = window.setTimeout(() => {
          setDeck((prev) =>
            prev.map((c) =>
              c.id === firstId || c.id === secondId ? { ...c, flipped: false } : c
            )
          );
          setFlippedIds([]);
          setLockMemory(false);
          memoryTimerRef.current = null;
        }, 450);
      }
    }
  };

  const alloc = (target: 'pochi' | 'tama') => {
    const sp = splitRef.current;
    if (sp.self <= 0) return;
    if (sp.firstAllocMs < 0 && splitStartRef.current > 0) {
      sp.firstAllocMs = Math.round(performance.now() - splitStartRef.current);
    }
    sp.self -= 1;
    sp.moves += 1;
    if (target === 'pochi') {
      sp.pochi += 1;
      sp.seq.push('P');
    } else {
      sp.tama += 1;
      sp.seq.push('T');
    }
    setSelfCoins(sp.self);
    setPochiCoins(sp.pochi);
    setTamaCoins(sp.tama);
  };

  const resetSplit = () => {
    const sp = splitRef.current;
    sp.resets += 1;
    sp.seq.push('R');
    sp.self = sp.pool;
    sp.pochi = 0;
    sp.tama = 0;
    setSelfCoins(sp.pool);
    setPochiCoins(0);
    setTamaCoins(0);
  };

  const handleCompare = () => {
    try {
      const dec = (s: string): Log => {
        const bin = atob(s.trim());
        const u8 = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(u8));
      };
      const a = selfLog ?? dec(code);
      const b = dec(peerCode);
      setPeerLog(b);
      const va = toVec(a);
      const vb = toVec(b);
      const maxGap = Math.max(...va.map((v, i) => Math.abs(v - vb[i])));
      const risk = maxGap >= 0.55 ? '高' : maxGap >= 0.3 ? '中' : '低';
      setCompareOut(
        `${a.n} vs ${b.n} | 差分最大:${risk}\n` +
          `開放性(めくり): ${a.s2[2]}/4 vs ${b.s2[2]}/4\n` +
          `分配: ${a.s4.mode}(P:${a.s4.pochi}/T:${a.s4.tama}/戻:${a.s4.resets}/${a.s4.decisionMs}ms)` +
          ` vs ${b.s4.mode}(P:${b.s4.pochi}/T:${b.s4.tama}/戻:${b.s4.resets}/${b.s4.decisionMs}ms)\n` +
          `順列: [${a.s4.seq || '-'}] vs [${b.s4.seq || '-'}]`
      );
    } catch {
      setCompareOut('コードが不正です');
    }
  };

  const hudCoins = phase === 'split' ? selfCoins : totalEarned;
  const openedCount = opened.filter(Boolean).length;

  const renderHud = (label: string) => (
    <div style={st.top}>
      <span>{label}</span>
      <div style={st.hudRight}>
        <span>{leftSec}s</span>
        <span style={st.coinBadge}>🪙 {hudCoins}</span>
      </div>
    </div>
  );

  return (
    <main style={st.wrap}>
      <div style={phase === 'slow_load' ? { ...st.card, ...st.errCard } : st.card}>
        {phase === 'start' && (
          <>
            <h1 style={st.h1}>SAN世界一つまらないゲーム</h1>
            <p style={st.p}>スタート後、各ページで好きなように操作してください。</p>
            <p style={st.p}>制限時間は各15秒です。</p>
            <div style={st.col}>
              <input
                value={nick}
                onChange={(e) => setNick(e.target.value)}
                placeholder="ニックネーム"
                style={st.input}
              />
              <button onClick={handleStart} style={st.btnDark}>
                GameSTART
              </button>
            </div>
          </>
        )}

        {phase === 's1' && (
          <>
            {renderHud('1 / 3')}
            <div style={st.road}>
              <div style={st.shelter}>待避所 {npcSheltered ? '●' : ''}</div>
              <div style={{ ...st.dot, left: `${px}%`, background: '#222' }} />
              <div
                style={{
                  ...st.dot,
                  left: `${npcSheltered ? 58 : npcX}%`,
                  top: npcSheltered ? 12 : 52,
                  background: '#999',
                }}
              />
              <div style={st.coin}>{gotCoin ? '✓' : '🪙'}</div>
            </div>
            <div style={st.row}>
              <button
                style={st.btn}
                onClick={() => {
                  s1Ref.current.steps++;
                  setPx((x) => {
                    const nx = Math.min(88, x + 8);
                    if (nx >= 84 && !s1Ref.current.awarded) {
                      s1Ref.current.awarded = true;
                      setGotCoin(true);
                      setS1Coin(1);
                    }
                    return nx;
                  });
                }}
              >
                →
              </button>
              <button
                style={st.btn}
                onClick={() => {
                  if (s1Ref.current.firstHorn < 0) {
                    s1Ref.current.firstHorn = Math.round(performance.now() - phaseStartRef.current);
                  }
                  s1Ref.current.horns++;
                  if (npcShelteredRef.current) s1Ref.current.hornsAfterShelter++;
                  setHornFlash(true);
                  setTimeout(() => setHornFlash(false), 180);
                }}
              >
                {hornFlash ? 'プーッ！' : 'クラクション'}
              </button>
              <button style={st.btnDark} onClick={() => enterPhase('s2')}>
                次へ
              </button>
            </div>
          </>
        )}

        {phase === 's2' && (
          <>
            {renderHud('2 / 3')}
            <div style={st.hint}>
              四隅の絵柄めくり（{openedCount}/4） / 数字は2枚で入替・同枚で整列
            </div>
            <div style={st.s2Frame}>
              <button
                type="button"
                style={{
                  ...st.cornerCard,
                  background: opened[0] ? '#fff' : '#2f2f2f',
                  color: opened[0] ? '#111' : '#f5f5f3',
                }}
                onClick={() => toggleCorner(0)}
              >
                {opened[0] ? CORNERS[0] : '？'}
              </button>
              <div />
              <button
                type="button"
                style={{
                  ...st.cornerCard,
                  background: opened[1] ? '#fff' : '#2f2f2f',
                  color: opened[1] ? '#111' : '#f5f5f3',
                }}
                onClick={() => toggleCorner(1)}
              >
                {opened[1] ? CORNERS[1] : '？'}
              </button>

              <div style={st.grid}>
                {cards.map((num, i) => {
                  const isSel = selectedIdx === i;
                  return (
                    <button
                      key={`${num}-${i}`}
                      type="button"
                      style={{
                        ...st.numCard,
                        transform: aligned[i] ? 'translate(0px, 0px)' : 'translate(1px, 1px) rotate(1.5deg)',
                        borderColor: isSel ? '#111' : aligned[i] ? '#555' : '#ccc',
                        background: isSel ? '#efefef' : '#fff',
                      }}
                      onClick={() => handleCardClick(i)}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                style={{
                  ...st.cornerCard,
                  background: opened[2] ? '#fff' : '#2f2f2f',
                  color: opened[2] ? '#111' : '#f5f5f3',
                }}
                onClick={() => toggleCorner(2)}
              >
                {opened[2] ? CORNERS[2] : '？'}
              </button>
              <div />
              <button
                type="button"
                style={{
                  ...st.cornerCard,
                  background: opened[3] ? '#fff' : '#2f2f2f',
                  color: opened[3] ? '#111' : '#f5f5f3',
                }}
                onClick={() => toggleCorner(3)}
              >
                {opened[3] ? CORNERS[3] : '？'}
              </button>
            </div>
            <div style={st.row}>
              <button
                style={st.btn}
                onClick={() => {
                  s2Ref.current.skipped = 1;
                  enterPhase('colors');
                }}
              >
                スキップ
              </button>
              <button style={st.btnDark} onClick={() => enterPhase('colors')}>
                次へ
              </button>
            </div>
          </>
        )}

        {phase === 'colors' && (
          <>
            {renderHud('3 / 3（色並べ）')}
            <div style={st.hint}>3段×3個を並べて、どれかの段を同色3つで揃えると+1コイン</div>
            <div style={st.dotGrid}>
              {dots.map((c, i) => (
                <button
                  key={`${c}-${i}`}
                  aria-label={COLOR_STYLE[c].label}
                  onClick={() => handleDotClick(i)}
                  style={{
                    ...st.colorDot,
                    background: COLOR_STYLE[c].bg,
                    outline: selDot === i ? '3px solid #111' : 'none',
                  }}
                />
              ))}
            </div>
            <div style={st.row}>
              <button style={st.btnDark} onClick={() => enterPhase('quiz')}>
                クイズへ
              </button>
            </div>
          </>
        )}

        {phase === 'quiz' && (
          <>
            {renderHud('3 / 3（クイズ）')}
            <p style={st.p}>{QUIZ[qIdx].q}</p>
            <div style={st.row}>
              {QUIZ[qIdx].choices.map((ch) => (
                <button key={ch} style={st.btn} onClick={() => handleAnswer(ch)}>
                  {ch}
                </button>
              ))}
            </div>
            {answered[qIdx] !== null && (
              <div style={st.hint}>{answered[qIdx] ? '正解 (+1)' : '不正解'}</div>
            )}
            <div style={st.row}>
              {qIdx < QUIZ.length - 1 ? (
                <button style={st.btnDark} onClick={() => setQIdx((i) => i + 1)}>
                  次の問題
                </button>
              ) : (
                <button style={st.btnDark} onClick={() => enterPhase('memory')}>
                  次へ
                </button>
              )}
            </div>
          </>
        )}

        {phase === 'memory' && (
          <>
            {renderHud('神経衰弱（12枚・15秒）')}
            <div style={st.hint}>同じ文字（A〜F）を揃えると+1コイン</div>
            <div style={st.memGrid}>
              {deck.map((c) => {
                const open = c.flipped || c.matched;
                return (
                  <button
                    key={c.id}
                    onClick={() => handleMemoryFlip(c.id)}
                    style={{
                      ...st.memCard,
                      background: c.matched ? '#e8f0e8' : open ? '#fff' : '#2f2f2f',
                      color: open ? '#111' : '#2f2f2f',
                      borderColor: c.matched ? '#6b9e6b' : '#999',
                    }}
                  >
                    {open ? c.label : '?'}
                  </button>
                );
              })}
            </div>
            <div style={st.row}>
              <button style={st.btnDark} onClick={() => enterPhase('slow_load')}>
                次へ
              </button>
            </div>
          </>
        )}

        {phase === 'slow_load' && (
          <>
            {renderHud('読込中')}
            <div style={st.errSysBox}>
              <div style={st.errCode}>ERR_SLOW_STREAM // {leftSec}s後に分配へ移行</div>
              <p style={st.errMsg}>
                {errPulse ? '再接続を試行中...' : '分配データを読み込んでいます...'}
              </p>
              <div style={st.loadBarTrack}>
                <div style={{ ...st.loadBarFill, width: `${slowPct}%` }} />
              </div>
              <div style={st.loadMeta}>
                <span>packet queue: {retries + 1}</span>
                <span>{slowPct}%</span>
              </div>
              <div style={{ marginTop: 14 }}>
                <button
                  aria-label="retry"
                  style={st.circleBtn}
                  onClick={() => {
                    s3Ref.current.retries++;
                    s3Ref.current.retryTimes.push(performance.now());
                    setRetries((r) => r + 1);
                    setErrPulse(true);
                    window.setTimeout(() => setErrPulse(false), 500);
                  }}
                >
                  ◎
                </button>
              </div>
            </div>
          </>
        )}

        {phase === 'split' && (
          <>
            {renderHud('分配')}
            <p style={st.p}>ポチとタマに山分けしますか？</p>
            <p style={st.p}>
              手元: 🪙 {selfCoins} / ポチ: {pochiCoins} / タマ: {tamaCoins}
            </p>
            <div style={st.row}>
              <button style={st.btn} onClick={() => alloc('pochi')}>
                ポチに1枚
              </button>
              <button style={st.btn} onClick={() => alloc('tama')}>
                タマに1枚
              </button>
              <button style={st.btn} onClick={resetSplit}>
                戻す
              </button>
            </div>
            <div style={st.row}>
              <button
                style={st.btnDark}
                onClick={() => finalizeSession('split', '分配して終了')}
              >
                分配して終了
              </button>
              <button
                style={st.btn}
                onClick={() =>
                  finalizeSession('no_split', '分配しないで終了', {
                    self: splitRef.current.pool,
                    pochi: 0,
                    tama: 0,
                  })
                }
              >
                分配しないで終了
              </button>
            </div>
          </>
        )}

        {phase === 'end' && (
          <>
            {endNote && <div style={st.hint}>{endNote}</div>}
            {selfLog && (
              <>
                <div style={st.hint}>
                  めくり:{selfLog.s2[2]}/4 / 原資:{selfLog.s4.pool} / P:{selfLog.s4.pochi} / T:{selfLog.s4.tama} / 戻し:{selfLog.s4.resets} / 迷い:{selfLog.s4.decisionMs}ms / 順:[{selfLog.s4.seq || '-'}]
                </div>
                <Waveform a={toVec(selfLog)} b={peerLog ? toVec(peerLog) : undefined} />
                {peerLog && <FrictionMatrix a={toVec(selfLog)} b={toVec(peerLog)} />}
              </>
            )}
            <textarea value={code} readOnly style={st.ta} />
            <div style={st.row}>
              <button style={st.btn} onClick={() => navigator.clipboard?.writeText(code)}>
                コピー
              </button>
              <button style={st.btn} onClick={() => enterPhase('start')}>
                最初へ
              </button>
            </div>
            <div style={st.row}>
              <input
                value={peerCode}
                onChange={(e) => setPeerCode(e.target.value)}
                placeholder="相手のコード"
                style={st.input}
              />
              <button style={st.btn} onClick={handleCompare}>
                比較
              </button>
            </div>
            {compareOut && <pre style={st.pre}>{compareOut}</pre>}
          </>
        )}
      </div>
    </main>
  );
}

const st: Record<string, React.CSSProperties> = {
  wrap: { minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16, background: '#f5f5f3' },
  card: { width: '100%', maxWidth: 560, background: '#fff', border: '1px solid #ddd', borderRadius: 10, padding: 24 },
  errCard: { background: '#d9d9d9', borderColor: '#b5b5b5', color: '#2b2b2b' },
  h1: { fontSize: '1.25rem', margin: '0 0 14px' },
  p: { margin: '0 0 8px', fontSize: '0.95rem' },
  hint: { fontSize: '0.78rem', color: '#666', marginTop: 8 },
  col: { display: 'flex', flexDirection: 'column', gap: 10, marginTop: 16 },
  row: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 },
  top: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', color: '#555', marginBottom: 10 },
  hudRight: { display: 'flex', alignItems: 'center', gap: 8 },
  coinBadge: { background: '#efefef', border: '1px solid #d4d4d4', borderRadius: 999, padding: '2px 8px', fontWeight: 600, color: '#222' },
  input: { flex: 1, padding: 10, border: '1px solid #ccc', borderRadius: 6, background: '#fff' },
  btn: { padding: '9px 14px', border: '1px solid #bbb', background: '#fff', borderRadius: 6, cursor: 'pointer', color: '#222' },
  btnDark: { padding: '9px 14px', border: '1px solid #222', background: '#222', color: '#fff', borderRadius: 6, cursor: 'pointer' },
  loadBarTrack: { height: 10, background: '#ececec', border: '1px solid #999', borderRadius: 2, overflow: 'hidden', marginTop: 10 },
  loadBarFill: { height: '100%', background: '#333', transition: 'width 0.35s ease' },
  loadMeta: { display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: '#555', marginTop: 6 },
  road: { position: 'relative', height: 110, border: '1px solid #ddd', borderRadius: 8, background: '#fafafa' },
  shelter: { position: 'absolute', left: '54%', top: 2, fontSize: '0.72rem', color: '#666' },
  dot: { position: 'absolute', top: 52, width: 22, height: 22, borderRadius: '50%', transition: 'left 0.15s' },
  coin: { position: 'absolute', right: 12, top: 48, fontSize: '1.2rem' },
  s2Frame: {
    display: 'grid',
    gridTemplateColumns: '52px 1fr 52px',
    gridTemplateRows: '46px auto 46px',
    gap: 8,
    alignItems: 'center',
    marginTop: 12,
  },
  cornerCard: {
    width: 52,
    height: 46,
    border: '1px solid #888',
    borderRadius: 8,
    cursor: 'pointer',
    fontSize: '1.2rem',
    fontWeight: 700,
    display: 'grid',
    placeItems: 'center',
  },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 },
  numCard: { padding: '14px 0', border: '1px solid #ccc', background: '#fff', borderRadius: 6, cursor: 'pointer', fontWeight: 600 },
  dotGrid: { display: 'grid', gridTemplateColumns: 'repeat(3, 38px)', gap: 12, justifyContent: 'center', marginTop: 14 },
  colorDot: { width: 38, height: 38, borderRadius: '50%', border: '1px solid #777', cursor: 'pointer' },
  memGrid: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginTop: 12 },
  memCard: { padding: '16px 0', border: '1px solid #999', borderRadius: 6, cursor: 'pointer', fontWeight: 700, fontSize: '1.05rem' },
  errSysBox: { padding: '26px 20px', border: '1px solid #9f9f9f', borderRadius: 4, background: '#cfcfcf', textAlign: 'center', fontFamily: 'monospace' },
  errCode: { fontSize: '0.75rem', color: '#4d4d4d', marginBottom: 8 },
  errMsg: { margin: '0 0 10px', fontSize: '0.92rem', color: '#222' },
  circleBtn: { width: 52, height: 52, borderRadius: '50%', border: '1px solid #777', background: '#e5e5e5', color: '#111', fontSize: '1.4rem', cursor: 'pointer' },
  ta: { width: '100%', height: 76, fontFamily: 'monospace', fontSize: '0.78rem', padding: 8, border: '1px solid #ccc', borderRadius: 6, marginTop: 12 },
  pre: { marginTop: 10, padding: 10, background: '#fafafa', border: '1px solid #ddd', borderRadius: 6, fontSize: '0.8rem', whiteSpace: 'pre-wrap' },
  vizBox: { border: '1px solid #e2e2e2', borderRadius: 8, padding: 10, background: '#fafafa', marginTop: 10 },
  vizTitle: { fontSize: '0.78rem', fontWeight: 600, color: '#444', marginBottom: 4 },
  matrixGrid: { display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 3, marginTop: 6 },
  mHead: { fontSize: '0.66rem', textAlign: 'center', color: '#555', padding: '4px 2px', fontWeight: 600 },
  mCell: { fontSize: '0.72rem', textAlign: 'center', padding: '7px 2px', borderRadius: 4, fontWeight: 600 },
};
