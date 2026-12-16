'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { SolutionStep } from '@/types/database';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

function VisualScene({ step }: { step: SolutionStep }) {
  const type = step.visual_type;

  return (
    <svg
      viewBox="0 0 360 180"
      className="w-full h-44 rounded-lg bg-slate-950 text-slate-100 border border-slate-800"
    >
      {/* Blueprint grid */}
      <defs>
        <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path
            d="M 20 0 L 0 0 0 20"
            fill="none"
            stroke="rgba(148,163,184,0.12)"
            strokeWidth="1"
          />
        </pattern>
      </defs>
      <rect width="360" height="180" fill="url(#grid)" />

      {/* Target housing */}
      <rect
        x="110"
        y="40"
        width="140"
        height="90"
        rx="10"
        fill="#1e293b"
        stroke="#475569"
        strokeWidth="2"
      />
      <text
        x="180"
        y="152"
        textAnchor="middle"
        fill="#94a3b8"
        fontSize="11"
        fontFamily="monospace"
      >
        {step.visual_spec.target.slice(0, 38)}
      </text>

      {type === 'unplug' && (
        <g>
          <rect x="65" y="65" width="30" height="40" rx="4" fill="#334155" stroke="#64748b" />
          <motion.g
            initial={{ x: 0 }}
            animate={{ x: -24 }}
            transition={{ repeat: Infinity, duration: 1.8, repeatType: 'reverse' }}
          >
            <rect x="92" y="75" width="26" height="20" rx="3" fill="#f97316" />
            <line x1="84" y1="80" x2="92" y2="80" stroke="#e2e8f0" strokeWidth="3" />
            <line x1="84" y1="90" x2="92" y2="90" stroke="#e2e8f0" strokeWidth="3" />
          </motion.g>
          <text x="180" y="90" textAnchor="middle" fill="#fb923c" fontSize="13" fontWeight="bold">
            POWER OFF
          </text>
        </g>
      )}

      {type === 'unscrew' && (
        <g>
          <circle cx="130" cy="60" r="6" fill="#94a3b8" />
          <circle cx="230" cy="60" r="6" fill="#94a3b8" />
          <motion.g
            animate={{ rotate: [0, -180, -360] }}
            transition={{ repeat: Infinity, duration: 2, ease: 'linear' }}
            style={{ originX: '180px', originY: '85px' }}
          >
            <circle cx="180" cy="85" r="18" fill="none" stroke="#f97316" strokeWidth="3" strokeDasharray="8 4" />
          </motion.g>
          <line x1="172" y1="85" x2="188" y2="85" stroke="#e2e8f0" strokeWidth="2.5" />
          <line x1="180" y1="77" x2="180" y2="93" stroke="#e2e8f0" strokeWidth="2.5" />
        </g>
      )}

      {type === 'remove_panel' && (
        <motion.rect
          x="125"
          y="52"
          width="110"
          height="66"
          rx="6"
          fill="#334155"
          stroke="#f97316"
          strokeWidth="2"
          initial={{ x: 0, y: 0, opacity: 1 }}
          animate={{ x: 45, y: -12, opacity: 0.75 }}
          transition={{ repeat: Infinity, duration: 1.8, repeatType: 'reverse' }}
        />
      )}

      {type === 'multimeter' && (
        <g>
          <rect x="150" y="55" width="60" height="60" rx="6" fill="#0f172a" stroke="#eab308" strokeWidth="2" />
          <rect x="158" y="63" width="44" height="20" rx="2" fill="#1e293b" />
          <motion.text
            x="180"
            y="77"
            textAnchor="middle"
            fill="#facc15"
            fontSize="11"
            fontFamily="monospace"
            animate={{ opacity: [0.5, 1, 0.5] }}
            transition={{ repeat: Infinity, duration: 1.2 }}
          >
            {step.visual_spec.value_hint || 'TEST'}
          </motion.text>
          <line x1="165" y1="115" x2="140" y2="138" stroke="#ef4444" strokeWidth="3" />
          <line x1="195" y1="115" x2="220" y2="138" stroke="#38bdf8" strokeWidth="3" />
        </g>
      )}

      {(type === 'inspect' || type === 'clean' || type === 'replace_part' || type === 'reassemble' || type === 'test') && (
        <g>
          <motion.circle
            cx="180"
            cy="85"
            r="24"
            fill="none"
            stroke={type === 'test' ? '#22c55e' : '#f97316'}
            strokeWidth="3"
            animate={{ scale: [0.9, 1.12, 0.9] }}
            transition={{ repeat: Infinity, duration: 1.8 }}
          />
          <text x="180" y="89" textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="bold">
            {type.replace('_', ' ').toUpperCase()}
          </text>
        </g>
      )}
    </svg>
  );
}

export function AnimatedGuidePlayer({ steps }: { steps: SolutionStep[] }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speak, setSpeak] = useState(false);

  const current = steps[index];

  useEffect(() => {
    if (!speak || !current || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(
      `Step ${current.step_number}: ${current.title}. ${current.instruction}`
    );
    utter.rate = 1.0;
    window.speechSynthesis.speak(utter);

    return () => {
      window.speechSynthesis.cancel();
    };
  }, [index, speak, current]);

  useEffect(() => {
    if (!playing || steps.length <= 1) return;
    const timer = setInterval(() => {
      setIndex((prev) => {
        if (prev >= steps.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 5500);
    return () => clearInterval(timer);
  }, [playing, steps.length]);

  if (steps.length === 0 || !current) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--border)] p-6 text-center text-xs text-[var(--muted-foreground)]">
        No step-by-step actions available for walkthrough playback.
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--card)] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Badge variant="accent">
          Step {current.step_number} of {steps.length}
        </Badge>
        <span className="text-xs text-[var(--muted-foreground)]">
          {current.visual_spec.action_label}
        </span>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={current.step_number}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          className="space-y-3"
        >
          <VisualScene step={current} />
          <div className="space-y-1">
            <h4 className="font-semibold text-sm">{current.title}</h4>
            <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
              {current.instruction}
            </p>
          </div>
        </motion.div>
      </AnimatePresence>

      <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
        <div className="flex items-center gap-1.5">
          <Button
            size="icon"
            variant="outline"
            disabled={index === 0}
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
            title="Previous step"
          >
            <SkipBack className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            variant="accent"
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? (
              <>
                <Pause className="h-3.5 w-3.5" /> Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" /> Play
              </>
            )}
          </Button>
          <Button
            size="icon"
            variant="outline"
            disabled={index >= steps.length - 1}
            onClick={() => setIndex((i) => Math.min(steps.length - 1, i + 1))}
            title="Next step"
          >
            <SkipForward className="h-4 w-4" />
          </Button>
        </div>

        <Button
          size="sm"
          variant={speak ? 'default' : 'outline'}
          onClick={() => {
            if (speak && typeof window !== 'undefined' && 'speechSynthesis' in window) {
              window.speechSynthesis.cancel();
            }
            setSpeak((s) => !s);
          }}
        >
          {speak ? (
            <>
              <Volume2 className="h-3.5 w-3.5" /> Voice On
            </>
          ) : (
            <>
              <VolumeX className="h-3.5 w-3.5" /> Narrate
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
