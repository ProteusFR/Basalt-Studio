import { tr } from './ui';
import { useState } from 'react';
import { referencePaths } from './monitor-chart';
/** Original Monitor chart geometry, including the separate prefill line and sensor gaps. */
export function ReferenceSpark({ data, maximum, tone = 'var(--st-accent)', secondary, label, unit, timestamps }: {
    data: (number | null | undefined)[];
    maximum?: number;
    tone?: string;
    secondary?: {
        data: (number | null | undefined)[];
        label: string;
        tone: string;
    };
    label: string;
    unit: string;
    timestamps: number[];
}) {
    const [hover, setHover] = useState<number | null>(null);
    const primary = referencePaths(data, maximum), other = secondary ? referencePaths(secondary.data) : null;
    const empty = !data.some(value => typeof value === 'number' && Number.isFinite(value)) && !secondary?.data.some(value => typeof value === 'number' && Number.isFinite(value));
    const value = (values: (number | null | undefined)[]) => hover !== null && typeof values[hover] === 'number' && Number.isFinite(values[hover]) ? `${Math.round(values[hover]! * 10) / 10} ${unit}` : 'Unavailable';
    const ago = hover !== null && timestamps[hover] != null ? Math.max(0, Math.round(((timestamps.at(-1) ?? 0) - timestamps[hover]) / 1000)) : 0;
    const line = (paths: ReturnType<typeof referencePaths>['paths'], color: string) => paths.map((path, i) => <g key={i} style={{ color }}><path d={path.area} fill="currentColor" opacity=".12"/><path d={path.line} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/></g>);
    return <div className="spark monitor-spark" tabIndex={data.length > 1 ? 0 : undefined} role="group" aria-label={tr("{0}, last 60 seconds. Use arrow keys to inspect samples.", [label])} onMouseMove={event => {
            const rect = event.currentTarget.getBoundingClientRect();
            if (rect.width && data.length)
                setHover(Math.round(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * (data.length - 1)));
        }} onMouseLeave={() => setHover(null)} onFocus={() => setHover(data.length - 1)} onBlur={() => setHover(null)} onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
                return;
            event.preventDefault();
            setHover(current => event.key === 'Home' ? 0 : event.key === 'End' ? data.length - 1 : Math.max(0, Math.min(data.length - 1, (current ?? data.length - 1) + (event.key === 'ArrowLeft' ? -1 : 1))));
        }}>
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" role="img" aria-label={tr("{0}, last 60 seconds", [label])}>
 {tr(empty ? <path d="M0,28 L100,28" fill="none" stroke="var(--st-line)" strokeDasharray="3 3" strokeWidth="1" vectorEffect="non-scaling-stroke"/> : null)}
      {tr(line(primary.paths, tone))}{tr(other && secondary ? line(other.paths, secondary.tone) : null)}
      {tr(hover !== null && data.length > 1 ? <line x1={hover / (data.length - 1) * 100} x2={hover / (data.length - 1) * 100} y1="2" y2="32" stroke={tone} strokeWidth="1" opacity=".45" vectorEffect="non-scaling-stroke"/> : null)}
    </svg>
    {tr(hover !== null ? <span className="spark__readout num" role="status">{tr(secondary ? 'Decode: ' : '')}{tr(value(data))}{tr(secondary ? ` · ${secondary.label}: ${value(secondary.data)}` : '')}<span className="spark__ago"> · {tr(ago ? `${ago}s ago` : 'now')}</span></span> : null)}
  </div>;
}
