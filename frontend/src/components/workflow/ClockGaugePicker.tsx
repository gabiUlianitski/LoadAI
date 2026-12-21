import React, { useState, useEffect } from 'react';
import { Box, Typography, Button } from '@mui/material';
import { Add, Check } from '@mui/icons-material';

interface ClockGaugePickerProps {
  editingSlot: string | null;
  minuteOnly?: boolean;
  onAddTime: (val: string) => void;
  onUpdateTime: (oldSlot: string, newSlot: string) => void;
  onCancelEdit: () => void;
}

export const ClockGaugePicker: React.FC<ClockGaugePickerProps> = ({
  editingSlot,
  minuteOnly = false,
  onAddTime,
  onUpdateTime,
  onCancelEdit,
}) => {
  const [mode, setMode] = useState<'hour' | 'minute'>(minuteOnly ? 'minute' : 'hour');
  const [hour, setHour] = useState<number>(9);
  const [minute, setMinute] = useState<number>(0);

  useEffect(() => {
    setMode(minuteOnly ? 'minute' : 'hour');
  }, [minuteOnly]);

  useEffect(() => {
    if (!editingSlot) return;
    if (minuteOnly) {
      const m = Number(editingSlot.replace(':', ''));
      if (Number.isFinite(m)) setMinute(m);
      setMode('minute');
    } else {
      const [h, m] = editingSlot.split(':').map(Number);
      if (Number.isFinite(h)) setHour(h);
      if (Number.isFinite(m)) setMinute(m);
      setMode('hour');
    }
  }, [editingSlot, minuteOnly]);

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const size = 212;
  const cx = size / 2;
  const cy = size / 2;

  const activeMode = minuteOnly ? 'minute' : mode;
  const isInnerHour = activeMode === 'hour' && hour >= 12;
  const handRadius = activeMode === 'minute' ? 80 : isInnerHour ? 52 : 82;
  const angleDeg = activeMode === 'hour' ? (hour % 12) * 30 - 90 : minute * 6 - 90;
  const angleRad = (angleDeg * Math.PI) / 180;
  const hx = cx + handRadius * Math.cos(angleRad);
  const hy = cy + handRadius * Math.sin(angleRad);

  const handleDialClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - rect.left - cx;
    const dy = e.clientY - rect.top - cy;
    const dist = Math.hypot(dx, dy);
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;
    if (activeMode === 'hour') {
      const idx = Math.round(deg / 30) % 12;
      setHour(dist < 66 ? idx + 12 : idx);
      setMode('minute');
    } else {
      setMinute(Math.round(deg / 6) % 60);
    }
  };

  const currentVal = minuteOnly ? `:${pad2(minute)}` : `${pad2(hour)}:${pad2(minute)}`;
  const nextStep = () => { if (!minuteOnly) setMode('hour'); };

  return (
    <Box sx={{ p: 2, borderRadius: 2.5, bgcolor: '#17172b', border: '1px solid #323254', display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: 'center', gap: 2.5 }}>
      <svg width={size} height={size} onClick={handleDialClick} style={{ cursor: 'pointer', userSelect: 'none', flexShrink: 0 }}>
        <circle cx={cx} cy={cy} r={100} fill="#1f1f38" stroke="#36365c" strokeWidth="1.5" />
        <line x1={cx} y1={cy} x2={hx} y2={hy} stroke="#818cf8" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx={cx} cy={cy} r={4} fill="#a5b4fc" />
        <circle cx={hx} cy={hy} r={16} fill="rgba(99,102,241,0.35)" stroke="#818cf8" strokeWidth="1.5" />
        {activeMode === 'hour' ? (
          <>
            {Array.from({ length: 12 }, (_, i) => {
              const a = ((i * 30 - 90) * Math.PI) / 180;
              const sel = hour === i;
              return (
                <text key={i} x={cx + 82 * Math.cos(a)} y={cy + 82 * Math.sin(a)} textAnchor="middle" dominantBaseline="central" fill={sel ? '#ffffff' : '#cbd5e1'} fontSize="12" fontWeight={sel ? '700' : '500'} fontFamily="monospace">
                  {pad2(i)}
                </text>
              );
            })}
            {Array.from({ length: 12 }, (_, i) => {
              const val = i + 12;
              const a = ((i * 30 - 90) * Math.PI) / 180;
              const sel = hour === val;
              return (
                <text key={val} x={cx + 52 * Math.cos(a)} y={cy + 52 * Math.sin(a)} textAnchor="middle" dominantBaseline="central" fill={sel ? '#ffffff' : '#818cf8'} fontSize="10.5" fontWeight={sel ? '700' : '500'} fontFamily="monospace">
                  {val}
                </text>
              );
            })}
          </>
        ) : (
          Array.from({ length: 12 }, (_, i) => {
            const val = i * 5;
            const a = ((i * 30 - 90) * Math.PI) / 180;
            const sel = minute === val;
            return (
              <text key={val} x={cx + 80 * Math.cos(a)} y={cy + 80 * Math.sin(a)} textAnchor="middle" dominantBaseline="central" fill={sel ? '#ffffff' : '#cbd5e1'} fontSize="12" fontWeight={sel ? '700' : '500'} fontFamily="monospace">
                {pad2(val)}
              </text>
            );
          })
        )}
      </svg>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, flex: 1, width: '100%' }}>
        <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.6 }}>
          {minuteOnly
            ? (editingSlot ? `Editing ${editingSlot} - Click Minute (00-59)` : 'Click Minute on Dial (00-59)')
            : editingSlot
              ? `Editing ${editingSlot} - ${activeMode === 'hour' ? 'Click Hour (00-23)' : 'Click Minute (00-59)'}`
              : activeMode === 'hour' ? 'Step 1: Click Hour on Dial (00-23)' : 'Step 2: Click Minute on Dial (00-59)'}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {!minuteOnly ? (
            <>
              <Box onClick={() => setMode('hour')} sx={{ px: 2, py: 1, borderRadius: 2, cursor: 'pointer', fontFamily: 'monospace', fontSize: 24, fontWeight: 700, bgcolor: activeMode === 'hour' ? 'rgba(99,102,241,0.28)' : '#23233d', color: activeMode === 'hour' ? '#ffffff' : '#94a3b8', border: activeMode === 'hour' ? '1.5px solid #818cf8' : '1px solid #353558' }}>
                {pad2(hour)}
              </Box>
              <Typography sx={{ fontSize: 24, fontWeight: 700, color: '#64748b' }}>:</Typography>
              <Box onClick={() => setMode('minute')} sx={{ px: 2, py: 1, borderRadius: 2, cursor: 'pointer', fontFamily: 'monospace', fontSize: 24, fontWeight: 700, bgcolor: activeMode === 'minute' ? 'rgba(99,102,241,0.28)' : '#23233d', color: activeMode === 'minute' ? '#ffffff' : '#94a3b8', border: activeMode === 'minute' ? '1.5px solid #818cf8' : '1px solid #353558' }}>
                {pad2(minute)}
              </Box>
            </>
          ) : (
            <Box sx={{ px: 2.25, py: 1, borderRadius: 2, fontFamily: 'monospace', fontSize: 24, fontWeight: 700, bgcolor: 'rgba(99,102,241,0.28)', color: '#ffffff', border: '1.5px solid #818cf8' }}>
              :{pad2(minute)}
            </Box>
          )}
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {editingSlot ? (
            <>
              <Button variant="contained" startIcon={<Check />} onClick={() => { onUpdateTime(editingSlot, currentVal); nextStep(); }} sx={{ flex: 1, textTransform: 'none', fontWeight: 700, borderRadius: 2, bgcolor: '#10b981', '&:hover': { bgcolor: '#059669' } }}>
                Update {editingSlot} -&gt; {currentVal}
              </Button>
              <Button variant="outlined" startIcon={<Add />} onClick={() => { onAddTime(currentVal); onCancelEdit(); nextStep(); }} sx={{ textTransform: 'none', fontWeight: 600, borderRadius: 2, borderColor: '#6366f1', color: '#a5b4fc' }}>
                + Add New
              </Button>
            </>
          ) : (
            <Button fullWidth variant="contained" startIcon={<Add />} onClick={() => { onAddTime(currentVal); nextStep(); }} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2, bgcolor: '#6366f1', '&:hover': { bgcolor: '#4f46e5' } }}>
              Add {currentVal} to Schedule
            </Button>
          )}
        </Box>
      </Box>
    </Box>
  );
};
