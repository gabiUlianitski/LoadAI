import React from 'react';
import { Box, Typography, Switch, FormControl, Select, MenuItem, Chip } from '@mui/material';

interface StartScheduleTabProps {
  config: Record<string, any>;
  setConfig: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  selectMenuProps: any;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_TO_CRON: Record<string, string> = {
  Sunday: '0', Monday: '1', Tuesday: '2', Wednesday: '3', Thursday: '4', Friday: '5', Saturday: '6',
};
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

export const StartScheduleTab: React.FC<StartScheduleTabProps> = ({ config, setConfig, selectMenuProps }) => {
  const enabled = Boolean(config.schedule_enabled);
  const freq: 'weekly' | 'daily' | 'hourly' = config.schedule_frequency || 'daily';
  const dayOfWeek: string = config.schedule_day_of_week || 'Monday';
  const hour: number = Number.isFinite(Number(config.schedule_hour)) ? Number(config.schedule_hour) : 9;
  const minute: number = Number.isFinite(Number(config.schedule_minute)) ? Number(config.schedule_minute) : 0;

  const computeCron = (f: string, d: string, h: number, m: number) => {
    if (f === 'hourly') return `${m} * * * *`;
    if (f === 'weekly') return `${m} ${h} * * ${DAY_TO_CRON[d] ?? '1'}`;
    return `${m} ${h} * * *`;
  };

  const updateSchedule = (patch: Record<string, any>) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      const f = next.schedule_frequency || 'daily';
      const d = next.schedule_day_of_week || 'Monday';
      const h = Number.isFinite(Number(next.schedule_hour)) ? Number(next.schedule_hour) : 9;
      const m = Number.isFinite(Number(next.schedule_minute)) ? Number(next.schedule_minute) : 0;
      next.schedule_cron = computeCron(f, d, h, m);
      return next;
    });
  };

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const selectSx = {
    bgcolor: '#2a2a42',
    color: '#ffffff',
    '& .MuiOutlinedInput-notchedOutline': { borderColor: '#4a4a6a' },
    '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#6366f1' },
    '& .MuiSelect-icon': { color: '#a0a0c0' },
  };

  const summaryText = !enabled
    ? 'Schedule is disabled - workflow runs on demand.'
    : freq === 'weekly'
      ? `Runs every ${dayOfWeek} at ${pad2(hour)}:${pad2(minute)}`
      : freq === 'daily'
        ? `Runs every day at ${pad2(hour)}:${pad2(minute)}`
        : `Runs every hour at minute :${pad2(minute)}`;

  return (
    <Box>
      <Box sx={{ mb: 3, p: 2, borderRadius: 2, bgcolor: '#252540', border: '1px solid #3a3a5a', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Box>
          <Typography sx={{ fontSize: 14, fontWeight: 600, color: '#ffffff' }}>Enable Scheduled Execution</Typography>
          <Typography sx={{ fontSize: 12, color: '#9090b0' }}>Automatically run this workflow on the configured schedule</Typography>
        </Box>
        <Switch
          checked={enabled}
          onChange={(e) => updateSchedule({ schedule_enabled: e.target.checked })}
          sx={{ '& .MuiSwitch-switchBase.Mui-checked': { color: '#8b5cf6' }, '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { backgroundColor: '#6366f1' } }}
        />
      </Box>

      <Box sx={{ opacity: enabled ? 1 : 0.55, pointerEvents: enabled ? 'auto' : 'none' }}>
        <Box sx={{ mb: 2.5 }}>
          <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Frequency</Typography>
          <FormControl fullWidth size="small">
            <Select value={freq} onChange={(e) => updateSchedule({ schedule_frequency: e.target.value })} sx={selectSx} MenuProps={selectMenuProps}>
              <MenuItem value="weekly">Weekly</MenuItem>
              <MenuItem value="daily">Daily</MenuItem>
              <MenuItem value="hourly">Hourly</MenuItem>
            </Select>
          </FormControl>
        </Box>

        {freq === 'weekly' && (
          <Box sx={{ mb: 2.5 }}>
            <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Day of Week</Typography>
            <FormControl fullWidth size="small">
              <Select value={dayOfWeek} onChange={(e) => updateSchedule({ schedule_day_of_week: e.target.value })} sx={selectSx} MenuProps={selectMenuProps}>
                {DAYS.map((d) => <MenuItem key={d} value={d}>{d}</MenuItem>)}
              </Select>
            </FormControl>
          </Box>
        )}

        {(freq === 'weekly' || freq === 'daily') && (
          <Box sx={{ mb: 2.5 }}>
            <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Hour of Day</Typography>
            <FormControl fullWidth size="small">
              <Select value={hour} onChange={(e) => updateSchedule({ schedule_hour: Number(e.target.value) })} sx={selectSx} MenuProps={selectMenuProps}>
                {Array.from({ length: 24 }, (_, h) => <MenuItem key={h} value={h}>{`${pad2(h)}:00`}</MenuItem>)}
              </Select>
            </FormControl>
          </Box>
        )}

        <Box sx={{ mb: 2.5 }}>
          <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
            {freq === 'hourly' ? 'When in That Hour (Minute)' : 'Minute'}
          </Typography>
          <FormControl fullWidth size="small">
            <Select value={minute} onChange={(e) => updateSchedule({ schedule_minute: Number(e.target.value) })} sx={selectSx} MenuProps={selectMenuProps}>
              {MINUTES.map((m) => <MenuItem key={m} value={m}>{`:${pad2(m)}`}</MenuItem>)}
            </Select>
          </FormControl>
        </Box>
      </Box>

      <Box sx={{ mt: 2, p: 1.75, borderRadius: 2, bgcolor: '#171728', border: '1px solid #323252', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography sx={{ fontSize: 12.5, color: enabled ? '#a5b4fc' : '#8080a0', fontWeight: 500 }}>{summaryText}</Typography>
        <Chip label={computeCron(freq, dayOfWeek, hour, minute)} size="small" sx={{ bgcolor: '#2a2a42', color: '#22c55e', fontFamily: 'monospace', fontSize: 11 }} />
      </Box>
    </Box>
  );
};

