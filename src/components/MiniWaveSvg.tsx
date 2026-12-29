import React, { useMemo } from 'react';

interface MiniWaveSvgProps {
  samples: Float32Array;
  color?: string;
  height?: number;
  className?: string;
}

export const MiniWaveSvg: React.FC<MiniWaveSvgProps> = ({
  samples,
  color = '#00e5ff',
  height = 26,
  className = 'slot-wave-svg',
}) => {
  const path = useMemo(() => {
    const pts = 64;
    const w = 100;
    const mid = height / 2;
    const amp = height * 0.4;
    const step = Math.max(1, Math.floor(samples.length / pts));
    const coords: string[] = [];
    for (let i = 0; i < pts; i++) {
      const idx = Math.min(samples.length - 1, i * step);
      const x = ((i / (pts - 1)) * w).toFixed(1);
      const y = (mid - samples[idx] * amp).toFixed(1);
      coords.push(`${i === 0 ? 'M' : 'L'}${x},${y}`);
    }
    return coords.join(' ');
  }, [samples, height]);

  return (
    <svg
      className={className}
      viewBox={`0 0 100 ${height}`}
      preserveAspectRatio="none"
    >
      <line
        x1="0"
        y1={height / 2}
        x2="100"
        y2={height / 2}
        stroke="rgba(255,255,255,0.08)"
        strokeWidth="0.6"
      />
      <path d={path} fill="none" stroke={color} strokeWidth="1.5" />
    </svg>
  );
};
