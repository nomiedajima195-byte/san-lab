'use client';

import React, { useEffect, useRef, useState } from 'react';

type Phase = 'start' | 's1' | 's2' | 'colors' | 'quiz' | 'memory' | 'slow_load' | 'split' | 'end';
type ColorKey = 'red' | 'blue' | 'yellow';

const CORNERS = ['🍙', '🚗', '☂️', '🔑'];
const AXES = ['テンポ', '秩序', '耐性', '分配'] as const;
const MEMORY_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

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

interface Log {
  n: string;
  t: number;
  coins: number;
  s1: [number, number, number];
  s2: [number, number, number, number];
  s3: [number, number];
  s4: [number, number, number];
  slot: number;
}

function toVec(log: Log): [number, number, number, number] {
  const tempo = Math.min(1, log.s1[0] / 8) * 0.6 + (log.t < 45000 ? 0.4 : 0.15);
  const order = Math.min(1, (log.s2[0] + log.s2[1]) / 14) * 0.75 + (log.s2[3] === 0 ? 0.25 : 0);
  const stress = Math.min(1, log.s3[0] / 10) * 0.7 + (log.s1[1] >= 0 && log.s1[1] < 4000 ? 0.3 : 0);
  const share = Math.max(0, Math.min(1, (9 - log.s4[0]) / 6));
  return [
    Number(tempo.toFixed(2)),
    Number(order.toFixed(2)),
    Number(stress.toFixed(2)),
    Number(share.toFixed(2)),
  ];
}

function Waveform({ a, b }: { a: [number, number, number, number]; b?: [number, number, number, number] }) {
  const pts = (v: number[]) => v.map((val, i) => `${40 + i * 110},${110 - val * 85}`).join(' ');
  return (
    <div style={st.vizBox}>
      <div style={st.vizTitle}>摩擦波形（4軸）</div>
      <svg viewBox="0 0 410 130" style={{ width: '100%', height: 120 }}>
        {[0, 0.5, 1].map((g) => (
          <line
            key={g}
            x1={25}
            x2={395}
            y1={110 - g * 85}
            y2={110 - g * 85}
            stroke="#e5e5e5"
            strokeDasharray="3 3"
          />
        ))}
        {b && <polyline fill="none" stroke="#999" strokeWidth="2" strokeDasharray="4 3" points={pts(b)} />}
        <polyline fill="none" stroke="#111" strokeWidth="2.5" points={pts(a)} />
        {AXES.map((label, i) => (
          <text key={label} x={40 + i * 110} y={126} fontSize="11" textAnchor="middle" fill="#555">
            {label}
          </text>
        ))}
      </svg>
    </div>
  );
}

function FrictionMatrix({
  a,
  b,
}: {
  a: [number, number, number, number];
  b: [number, number, number, number];
}) {
  return (
    <div style={st.vizBox}>
      <div style={st.vizTitle}>摩擦マトリクス（|A - B| 推定）</div>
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

  // 獲得コイン内訳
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

  // ダミー色並べ（3行×3列・計測なし）
  const [dots, setDots] = useState<ColorKey[]>([]);
  const [selDot, setSelDot] = useState<number | null>(null);
  const [awardedColors, setAwardedColors] = useState<Record<ColorKey, boolean>>({
    red: false,
    blue: false,
    yellow: false,
  });

  // 無意味クイズ（4問）
  const [qIdx, setQIdx] = useState(0);
  const [answered, setAnswered] = useState<(boolean | null)[]>([null, null, null, null]);

  // 神経衰弱（12枚・10秒）
  const [deck, setDeck] = useState<MemoryCard[]>([]);
  const [flippedIds, setFlippedIds] = useState<number[]>([]);
  const [lockMemory, setLockMemory] = useState(false);

  // スローな遷移ロード（15秒で自動遷移）
  const [slowPct, setSlowPct] = useState(3);
  const [retries, setRetries] = useState(0);
  const [errPulse, setErrPulse] = useState(false);

  // 分配（ポチ＆タマ）＋スロット
  const [selfCoins, setSelfCoins] = useState(0);
  const [pochiCoins, setPochiCoins] = useState(0);
  const [tamaCoins, setTamaCoins] = useState(0);
  const [slotNote, setSlotNote] = useState('');

  // End
  const [selfLog, setSelfLog] = useState<Log | null>(null);
  const [peerLog, setPeerLog] = useState<Log | null>(null);
  const [code, setCode] = useState('');
  const [peerCode, setPeerCode] = useState('');
  const [compareOut, setCompareOut] = useState('');

  const t0Ref = useRef(0);
  const phaseStartRef = useRef(0);
  const errStartRef = useRef(0);
  const phaseRef = useRef<Phase>('start');
  const s1Ref = useRef({ horns: 0, firstHorn: -1, steps: 0, awarded: false });
  const s2Ref = useRef({ swaps: 0, realign: 0, corners: 0, skipped: 0, awarded: false });
  const s3Ref = useRef({ retries: 0 });
  const poolRef = useRef(0);
  const selfRef = useRef(0);
  const pochiRef = useRef(0);
  const tamaRef = useRef(0);

  phaseRef.current = phase;

  const totalEarned = s1Coin + s2Coin + colorCoins + quizCoins + memoryCoins;

  const enterPhase = (next: Phase, sec = 0) => {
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
      const total = c1 + c2 + colorCoins + quizCoins + memoryCoins;
      poolRef.current = total;
      selfRef.current = total;
      pochiRef.current = 0;
      tamaRef.current = 0;
      setSelfCoins(total);
      setPochiCoins(0);
      setTamaCoins(0);
      setSlotNote('');
    }
    setLeftSec(sec);
    setPhase(next);
  };

  const handleStart = () => {
    t0Ref.current = performance.now();
    s1Ref.current = { horns: 0, firstHorn: -1, steps: 0, awarded: false };
    s2Ref.current = { swaps: 0, realign: 0, corners: 0, skipped: 0, awarded: false };
    s3Ref.current = { retries: 0 };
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
    setSelfLog(null);
    setPeerLog(null);
    setCompareOut('');
    enterPhase('s1', 25);
  };

  const finishWithSlot = (mult: number, msg: string) => {
    const stayErr = errStartRef.current > 0 ? Math.round(performance.now() - errStartRef.current) : 0;
    const finalSelf = selfRef.current * mult;
    setSlotNote(msg);
    const log: Log = {
      n: (nick.trim() || '名無し').slice(0, 16),
      t: Math.round(performance.now() - t0Ref.current),
      coins: finalSelf + pochiRef.current + tamaRef.current,
      s1: [s1Ref.current.horns, s1Ref.current.firstHorn, s1Ref.current.steps],
      s2: [s2Ref.current.swaps, s2Ref.current.realign, s2Ref.current.corners, s2Ref.current.skipped],
      s3: [s3Ref.current.retries, stayErr],
      s4: [finalSelf, pochiRef.current, tamaRef.current],
      slot: mult,
    };
    const bytes = new TextEncoder().encode(JSON.stringify(log));
    let bin = '';
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    setSelfLog(log);
    setCode(btoa(bin));
    setPhase('end');
  };

  useEffect(() => {
    if (phase === 'start' || phase === 'end') return;
    const id = window.setInterval(() => {
      setLeftSec((prev) => {
        if (prev <= 1) {
          const cur = phaseRef.current;
          if (cur === 's1') enterPhase('s2', 35);
          else if (cur === 's2') enterPhase('colors', 15);
          else if (cur === 'colors') enterPhase('quiz', 30);
          else if (cur === 'quiz') enterPhase('memory', 10);
          else if (cur === 'memory') enterPhase('slow_load', 15);
          else if (cur === 'slow_load') enterPhase('split', 0);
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
    const delayMs = 5500 + Math.floor(Math.random() * 4500);
    let sheltered = false;
    const moveId = window.setInterval(() => {
      if (sheltered) return;
      setNpcX((x) => (x > 56 ? x - 3 : x));
    }, 180);
    const shelterTimer = window.setTimeout(() => {
      sheltered = true;
      setNpcSheltered(true);
    }, delayMs);
    return () => {
      window.clearInterval(moveId);
      window.clearTimeout(shelterTimer);
    };
  }, [phase]);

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
      if (r[0] === r[1] && r[1] === r[2]) {
        matchedColors.add(r[0]);
      }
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
        window.setTimeout(() => {
          setDeck((prev) =>
            prev.map((c) =>
              c.id === firstId || c.id === secondId ? { ...c, flipped: false } : c
            )
          );
          setFlippedIds([]);
          setLockMemory(false);
        }, 450);
      }
    }
  };

  const alloc = (target: 'pochi' | 'tama') => {
    if (selfRef.current <= 0) return;
    selfRef.current -= 1;
    if (target === 'pochi') pochiRef.current += 1;
    else tamaRef.current += 1;
    setSelfCoins(selfRef.current);
    setPochiCoins(pochiRef.current);
    setTamaCoins(tamaRef.current);
  };

  const resetSplit = () => {
    selfRef.current = poolRef.current;
    pochiRef.current = 0;
    tamaRef.current = 0;
    setSelfCoins(poolRef.current);
    setPochiCoins(0);
    setTamaCoins(0);
  };

  const handleSlotEnd = () => {
    const hit = Math.random() < 0.9;
    if (hit) finishWithSlot(2, 'スロット当たり（90%）：手元コインが2倍になりました');
    else finishWithSlot(0, 'スロットハズレ（10%）：手元コインが0になりました');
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
      const risk = maxGap >= 0.55 ? '高（要スクリーニング）' : maxGap >= 0.3 ? '中（条件付き）' : '低';
      setCompareOut(
        `${a.n} (${a.coins}🪙) vs ${b.n} (${b.coins}🪙)\n` +
          `摩擦推定: ${risk}  |  S1:${a.s1[0]}/${b.s1[0]}  S2入替:${a.s2[0]}/${b.s2[0]}  ◎:${a.s3[0]}/${b.s3[0]}  残:${a.s4[0]}/${b.s4[0]}`
      );
    } catch {
      setCompareOut('コードが不正です');
    }
  };

  const hudCoins = phase === 'split' ? selfCoins : totalEarned;

  const renderHud = (label: string) => (
    <div style={st.top}>
      <span>{label}</span>
      <div style={st.hudRight}>
        {leftSec > 0 && <span>{leftSec}s</span>}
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
            <p style={st.p}>どんどん次のページに行っても良し、ゆっくりやるも良し。</p>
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
                  setHornFlash(true);
                  setTimeout(() => setHornFlash(false), 180);
                }}
              >
                {hornFlash ? 'プーッ！' : 'クラクション'}
              </button>
              <button style={st.btnDark} onClick={() => enterPhase('s2', 35)}>
                次へ
              </button>
            </div>
          </>
        )}

        {phase === 's2' && (
          <>
            {renderHud('2 / 3')}
            <div style={st.hint}>2枚タップで入替 / 同じカードをもう一度タップで整列</div>
            <div style={st.row}>
              {CORNERS.map((ic, i) => (
                <button
                  key={ic}
                  style={st.corner}
                  onClick={() => {
                    if (!opened[i]) {
                      s2Ref.current.corners++;
                      setOpened((o) => o.map((v, idx) => (idx === i ? true : v)));
                    }
                  }}
                >
                  {opened[i] ? ic : '■'}
                </button>
              ))}
            </div>
            <div style={st.grid}>
              {cards.map((num, i) => {
                const isSel = selectedIdx === i;
                return (
                  <button
                    key={`${num}-${i}`}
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
            <div style={st.row}>
              <button
                style={st.btn}
                onClick={() => {
                  s2Ref.current.skipped = 1;
                  enterPhase('colors', 15);
                }}
              >
                スキップ
              </button>
              <button style={st.btnDark} onClick={() => enterPhase('colors', 15)}>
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
              <button style={st.btnDark} onClick={() => enterPhase('quiz', 30)}>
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
                <button style={st.btnDark} onClick={() => enterPhase('memory', 10)}>
                  次へ
                </button>
              )}
            </div>
          </>
        )}

        {phase === 'memory' && (
          <>
            {renderHud('神経衰弱（12枚・10秒）')}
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
              <button style={st.btnDark} onClick={() => enterPhase('slow_load', 15)}>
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
              <button style={st.btnDark} onClick={() => finishWithSlot(1, 'このまま終了')}>
                このまま終了
              </button>
              <button style={st.btn} onClick={handleSlotEnd}>
                90％の確率で2倍になるスロットを引いて終了しますか？
              </button>
            </div>
          </>
        )}

        {phase === 'end' && (
          <>
            {slotNote && <div style={st.hint}>{slotNote}</div>}
            {selfLog && (
              <>
                <Waveform a={toVec(selfLog)} b={peerLog ? toVec(peerLog) : undefined} />
                {peerLog && <FrictionMatrix a={toVec(selfLog)} b={toVec(peerLog)} />}
              </>
            )}
            <textarea value={code} readOnly style={st.ta} />
            <div style={st.row}>
              <button style={st.btn} onClick={() => navigator.clipboard?.writeText(code)}>
                コピー
              </button>
              <button style={st.btn} onClick={() => setPhase('start')}>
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
  card: { width: '100%', maxWidth: 540, background: '#fff', border: '1px solid #ddd', borderRadius: 10, padding: 24 },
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
  corner: { width: 44, height: 36, border: '1px dashed #bbb', background: '#fafafa', borderRadius: 6, cursor: 'pointer' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginTop: 12 },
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
  matrixGrid: { display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 3, marginTop: 6 },
  mHead: { fontSize: '0.68rem', textAlign: 'center', color: '#555', padding: '4px 2px', fontWeight: 600 },
  mCell: { fontSize: '0.74rem', textAlign: 'center', padding: '8px 2px', borderRadius: 4, fontWeight: 600 },
};
