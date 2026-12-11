'use client';

import { useIsDark } from '@/hooks/use-is-dark';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { 
  Play, 
  Pause, 
  SkipBack, 
  SkipForward, 
  FastForward, 
  Rewind,
  Clock
} from 'lucide-react';

interface SimulationControlsProps {
  isPlaying: boolean;
  currentDate: string | null;
  currentHour: number;
  availableDates: string[];
  onTimeChange: (date: string, hour: number) => void;
  onPlayingChange: (playing: boolean) => void;
  onStepForward: () => void;
  onStepBackward: () => void;
  onJumpToStart: () => void;
  onJumpToEnd: () => void;
  canStepForward: boolean;
  canStepBackward: boolean;
  disabled?: boolean;
}

export const SimulationControls = ({
  isPlaying,
  currentDate,
  currentHour,
  availableDates,
  onTimeChange,
  onPlayingChange,
  onStepForward,
  onStepBackward,
  onJumpToStart,
  onJumpToEnd,
  canStepForward,
  canStepBackward,
  disabled = false,
}: SimulationControlsProps) => {
  
  // Theme-aware styles
  const isDark = useIsDark();
  const textPrimary = isDark ? 'text-white' : 'text-gray-900';
  const textSecondary = isDark ? 'text-white/80' : 'text-gray-600';
  const textMuted = isDark ? 'text-white/60' : 'text-gray-500';
  const controlBg = isDark ? 'bg-white/10' : 'bg-black/10';
  const controlBorder = isDark ? 'border-white/20' : 'border-black/20';
  const controlHover = isDark ? 'hover:bg-white/20' : 'hover:bg-black/20';

  const formatDate = (date: string) => {
    // A run date is a calendar day. Parsed as local midnight, so it is not
    // shifted to the previous day west of UTC.
    return new Date(`${date}T00:00:00`).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const formatTime = (hour: number) => {
    return `${hour.toString().padStart(2, '0')}:00`;
  };

  const handleDateChange = (date: string) => {
    onTimeChange(date, currentHour);
  };

  const handleHourChange = (hour: number[]) => {
    if (currentDate) {
      onTimeChange(currentDate, hour[0]);
    }
  };

  const togglePlayback = () => {
    onPlayingChange(!isPlaying);
  };

  if (!currentDate || availableDates.length === 0) {
    return (
      <div className={`flex items-center justify-center p-4 ${textMuted}`}>
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4" />
          <span>No simulation data available</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-6 p-4">
      {/* Date Selection */}
      <div className="flex items-center gap-3">
        <label htmlFor="date-select" className={`text-sm font-medium ${textSecondary} min-w-[40px]`}>Date:</label>
        <Select
          value={currentDate}
          onValueChange={handleDateChange}
          disabled={disabled}
        >
          <SelectTrigger id="date-select" className={`w-40 ${controlBg} ${controlBorder} ${textPrimary}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {availableDates.map((date) => (
              <SelectItem key={date} value={date}>
                {formatDate(date)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Hour Slider */}
      <div className="flex items-center gap-3 min-w-[300px]">
        <span className={`text-sm font-medium ${textSecondary} min-w-[40px]`}>Hour:</span>
        <div className="flex-1 space-y-1">
          <Slider
            value={[currentHour]}
            onValueChange={handleHourChange}
            max={23}
            min={0}
            step={1}
            disabled={disabled}
            className="w-full"
          />
          <div className={`flex justify-between text-xs ${textMuted}`}>
            <span>00:00</span>
            <span className={`${textPrimary} font-medium`}>{formatTime(currentHour)}</span>
            <span>23:00</span>
          </div>
        </div>
      </div>

      {/* Playback Controls */}
      <div className="flex items-center gap-1">
        <Button
          variant="outline"
          size="sm"
          onClick={onJumpToStart}
          aria-label="Jump to start"
          disabled={disabled || !canStepBackward}
          className={`${controlBg} ${controlBorder} ${textPrimary} ${controlHover}`}
        >
          <Rewind className="h-4 w-4" />
        </Button>

        <Button
          variant="outline"
          size="sm"
          onClick={onStepBackward}
          aria-label="Previous hour"
          disabled={disabled || !canStepBackward}
          className={`${controlBg} ${controlBorder} ${textPrimary} ${controlHover}`}
        >
          <SkipBack className="h-4 w-4" />
        </Button>

        <Button
          onClick={togglePlayback}
          aria-label={isPlaying ? "Pause" : "Play"}
          disabled={disabled}
          size="sm"
          className={`bg-blue-600 hover:bg-blue-700 ${textPrimary} px-4`}
        >
          {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </Button>

        <Button
          variant="outline"
          size="sm"
          onClick={onStepForward}
          aria-label="Next hour"
          disabled={disabled || !canStepForward}
          className={`${controlBg} ${controlBorder} ${textPrimary} ${controlHover}`}
        >
          <SkipForward className="h-4 w-4" />
        </Button>

        <Button
          variant="outline"
          size="sm"
          onClick={onJumpToEnd}
          aria-label="Jump to end"
          disabled={disabled || !canStepForward}
          className={`${controlBg} ${controlBorder} ${textPrimary} ${controlHover}`}
        >
          <FastForward className="h-4 w-4" />
        </Button>
      </div>

      {/* Current Time Display */}
      <div className={`text-sm ${textSecondary} min-w-[120px]`}>
        <div className="font-medium">{formatDate(currentDate)}</div>
        <div className={`text-xs ${textMuted}`}>{formatTime(currentHour)}</div>
      </div>
    </div>
  );
};
