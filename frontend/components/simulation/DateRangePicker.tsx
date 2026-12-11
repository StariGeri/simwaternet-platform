'use client';

import { useState } from 'react';
import { format } from 'date-fns';
import { useIsDark } from '@/hooks/use-is-dark';
import { Calendar as CalendarIcon, Play } from 'lucide-react';
import { DateRange } from 'react-day-picker';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

interface DateRangePickerProps {
  onStartSimulation: (startDate: string, endDate: string, ageUpperBound?: number, randomAnomalies?: number) => void;
  disabled?: boolean;
}

export const DateRangePicker = ({ onStartSimulation, disabled = false }: DateRangePickerProps) => {
  const [date, setDate] = useState<DateRange | undefined>();
  const [error, setError] = useState<string>('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [ageUpperBound, setAgeUpperBound] = useState<number>(30);
  const [randomAnomalies, setRandomAnomalies] = useState<number>(0);

  // Theme-aware styles
  const isDark = useIsDark();
  const buttonBg = isDark ? 'bg-white/10' : 'bg-gray-100';
  const buttonBorder = isDark ? 'border-white/20' : 'border-gray-300';
  const buttonText = isDark ? 'text-white' : 'text-gray-900';
  const buttonTextMuted = isDark ? 'text-white/60' : 'text-gray-500';
  const buttonHover = isDark ? 'hover:bg-white/20 hover:text-white' : 'hover:bg-gray-200 hover:text-gray-900';
  const errorText = isDark ? 'text-red-400' : 'text-red-600';
  const helpText = isDark ? 'text-white/60' : 'text-gray-500';

  const validateDateRange = (dateRange: DateRange | undefined) => {
    if (!dateRange?.from || !dateRange?.to) {
      setError('Please select both start and end dates');
      return false;
    }

    // Check if dates are not too far apart (e.g., max 30 days)
    const diffTime = Math.abs(dateRange.to.getTime() - dateRange.from.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays > 30) {
      setError('Date range cannot exceed 30 days');
      return false;
    }

    setError('');
    return true;
  };

  const validateAgeUpperBound = () => {
    if (!Number.isFinite(ageUpperBound) || ageUpperBound < 1 || ageUpperBound > 120) {
      setError('Age upper bound must be between 1 and 120 years');
      return false;
    }
    return true;
  };

  const validateRandomAnomalies = () => {
    if (!Number.isFinite(randomAnomalies) || randomAnomalies < 0 || randomAnomalies > 1000) {
      setError('Random anomalies must be between 0 and 1000');
      return false;
    }
    return true;
  };

  const handleStartSimulation = () => {
    if (validateDateRange(date) && validateAgeUpperBound() && validateRandomAnomalies()) {
      // Use local timezone to avoid date shifting issues
      const startDate = format(date!.from!, 'yyyy-MM-dd');
      const endDate = format(date!.to!, 'yyyy-MM-dd');
      onStartSimulation(startDate, endDate, ageUpperBound, randomAnomalies);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Popover>
          <PopoverTrigger asChild>
            <Button
              id="date"
              variant="outline"
              disabled={disabled}
              className={cn(
                `w-full justify-start text-left font-normal ${buttonBg} ${buttonBorder} ${buttonText} ${buttonHover}`,
                !date && buttonTextMuted,
                error && (isDark ? "border-red-400" : "border-red-500")
              )}
            >
              <CalendarIcon className="mr-2 h-4 w-4" />
              {(() => {
                if (!date?.from) {
                  return <span>Pick a date range</span>;
                }
                if (date.to) {
                  return (
                    <>
                      {format(date.from, "LLL dd, y")} -{" "}
                      {format(date.to, "LLL dd, y")}
                    </>
                  );
                }
                return format(date.from, "LLL dd, y");
              })()}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="range"
              defaultMonth={date?.from}
              selected={date}
              onSelect={setDate}
              numberOfMonths={2}
            />
          </PopoverContent>
        </Popover>
        {error && (
          <p className={`text-sm ${errorText}`}>{error}</p>
        )}
      </div>

      <div className={`rounded-md border ${buttonBorder} ${buttonBg} p-3`}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setAdvancedOpen((prev) => !prev)}
          className={`w-full text-left text-sm font-medium ${buttonText} ${buttonHover} rounded`}
        >
          Advanced Options {advancedOpen ? '▲' : '▼'}
        </button>

        {advancedOpen && (
          <div className="mt-3 space-y-2">
            <label className={`block text-xs font-medium ${buttonText}`} htmlFor="age-upper-bound">
              Network age upper bound (years)
            </label>
            <input
              id="age-upper-bound"
              type="number"
              min={1}
              max={120}
              step={1}
              disabled={disabled}
              value={ageUpperBound}
              onChange={(e) => {
                setError('');
                setAgeUpperBound(Number(e.target.value));
              }}
              className={`w-full rounded-md border px-3 py-2 text-sm ${buttonBg} ${buttonBorder} ${buttonText}`}
            />
            <p className={`text-xs ${helpText}`}>
              A component ages are sampled with a beta-based distribution near this limit, with a small chance of farther values.
            </p>

            <label className={`block text-xs font-medium ${buttonText}`} htmlFor="random-anomalies">
              Random anomaly injections (interval total)
            </label>
            <input
              id="random-anomalies"
              type="number"
              min={0}
              max={1000}
              step={1}
              disabled={disabled}
              value={randomAnomalies}
              onChange={(e) => {
                setError('');
                setRandomAnomalies(Number(e.target.value));
              }}
              className={`w-full rounded-md border px-3 py-2 text-sm ${buttonBg} ${buttonBorder} ${buttonText}`}
            />
            <p className={`text-xs ${helpText}`}>
              Randomly triggers this many anomalies during the full selected interval, independent from wear-based indicators.
            </p>
          </div>
        )}
      </div>
      
      <Button
        onClick={handleStartSimulation}
        disabled={disabled || !date?.from || !date?.to}
        className="w-full bg-green-600 hover:bg-green-700 text-white"
      >
        <Play className="h-4 w-4 mr-2" />
        Start Simulation
      </Button>
      
      <p className={`text-xs ${helpText} text-center`}>
        Choose date range for simulation (max 30 days)
      </p>
    </div>
  );
};
