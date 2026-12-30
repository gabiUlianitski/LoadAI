import React, { useState, useRef, useEffect } from 'react';
import { Paper, PaperProps } from '@mui/material';

export function DraggableDockablePaper({
  children,
  sx,
  ...props
}: PaperProps) {
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      setOffset({
        x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
        y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
      });
    };
    const onUp = () => { dragRef.current = null; };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, input, textarea, select, [role="button"], [role="combobox"], [role="tab"], a')) return;
    const paperRect = e.currentTarget.getBoundingClientRect();
    if (e.clientY - paperRect.top <= 72) {
      dragRef.current = { startX: e.clientX, startY: e.clientY, origX: offset.x, origY: offset.y };
    }
  };

  return (
    <Paper
      {...props}
      onMouseDown={handleMouseDown}
      sx={{
        ...sx,
        transform: offset.x || offset.y ? `translate(${offset.x}px, ${offset.y}px)` : undefined,
      }}
    >
      {children}
    </Paper>
  );
}
