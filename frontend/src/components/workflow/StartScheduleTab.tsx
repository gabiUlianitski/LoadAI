import React, { useState } from 'react';
import { Box, Typography, Switch, Chip, Button } from '@mui/material';
import { Bolt, AccessTime, CalendarToday, DateRange, Schedule } from '@mui/icons-material';
import { ClockGaugePicker } from './ClockGaugePicker';

interface StartScheduleTabProps {
  config: Record<string, any>;
  setConfig: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  selectMenuProps?: any;
}

const DAYS = [
  { key: 'Sunday', short: 'Sun', cron: '0' },
  { key: 'Monday', short: 'Mon', cron: '1' },
  { key: 'Tuesday', short: 'Tue', cron: '2' },
  { key: 'Wednesday', short: 'Wed', cron: '3' },
  { key: 'Thursday', short: 'Thu', cron: '4' },
  { key: 'Friday', short: 'Fri', cron: '5' },
  { key: 'Saturday', short: 'Sat', cron: '6' },
];
const FREQ_OPTIONS: Array<{ id: 'minutely' | 'hourly' | 'daily' | 'weekly'; label: string; sub: string; Icon: React.ElementType }> = [
  { id: 'minutely', label: 'Every Minute', sub: '60s interval', Icon: Bolt },
  { id: 'hourly', label: 'Every Hour', sub: 'Multi :MM', Icon: AccessTime },
  { id: 'daily', label: 'Daily', sub: 'Multi HH:MM', Icon: CalendarToday },
  { id: 'weekly', label: 'Weekly', sub: 'Multi day/time', Icon: DateRange },
];

export const StartScheduleTab: React.FC<StartScheduleTabProps> = ({ config, setConfig }) => {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const enabled = Boolean(config.schedule_enabled);
  const freq: 'weekly' | 'daily' | 'hourly' | 'minutely' = config.schedule_frequency || 'daily';
  const defH = Number.isFinite(Number(config.schedule_hour)) ? Number(config.schedule_hour) : 9;
  const defM = Number.isFinite(Number(config.schedule_minute)) ? Number(config.schedule_minute) : 0;

  const days: string[] = Array.isArray(config.schedule_days) && config.schedule_days.length > 0
    ? config.schedule_days : [config.schedule_day_of_week || 'Monday'];
  const minutes: number[] = Array.isArray(config.schedule_minutes) && config.schedule_minutes.length > 0
    ? config.schedule_minutes : [defM];
  const times: string[] = Array.isArray(config.schedule_times) && config.schedule_times.length > 0
    ? config.schedule_times : [`${pad2(defH)}:${pad2(defM)}`];

  const [editingSlot, setEditingSlot] = useState<string | null>(times[0] || null);
  const [editingMinSlot, setEditingMinSlot] = useState<string | null>(minutes[0] !== undefined ? `:${pad2(minutes[0])}` : null);

  const computeSummaryCron = (f: string, dList: string[], mList: number[], tList: string[]) => {
    if (f === 'minutely') return '* * * * *';
    if (f === 'hourly') return `${[...mList].sort((a, b) => a - b).join(',')} * * * *`;
    if (f === 'weekly') {
      const dCron = dList.map((d) => DAYS.find((x) => x.key === d)?.cron ?? '1').join(',');
      return tList.length === 1 ? `${Number(tList[0].split(':')[1])} ${Number(tList[0].split(':')[0])} * * ${dCron}` : `${tList.length} slots * * ${dCron}`;
    }
    return tList.length === 1 ? `${Number(tList[0].split(':')[1])} ${Number(tList[0].split(':')[0])} * * *` : `${tList.length} daily slots`;
  };

  const updateSchedule = (patch: Record<string, any>) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      const f = next.schedule_frequency || 'daily';
      const dList: string[] = next.schedule_days || days;
      const mList: number[] = next.schedule_minutes || minutes;
      const tList: string[] = next.schedule_times || times;
      next.schedule_days = dList;
      next.schedule_day_of_week = dList[0] || 'Monday';
      next.schedule_minutes = mList;
      next.schedule_times = tList;
      const [fh, fm] = (tList[0] || '09:00').split(':').map(Number);
      next.schedule_hour = Number.isFinite(fh) ? fh : 9;
      next.schedule_minute = f === 'hourly' ? (mList[0] ?? 0) : (Number.isFinite(fm) ? fm : 0);
      next.schedule_cron = computeSummaryCron(f, dList, mList, tList);
      return next;
    });
  };

  const toggleDay = (dayKey: string) => {
    const exists = days.includes(dayKey);
    if (exists && days.length === 1) return;
    const next = exists ? days.filter((d) => d !== dayKey) : [...days, dayKey];
    updateSchedule({ schedule_days: next });
  };

  const toggleMinute = (m: number) => {
    const exists = minutes.includes(m);
    if (exists && minutes.length === 1) return;
    const next = (exists ? minutes.filter((x) => x !== m) : [...minutes, m]).sort((a, b) => a - b);
    updateSchedule({ schedule_minutes: next });
  };

  const removeTimeSlot = (slot: string) => {
    if (times.length === 1) return;
    updateSchedule({ schedule_times: times.filter((t) => t !== slot) });
  };

  const summaryText = !enabled
    ? 'Paused - workflow runs manually or via API/webhook only'
    : freq === 'minutely' ? 'Runs every minute on the :00 second mark'
    : freq === 'hourly' ? `Runs every hour at ${minutes.map((m) => `:${pad2(m)}`).join(', ')}`
    : freq === 'weekly' ? `Runs ${days.map((d) => d.slice(0, 3)).join(', ')} at ${times.join(', ')}`
    : `Runs daily at ${times.join(', ')}`;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
      <Box sx={{ p: 2, borderRadius: 2.5, background: enabled ? 'linear-gradient(135deg, rgba(99,102,241,0.18) 0%, rgba(139,92,246,0.10) 100%)' : '#1e1e34', border: enabled ? '1px solid rgba(129,140,248,0.45)' : '1px solid #323250', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box sx={{ width: 38, height: 38, borderRadius: 2, bgcolor: enabled ? 'rgba(99,102,241,0.25)' : '#282844', border: '1px solid rgba(129,140,248,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: enabled ? '#a5b4fc' : '#64748b' }}>
            <Schedule fontSize="small" />
          </Box>
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography sx={{ fontSize: 14, fontWeight: 700, color: '#f8fafc' }}>Scheduled Trigger</Typography>
              <Chip label={enabled ? 'ACTIVE' : 'OFF'} size="small" sx={{ height: 18, fontSize: 10, fontWeight: 700, bgcolor: enabled ? 'rgba(34,197,94,0.18)' : 'rgba(148,163,184,0.14)', color: enabled ? '#4ade80' : '#94a3b8' }} />
            </Box>
            <Typography sx={{ fontSize: 12, color: '#94a3b8', mt: 0.2 }}>Supports multiple exact run times, days, and minute intervals</Typography>
          </Box>
        </Box>
        <Switch checked={enabled} onChange={(e) => updateSchedule({ schedule_enabled: e.target.checked })} sx={{ '& .MuiSwitch-switchBase.Mui-checked': { color: '#a5b4fc' }, '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { backgroundColor: '#6366f1' } }} />
      </Box>

      <Box sx={{ opacity: enabled ? 1 : 0.45, pointerEvents: enabled ? 'auto' : 'none', transition: 'opacity 0.2s' }}>
        <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.6, mb: 1 }}>Cadence</Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1.25 }}>
          {FREQ_OPTIONS.map(({ id, label, sub, Icon }) => {
            const active = freq === id;
            return (
              <Box key={id} onClick={() => updateSchedule({ schedule_frequency: id })} sx={{ p: 1.5, borderRadius: 2, cursor: 'pointer', bgcolor: active ? 'rgba(99,102,241,0.2)' : '#1d1d33', border: active ? '1.5px solid #818cf8' : '1px solid #30304d', '&:hover': { borderColor: active ? '#818cf8' : '#52527a' } }}>
                <Icon sx={{ fontSize: 18, color: active ? '#a5b4fc' : '#64748b', mb: 0.75 }} />
                <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: active ? '#ffffff' : '#cbd5e1', lineHeight: 1.2 }}>{label}</Typography>
                <Typography sx={{ fontSize: 11, color: active ? '#a5b4fc' : '#64748b', mt: 0.35 }}>{sub}</Typography>
              </Box>
            );
          })}
        </Box>

        {freq === 'weekly' && (
          <Box sx={{ mt: 2.25 }}>
            <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.6, mb: 1 }}>Days of Week (Multi-Select)</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 0.75 }}>
              {DAYS.map((d) => {
                const active = days.includes(d.key);
                return (
                  <Box key={d.key} onClick={() => toggleDay(d.key)} sx={{ py: 1, textAlign: 'center', borderRadius: 1.75, cursor: 'pointer', fontSize: 12, fontWeight: 700, bgcolor: active ? '#6366f1' : '#1d1d33', color: active ? '#ffffff' : '#94a3b8', border: active ? '1px solid #a5b4fc' : '1px solid #30304d', '&:hover': { borderColor: '#818cf8', color: '#ffffff' } }}>
                    {d.short}
                  </Box>
                );
              })}
            </Box>
          </Box>
        )}

        {(freq === 'daily' || freq === 'weekly') && (
          <Box sx={{ mt: 2.25 }}>
            <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.6, mb: 1 }}>Run Times (Click a time to edit, or add more)</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 1.25 }}>
              {times.map((t) => {
                const isEditing = editingSlot === t;
                return (
                  <Chip
                    key={t}
                    label={t}
                    onClick={() => setEditingSlot(isEditing ? null : t)}
                    onDelete={times.length > 1 ? () => { if (editingSlot === t) setEditingSlot(null); removeTimeSlot(t); } : undefined}
                    sx={{
                      cursor: 'pointer',
                      bgcolor: isEditing ? '#6366f1' : 'rgba(99,102,241,0.22)',
                      border: isEditing ? '1.5px solid #ffffff' : '1px solid #818cf8',
                      color: '#ffffff',
                      fontFamily: 'monospace',
                      fontWeight: 700,
                      '& .MuiChip-deleteIcon': { color: '#c7d2fe', '&:hover': { color: '#ffffff' } },
                    }}
                  />
                );
              })}
            </Box>
            <ClockGaugePicker
              editingSlot={editingSlot}
              onCancelEdit={() => setEditingSlot(null)}
              onAddTime={(hhmm) => {
                if (!times.includes(hhmm)) {
                  updateSchedule({ schedule_times: [...times, hhmm].sort() });
                }
              }}
              onUpdateTime={(oldSlot, newSlot) => {
                const replaced = Array.from(new Set(times.map((x) => (x === oldSlot ? newSlot : x)))).sort();
                updateSchedule({ schedule_times: replaced });
                setEditingSlot(newSlot);
              }}
            />
          </Box>
        )}

        {freq === 'hourly' && (
          <Box sx={{ mt: 2.25 }}>
            <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.6, mb: 1 }}>Minutes Past the Hour (Click a minute to edit, or add more)</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 1.25 }}>
              {minutes.map((m) => {
                const label = `:${pad2(m)}`;
                const isEditing = editingMinSlot === label;
                return (
                  <Chip
                    key={m}
                    label={label}
                    onClick={() => setEditingMinSlot(isEditing ? null : label)}
                    onDelete={minutes.length > 1 ? () => { if (editingMinSlot === label) setEditingMinSlot(null); toggleMinute(m); } : undefined}
                    sx={{
                      cursor: 'pointer',
                      bgcolor: isEditing ? '#6366f1' : 'rgba(99,102,241,0.22)',
                      border: isEditing ? '1.5px solid #ffffff' : '1px solid #818cf8',
                      color: '#ffffff',
                      fontFamily: 'monospace',
                      fontWeight: 700,
                      '& .MuiChip-deleteIcon': { color: '#c7d2fe', '&:hover': { color: '#ffffff' } },
                    }}
                  />
                );
              })}
            </Box>
            <ClockGaugePicker
              minuteOnly
              editingSlot={editingMinSlot}
              onCancelEdit={() => setEditingMinSlot(null)}
              onAddTime={(val) => {
                const m = Number(val.replace(':', ''));
                if (Number.isFinite(m) && !minutes.includes(m)) {
                  updateSchedule({ schedule_minutes: [...minutes, m].sort((a, b) => a - b) });
                }
              }}
              onUpdateTime={(oldSlot, newSlot) => {
                const oldM = Number(oldSlot.replace(':', ''));
                const newM = Number(newSlot.replace(':', ''));
                const replaced = Array.from(new Set(minutes.map((x) => (x === oldM ? newM : x)))).sort((a, b) => a - b);
                updateSchedule({ schedule_minutes: replaced });
                setEditingMinSlot(newSlot);
              }}
            />
          </Box>
        )}
      </Box>

      <Box sx={{ p: 1.75, borderRadius: 2, bgcolor: '#141426', border: '1px solid #2e2e4c', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
        <Typography sx={{ fontSize: 12.5, color: enabled ? '#c7d2fe' : '#64748b', fontWeight: 600 }}>{summaryText}</Typography>
        <Chip label={computeSummaryCron(freq, days, minutes, times)} size="small" sx={{ bgcolor: '#1e1e36', border: '1px solid #38385c', color: '#4ade80', fontFamily: 'monospace', fontWeight: 700, fontSize: 11.5 }} />
      </Box>
    </Box>
  );
};
