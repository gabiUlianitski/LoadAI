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
      const nextH = dist < 66 ? idx + 12 : idx;
      setHour(nextH);
      setMode('minute');
      if (editingSlot) {
        onUpdateTime(editingSlot, `${pad2(nextH)}:${pad2(minute)}`);
      }
    } else {
      const nextM = Math.round(deg / 6) % 60;
      setMinute(nextM);
      if (editingSlot) {
        const nextVal = minuteOnly ? `:${pad2(nextM)}` : `${pad2(hour)}:${pad2(nextM)}`;
        onUpdateTime(editingSlot, nextVal);
      }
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
              <Box
                component="input"
                type="number"
                min={0}
                max={23}
                aria-label="Hour"
                value={pad2(hour)}
                onFocus={(e) => { setMode('hour'); e.currentTarget.select(); }}
                onChange={(e) => {
                  const raw = e.target.value.replace(/\D/g, '').slice(-2);
                  const nextH = Math.max(0, Math.min(23, Number(raw || 0)));
                  setHour(nextH);
                  if (editingSlot) {
                    onUpdateTime(editingSlot, `${pad2(nextH)}:${pad2(minute)}`);
                  }
                }}
                sx={{
                  width: 74, textAlign: 'center', px: 1.5, py: 1, borderRadius: 2, outline: 'none',
                  fontFamily: 'monospace', fontSize: 24, fontWeight: 700,
                  bgcolor: activeMode === 'hour' ? 'rgba(99,102,241,0.28)' : '#23233d',
                  color: activeMode === 'hour' ? '#ffffff' : '#cbd5e1',
                  border: activeMode === 'hour' ? '1.5px solid #818cf8' : '1px solid #353558',
                  '&:focus': { borderColor: '#a5b4fc', boxShadow: '0 0 0 2px rgba(129,140,248,0.35)' },
                  '&::-webkit-outer-spin-button, &::-webkit-inner-spin-button': { WebkitAppearance: 'none', margin: 0 },
                }}
              />
              <Typography sx={{ fontSize: 24, fontWeight: 700, color: '#64748b' }}>:</Typography>
              <Box
                component="input"
                type="number"
                min={0}
                max={59}
                aria-label="Minute"
                value={pad2(minute)}
                onFocus={(e) => { setMode('minute'); e.currentTarget.select(); }}
                onChange={(e) => {
                  const raw = e.target.value.replace(/\D/g, '').slice(-2);
                  const nextM = Math.max(0, Math.min(59, Number(raw || 0)));
                  setMinute(nextM);
                  if (editingSlot) {
                    onUpdateTime(editingSlot, `${pad2(hour)}:${pad2(nextM)}`);
                  }
                }}
                sx={{
                  width: 74, textAlign: 'center', px: 1.5, py: 1, borderRadius: 2, outline: 'none',
                  fontFamily: 'monospace', fontSize: 24, fontWeight: 700,
                  bgcolor: activeMode === 'minute' ? 'rgba(99,102,241,0.28)' : '#23233d',
                  color: activeMode === 'minute' ? '#ffffff' : '#cbd5e1',
                  border: activeMode === 'minute' ? '1.5px solid #818cf8' : '1px solid #353558',
                  '&:focus': { borderColor: '#a5b4fc', boxShadow: '0 0 0 2px rgba(129,140,248,0.35)' },
                  '&::-webkit-outer-spin-button, &::-webkit-inner-spin-button': { WebkitAppearance: 'none', margin: 0 },
                }}
              />
            </>
          ) : (
            <Box sx={{ display: 'inline-flex', alignItems: 'center', px: 1.75, py: 0.75, borderRadius: 2, bgcolor: 'rgba(99,102,241,0.28)', border: '1.5px solid #818cf8', '&:focus-within': { borderColor: '#a5b4fc', boxShadow: '0 0 0 2px rgba(129,140,248,0.35)' } }}>
              <Typography sx={{ fontFamily: 'monospace', fontSize: 24, fontWeight: 700, color: '#a5b4fc', mr: 0.25 }}>:</Typography>
              <Box
                component="input"
                type="number"
                min={0}
                max={59}
                aria-label="Minute"
                value={pad2(minute)}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const raw = e.target.value.replace(/\D/g, '').slice(-2);
                  const nextM = Math.max(0, Math.min(59, Number(raw || 0)));
                  setMinute(nextM);
                  if (editingSlot) {
                    onUpdateTime(editingSlot, `:${pad2(nextM)}`);
                  }
                }}
                sx={{
                  width: 46, textAlign: 'left', border: 'none', outline: 'none', background: 'transparent',
                  fontFamily: 'monospace', fontSize: 24, fontWeight: 700, color: '#ffffff',
                  '&::-webkit-outer-spin-button, &::-webkit-inner-spin-button': { WebkitAppearance: 'none', margin: 0 },
                }}
              />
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
