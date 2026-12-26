import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Eye,
  Gauge,
  Heart,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  CastleCameraMode,
  CrystalCastlesEngine,
  RayQuality,
} from './castles/engine';
import { CastleSnapshot } from './castles/game';
import {
  CASTLE_STAGES,
  getFirstStageIndexOfWorld,
  TOTAL_STAGES,
  TOTAL_WORLDS,
} from './castles/levels';

const INITIAL_SNAPSHOT: CastleSnapshot = {
  phase: 'title',
  difficulty: 'easy',
  stageIndex: 0,
  totalStages: TOTAL_STAGES,
  world: 1,
  wave: 1,
  code: CASTLE_STAGES[0].code,
  name: CASTLE_STAGES[0].name,
  subtitle: CASTLE_STAGES[0].subtitle,
  worldName: CASTLE_STAGES[0].theme.name,
  score: 0,
  highScore: 0,
  lives: 5,
  gemsCollected: 0,
  gemsTotal: CASTLE_STAGES[0].gems.length,
  hasHat: false,
  hatTimeLeft: 0,
  honeyTaken: false,
  beesActive: false,
  beeTimeLeft: 110,
  isWitchCastle: false,
  victoryRank: null,
  callout: null,
  maxUnlockedStage: 0,
};

const QUALITY_LABELS: Record<RayQuality, string> = {
  fast: 'Veloce',
  balanced: 'Bilanciata',
  ultra: 'Ultra',
};

const CAMERA_LABELS: Record<CastleCameraMode, string> = {
  isometric: 'Isometrica',
  chase: 'Ravvicinata',
  orbit: 'Orbita',
};

function VirtualJoystick({
  onChange,
}: {
  onChange: (nx: number, ny: number) => void;
}) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const maxR = 38;

  const updateFromClient = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setKnob({ x: dx, y: dy });
    onChange(dx / maxR, -dy / maxR);
  };

  const reset = () => {
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0 });
    onChange(0, 0);
  };

  return (
    <div
      ref={padRef}
      role="application"
      aria-label="Joystick direzionale"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        pointerIdRef.current = e.pointerId;
        updateFromClient(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        updateFromClient(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        reset();
      }}
      onPointerCancel={reset}
      className="relative w-28 h-28 rounded-full bg-black/40 backdrop-blur-sm border border-white/15 touch-none flex items-center justify-center pointer-events-auto cursor-grab active:cursor-grabbing"
    >
      <div
        aria-hidden="true"
        className="w-12 h-12 rounded-full bg-white/85 shadow-lg border border-white/40 transition-transform duration-75"
        style={{
          transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
        }}
      />
    </div>
  );
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<CrystalCastlesEngine | null>(null);

  const [snap, setSnap] = useState<CastleSnapshot>(INITIAL_SNAPSHOT);
  const [cameraMode, setCameraMode] = useState<CastleCameraMode>('isometric');
  const [quality, setQuality] = useState<RayQuality>('ultra');
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new CrystalCastlesEngine(canvas, {
      onSnapshot: setSnap,
      onMutedChange: setMuted,
      onCameraModeChange: setCameraMode,
      onQualityChange: setQuality,
      onError: setError,
      onContextLost: setContextLost,
    });

    engineRef.current = engine;
    engine.init();

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  const handleStart = (stageIdx?: number) => {
    engineRef.current?.startGame(stageIdx !== undefined ? stageIdx : snap.stageIndex);
  };

  const handleSelectWorld = (world: number) => {
    const idx = getFirstStageIndexOfWorld(world);
    engineRef.current?.selectTitleStage(idx);
  };

  const handleSelectWave = (world: number, wave: number) => {
    const found = CASTLE_STAGES.findIndex((s) => s.world === world && s.wave === wave);
    if (found >= 0) {
      engineRef.current?.selectTitleStage(found);
    }
  };

  const handleRestart = () => engineRef.current?.restartStage();
  const handleTogglePause = () => engineRef.current?.togglePause();
  const handleToggleMute = () => engineRef.current?.toggleMute();
  const handleCycleCamera = () => engineRef.current?.cycleCameraMode();
  const handleCycleQuality = () => engineRef.current?.cycleQuality();
  const handleRotateRight = () => engineRef.current?.rotateCastle(Math.PI * 0.25);
  const handleSetDifficulty = (mode: 'easy' | 'classic') =>
    engineRef.current?.setDifficulty(mode);
  const handleToggleDifficulty = () => engineRef.current?.toggleDifficulty();

  const isPlaying =
    snap.phase === 'playing' || snap.phase === 'stageIntro' || snap.phase === 'warping';

  const gemPct =
    snap.gemsTotal > 0
      ? Math.min(100, Math.round((snap.gemsCollected / snap.gemsTotal) * 100))
      : 0;

  const calloutToneClass =
    snap.callout?.tone === 'rose'
      ? 'text-rose-400'
      : snap.callout?.tone === 'cyan'
        ? 'text-sky-300'
        : snap.callout?.tone === 'emerald'
          ? 'text-emerald-300'
          : 'text-amber-300';

  const maxWaveForWorld = snap.world === 10 ? 1 : 4;

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0a1024] touch-none select-none">
      <canvas
        ref={canvasRef}
        className="block w-full h-full touch-none cursor-grab active:cursor-grabbing"
        aria-label="Crystal Castles in raytracing WebGL2"
      />

      {/* Subtle framing vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-10"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, transparent 62%, rgba(4, 7, 16, 0.34) 100%)',
        }}
      />

      {/* Top HUD */}
      <header className="fixed top-3 left-3 right-3 z-20 flex items-start justify-between gap-3 pointer-events-none">
        {snap.phase !== 'title' ? (
          <div className="flex flex-col gap-1.5 min-w-0 max-w-md px-3.5 py-2 rounded-lg bg-black/52 backdrop-blur-md border border-white/10">
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <span
                className="text-base sm:text-lg font-semibold tracking-wide text-white leading-none whitespace-nowrap"
                style={{ fontFamily: '"Oswald", sans-serif' }}
              >
                Castello {snap.code}
              </span>
              <span className="text-xs text-neutral-300 truncate">
                {snap.name}
              </span>
              <span aria-hidden="true" className="text-neutral-500 text-xs">
                ·
              </span>
              <span className="font-mono tabular-nums text-xs text-amber-200 whitespace-nowrap">
                {snap.score.toLocaleString('it-IT')} pt
              </span>
            </div>

            <div className="flex items-center gap-3 text-xs text-neutral-200 font-mono tabular-nums">
              <span>
                Gemme {snap.gemsCollected}/{snap.gemsTotal}
              </span>
              <span aria-hidden="true" className="text-neutral-500">
                ·
              </span>
              <span className="inline-flex items-center gap-1" aria-label={`Vite: ${snap.lives}`}>
                {Array.from({ length: Math.max(0, snap.lives) }).map((_, idx) => (
                  <Heart
                    key={idx}
                    className="w-3.5 h-3.5 text-rose-400 fill-rose-400"
                  />
                ))}
              </span>
              {snap.hasHat && (
                <>
                  <span aria-hidden="true" className="text-neutral-500">
                    ·
                  </span>
                  <span className="text-sky-300">Cappello {snap.hatTimeLeft}s</span>
                </>
              )}
              {!snap.beesActive && snap.beeTimeLeft <= 15 && (
                <>
                  <span aria-hidden="true" className="text-neutral-500">
                    ·
                  </span>
                  <span className="text-amber-300">Api {snap.beeTimeLeft}s</span>
                </>
              )}
            </div>

            <div className="h-1 w-full max-w-64 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full bg-amber-300 transition-[width] duration-150"
                style={{ width: `${gemPct}%` }}
              />
            </div>
          </div>
        ) : (
          <div />
        )}

        {/* Right utility controls */}
        <div className="flex items-center gap-1 rounded-lg bg-black/52 backdrop-blur-md border border-white/10 p-1 pointer-events-auto shrink-0">
          {snap.phase !== 'title' && (
            <button
              type="button"
              onClick={handleToggleDifficulty}
              title="Cambia difficoltà"
              aria-label="Cambia difficoltà"
              className={`px-2.5 h-8 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                snap.difficulty === 'easy'
                  ? 'bg-emerald-400/20 text-emerald-200 hover:bg-emerald-400/30'
                  : 'text-neutral-200 hover:bg-white/10'
              }`}
            >
              {snap.difficulty === 'easy' ? 'Facile' : 'Classica'}
            </button>
          )}

          <button
            type="button"
            onClick={handleRotateRight}
            title="Ruota castello (E / Z o trascina)"
            aria-label="Ruota castello"
            className="inline-flex items-center justify-center w-8 h-8 rounded-md text-neutral-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleCycleCamera}
            title="Cambia camera (C)"
            aria-label="Cambia camera"
            className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-md text-xs font-medium text-neutral-100 hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{CAMERA_LABELS[cameraMode]}</span>
          </button>

          <button
            type="button"
            onClick={handleCycleQuality}
            title="Qualità raytracing (Q)"
            aria-label="Qualità raytracing"
            className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-md text-xs font-medium text-neutral-100 hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <Gauge className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{QUALITY_LABELS[quality]}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            title={muted ? 'Attiva suoni (M)' : 'Silenzia suoni (M)'}
            aria-label={muted ? 'Attiva suoni' : 'Silenzia suoni'}
            className="inline-flex items-center justify-center w-8 h-8 rounded-md text-neutral-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          {isPlaying && (
            <button
              type="button"
              onClick={handleTogglePause}
              title="Pausa (P)"
              aria-label="Pausa"
              className="inline-flex items-center justify-center w-8 h-8 rounded-md text-neutral-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <Pause className="w-4 h-4" />
            </button>
          )}

          {snap.phase !== 'title' && (
            <button
              type="button"
              onClick={handleRestart}
              title="Riavvia castello (R)"
              aria-label="Riavvia castello"
              className="inline-flex items-center justify-center w-8 h-8 rounded-md text-neutral-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Center dynamic callout */}
      {snap.callout && snap.phase !== 'title' && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 top-24 sm:top-28 z-20 flex justify-center px-4"
        >
          <span
            className={`text-3xl sm:text-5xl font-bold tracking-wider uppercase drop-shadow-[0_4px_18px_rgba(0,0,0,0.9)] ${calloutToneClass}`}
            style={{ fontFamily: '"Oswald", sans-serif' }}
          >
            {snap.callout.text}
          </span>
        </div>
      )}

      {/* Subtle desktop key hint */}
      {snap.phase === 'playing' && (
        <div className="pointer-events-none hidden lg:flex fixed bottom-3 left-1/2 -translate-x-1/2 z-20 items-center gap-3 text-xs text-neutral-200/80 whitespace-nowrap drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
          <span>Muovi: Frecce / WASD</span>
          <span aria-hidden="true">·</span>
          <span>Salta: Spazio</span>
          <span aria-hidden="true">·</span>
          <span>Ruota: Z / E o trascina</span>
          <span aria-hidden="true">·</span>
          <span>Camera: C</span>
          <span aria-hidden="true">·</span>
          <span>Qualità: Q</span>
        </div>
      )}

      {/* Touch Joystick & Jump button */}
      {isPlaying && (
        <div className="fixed bottom-4 left-4 right-4 z-20 flex items-end justify-between pointer-events-none">
          <div className="md:opacity-75 hover:opacity-100 transition-opacity">
            <VirtualJoystick
              onChange={(nx, ny) => engineRef.current?.setJoystick(nx, ny)}
            />
          </div>

          <button
            type="button"
            aria-label="Salta"
            onPointerDown={() => engineRef.current?.triggerJump()}
            className="pointer-events-auto w-20 h-20 rounded-full bg-amber-400/95 active:bg-amber-300 active:scale-95 text-neutral-950 font-semibold text-xs tracking-wide backdrop-blur-sm border-2 border-amber-200/80 shadow-2xl flex flex-col items-center justify-center gap-0.5 transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ArrowUp className="w-6 h-6" />
            <span>Salta!</span>
          </button>
        </div>
      )}

      {/* Title Screen over live raytraced Castle preview with Bentley walking around */}
      {snap.phase === 'title' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-6 pointer-events-none">
          <div className="pointer-events-auto flex flex-col items-center text-center max-w-2xl space-y-4">
            <div className="space-y-1.5 drop-shadow-[0_4px_22px_rgba(0,0,0,0.92)]">
              <p className="text-xs font-medium tracking-widest uppercase text-amber-200">
                Edizione Raytracing · 37 Castelli Originali
              </p>
              <h1
                className="text-5xl sm:text-7xl font-bold tracking-wide text-white leading-none"
                style={{
                  fontFamily: '"Oswald", sans-serif',
                  textWrap: 'balance',
                }}
              >
                Crystal Castles
              </h1>
              <p className="text-sm text-neutral-100/90 max-w-md mx-auto leading-relaxed pt-1">
                {snap.code} · {snap.name} — {snap.subtitle}
              </p>
            </div>

            {/* Interactive World Selector (1..10) */}
            <div
              className="flex flex-wrap items-center justify-center gap-1 p-1.5 rounded-lg bg-black/58 backdrop-blur-md border border-white/15"
              role="tablist"
              aria-label="Seleziona livello"
            >
              {Array.from({ length: TOTAL_WORLDS }).map((_, i) => {
                const w = i + 1;
                const active = snap.world === w;
                return (
                  <button
                    key={w}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectWorld(w)}
                    className={`min-w-9 h-8 px-2.5 rounded-md text-xs font-mono tabular-nums font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                      active
                        ? 'bg-amber-400 text-neutral-950 font-semibold shadow-sm'
                        : 'text-neutral-200 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {w}
                  </button>
                );
              })}
            </div>

            {/* Interactive Wave Selector for chosen World (1..4, or 1 for World 10) */}
            {maxWaveForWorld > 1 && (
              <div
                className="flex items-center gap-1 p-1 rounded-lg bg-black/52 backdrop-blur-md border border-white/10"
                role="tablist"
                aria-label="Seleziona castello"
              >
                {Array.from({ length: maxWaveForWorld }).map((_, i) => {
                  const wv = i + 1;
                  const active = snap.wave === wv;
                  const label = wv === 4 ? `${snap.world}-4 Strega` : `${snap.world}-${wv}`;
                  return (
                    <button
                      key={wv}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleSelectWave(snap.world, wv)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                        active
                          ? 'bg-white text-neutral-950 font-semibold'
                          : 'text-neutral-200 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Easy / Classic Mode Segmented Switch */}
            <div
              className="flex items-center gap-1 p-1 rounded-lg bg-black/58 backdrop-blur-md border border-white/15"
              role="radiogroup"
              aria-label="Difficoltà"
            >
              <button
                type="button"
                role="radio"
                aria-checked={snap.difficulty === 'easy'}
                onClick={() => handleSetDifficulty('easy')}
                className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                  snap.difficulty === 'easy'
                    ? 'bg-emerald-400 text-neutral-950 font-semibold shadow-sm'
                    : 'text-neutral-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                Facile (Bambini)
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={snap.difficulty === 'classic'}
                onClick={() => handleSetDifficulty('classic')}
                className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                  snap.difficulty === 'classic'
                    ? 'bg-amber-400 text-neutral-950 font-semibold shadow-sm'
                    : 'text-neutral-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                Classica
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleStart(snap.stageIndex)}
              className="inline-flex items-center justify-center gap-2.5 min-w-48 px-8 py-3.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-base transition-colors cursor-pointer shadow-2xl whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Play className="w-4 h-4 fill-current" />
              Gioca
            </button>

            <div className="flex items-center gap-2.5 text-xs text-neutral-200/90 font-mono tabular-nums drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
              <span>{snap.worldName}</span>
              <span aria-hidden="true">·</span>
              <span>{snap.gemsTotal} gemme</span>
              {snap.highScore > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Record: {snap.highScore.toLocaleString('it-IT')} pt</span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Stage Clear Overlay */}
      {snap.phase === 'stageClear' && (
        <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center p-6">
          <div className="rounded-xl bg-black/72 backdrop-blur-md border border-amber-300/35 px-8 py-5 text-center space-y-1.5">
            <p className="text-xs text-amber-300 font-medium">
              Castello {snap.code} completato
            </p>
            <h2
              className="text-3xl font-bold text-white"
              style={{ fontFamily: '"Oswald", sans-serif' }}
            >
              {snap.name}
            </h2>
            <p className="font-mono tabular-nums text-sm text-neutral-200">
              {snap.score.toLocaleString('it-IT')} pt
            </p>
          </div>
        </div>
      )}

      {/* Paused Overlay */}
      {snap.phase === 'paused' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/48 backdrop-blur-[2px] p-6">
          <div className="flex flex-col items-center text-center rounded-xl bg-neutral-950/90 backdrop-blur-md border border-white/15 px-8 py-6 shadow-2xl space-y-4">
            <h2
              className="text-2xl font-bold text-white"
              style={{ fontFamily: '"Oswald", sans-serif' }}
            >
              Pausa
            </h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleTogglePause}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                Riprendi
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                Riavvia
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Victory (all 37 castles cleared!) */}
      {snap.phase === 'victory' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-6">
          <div className="flex flex-col items-center text-center rounded-xl bg-neutral-950/92 backdrop-blur-md border border-amber-300/40 px-8 py-7 shadow-2xl space-y-5">
            <Trophy className="w-10 h-10 text-amber-300" />
            <div className="space-y-1.5">
              <p className="text-xs text-amber-200 tracking-wider uppercase font-medium">
                {snap.victoryRank ?? 'Mago dei Cristalli'}
              </p>
              <h2
                className="text-3xl sm:text-4xl font-bold text-amber-300"
                style={{ fontFamily: '"Oswald", sans-serif' }}
              >
                Tutti i 37 Castelli Completati
              </h2>
              <p className="text-sm text-neutral-300 tabular-nums font-mono">
                {snap.score.toLocaleString('it-IT')} pt · Record{' '}
                {snap.highScore.toLocaleString('it-IT')} pt
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleStart(0)}
              className="inline-flex items-center justify-center gap-2 min-w-44 px-6 py-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              Gioca ancora
            </button>
          </div>
        </div>
      )}

      {/* Game Over */}
      {snap.phase === 'gameOver' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/58 backdrop-blur-[2px] p-6">
          <div className="flex flex-col items-center text-center rounded-xl bg-neutral-950/92 backdrop-blur-md border border-white/15 px-8 py-7 shadow-2xl space-y-5">
            <div className="space-y-1.5">
              <h2
                className="text-3xl font-bold text-rose-400"
                style={{ fontFamily: '"Oswald", sans-serif' }}
              >
                Game Over
              </h2>
              <p className="text-sm text-neutral-300 font-mono tabular-nums">
                Castello {snap.code} · {snap.score.toLocaleString('it-IT')} pt
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleRestart}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-neutral-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                Riprova castello
              </button>
              <button
                type="button"
                onClick={() => handleStart(0)}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                Da 1-1
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WebGL2 error / context lost fallback */}
      {(error || contextLost) && (
        <div
          role="alert"
          className="fixed inset-0 z-40 flex items-center justify-center bg-neutral-950/92 backdrop-blur-sm p-6"
        >
          <div className="max-w-md rounded-xl border border-white/15 bg-neutral-900 p-6 text-center space-y-2">
            <h2 className="text-base font-semibold text-white">
              {contextLost
                ? 'Contesto grafico WebGL2 perso'
                : 'WebGL2 non disponibile'}
            </h2>
            <p className="text-sm text-neutral-300 leading-relaxed">
              {contextLost
                ? 'In attesa del ripristino automatico della scheda grafica.'
                : error}
            </p>
          </div>
        </div>
      )}
    </main>
  );
}
