import React, { useRef, useState } from 'react';

interface RotaryKnobProps {
  label: string;
  value: number; // normalized or within [min, max]
  min?: number;
  max?: number;
  defaultValue?: number;
  step?: number;
  bipolar?: boolean;
  size?: number;
  accent?: 'orange' | 'cyan' | 'copper';
  modulatedValue?: number; // optional live modulated value to draw phosphor ghost arc
  formatValue?: (val: number) => string;
  onChange: (val: number) => void;
}

const START_ANGLE = -135;
const END_ANGLE = 135;
const SWEEP = END_ANGLE - START_ANGLE;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number
): string {
  if (Math.abs(endDeg - startDeg) < 0.5) return '';
  const a1 = Math.min(startDeg, endDeg);
  const a2 = Math.max(startDeg, endDeg);
  const start = polarToCartesian(cx, cy, r, a2);
  const end = polarToCartesian(cx, cy, r, a1);
  const largeArcFlag = a2 - a1 <= 180 ? '0' : '1';
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x} ${end.y}`;
}

export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  label,
  value,
  min = 0,
  max = 1,
  defaultValue,
  step,
  bipolar = false,
  size = 46,
  accent = 'orange',
  modulatedValue,
  formatValue,
  onChange,
}) => {
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const clampAndStep = (raw: number) => {
    let clamped = Math.max(min, Math.min(max, raw));
    if (step && step > 0) {
      clamped = Math.round((clamped - min) / step) * step + min;
      clamped = Math.max(min, Math.min(max, clamped));
    }
    return clamped;
  };

  const norm = (value - min) / (max - min || 1);
  const angle = START_ANGLE + norm * SWEEP;
  const zeroNorm = bipolar ? (0 - min) / (max - min || 1) : 0;
  const zeroAngle = START_ANGLE + zeroNorm * SWEEP;

  const modAngle =
    modulatedValue !== undefined
      ? START_ANGLE +
        Math.max(0, Math.min(1, (modulatedValue - min) / (max - min || 1))) * SWEEP
      : null;

  const accentColor =
    accent === 'cyan'
      ? '#00e5ff'
      : accent === 'copper'
      ? '#f2b75c'
      : '#ff5b1f';

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startVal: value };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.startY - e.clientY;
    const sensitivity = e.shiftKey ? 0.0012 : 0.0055;
    const delta = dy * sensitivity * (max - min);
    onChange(clampAndStep(dragRef.current.startVal + delta));
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (dragRef.current) {
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      dragRef.current = null;
      setDragging(false);
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    const inc = step ? step : (max - min) * (e.shiftKey ? 0.008 : 0.035);
    onChange(clampAndStep(value + dir * inc));
  };

  const handleDoubleClick = () => {
    if (defaultValue !== undefined) {
      onChange(defaultValue);
    }
  };

  const cx = size / 2;
  const cy = size / 2;
  const ringR = size * 0.42;
  const capR = size * 0.31;
  const pointerEnd = polarToCartesian(cx, cy, capR - 3, angle);
  const pointerStart = polarToCartesian(cx, cy, capR * 0.25, angle);

  const displayText = formatValue
    ? formatValue(value)
    : `${Math.round(norm * 100)}%`;

  return (
    <div
      className="knob-wrap"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onWheel={handleWheel}
      onDoubleClick={handleDoubleClick}
      title={`${label} (Drag vertically · Shift=Fine · Double-click=Reset)`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Track arc */}
        <path
          d={describeArc(cx, cy, ringR, START_ANGLE, END_ANGLE)}
          fill="none"
          stroke="#232938"
          strokeWidth={3}
          strokeLinecap="round"
        />
        {/* Value arc */}
        <path
          d={describeArc(cx, cy, ringR, bipolar ? zeroAngle : START_ANGLE, angle)}
          fill="none"
          stroke={accentColor}
          strokeWidth={3}
          strokeLinecap="round"
        />
        {/* Live LFO/Env modulation ghost arc */}
        {modAngle !== null && Math.abs(modAngle - angle) > 1.5 && (
          <path
            d={describeArc(cx, cy, ringR + 3.2, angle, modAngle)}
            fill="none"
            stroke="#00e5ff"
            strokeWidth={1.8}
            strokeLinecap="round"
            opacity={0.9}
          />
        )}
        {/* Encoder cap */}
        <circle
          cx={cx}
          cy={cy}
          r={capR}
          fill={dragging ? '#242a38' : '#181c26'}
          stroke={dragging ? accentColor : '#384156'}
          strokeWidth={1.4}
        />
        {/* Tactile indicator notch */}
        <line
          x1={pointerStart.x}
          y1={pointerStart.y}
          x2={pointerEnd.x}
          y2={pointerEnd.y}
          stroke={accentColor}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      </svg>
      <span className="knob-label">{label}</span>
      <span className="knob-val">{displayText}</span>
    </div>
  );
};
