'use client';

import { useEffect, useRef, useCallback } from 'react';

interface UseSimulationPlaybackProps {
  isPlaying: boolean;
  currentDate: string | null;
  currentHour: number;
  availableDates: string[];
  onTimeChange: (date: string, hour: number) => void;
  onPlayingChange: (playing: boolean) => void;
  playbackSpeed?: number; // milliseconds between hours
}

export const useSimulationPlayback = ({
  isPlaying,
  currentDate,
  currentHour,
  availableDates,
  onTimeChange,
  onPlayingChange,
  playbackSpeed = 1000,
}: UseSimulationPlaybackProps) => {
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  const getNextTime = useCallback(() => {
    if (!currentDate || availableDates.length === 0) return null;

    const currentDateIndex = availableDates.indexOf(currentDate);
    if (currentDateIndex === -1) return null;

    // If we're at hour 23, move to the next day
    if (currentHour >= 23) {
      if (currentDateIndex < availableDates.length - 1) {
        return {
          date: availableDates[currentDateIndex + 1],
          hour: 0,
        };
      }
      // We're at the end of the simulation
      return null;
    }

    // Move to the next hour
    return {
      date: currentDate,
      hour: currentHour + 1,
    };
  }, [currentDate, currentHour, availableDates]);

  const getPreviousTime = useCallback(() => {
    if (!currentDate || availableDates.length === 0) return null;

    const currentDateIndex = availableDates.indexOf(currentDate);
    if (currentDateIndex === -1) return null;

    // If we're at hour 0, move to the previous day
    if (currentHour <= 0) {
      if (currentDateIndex > 0) {
        return {
          date: availableDates[currentDateIndex - 1],
          hour: 23,
        };
      }
      // We're at the beginning of the simulation
      return null;
    }

    // Move to the previous hour
    return {
      date: currentDate,
      hour: currentHour - 1,
    };
  }, [currentDate, currentHour, availableDates]);

  const stepForward = useCallback(() => {
    const nextTime = getNextTime();
    if (nextTime) {
      onTimeChange(nextTime.date, nextTime.hour);
    } else {
      onPlayingChange(false);
    }
  }, [getNextTime, onTimeChange, onPlayingChange]);

  const stepBackward = useCallback(() => {
    const previousTime = getPreviousTime();
    if (previousTime) {
      onTimeChange(previousTime.date, previousTime.hour);
    }
  }, [getPreviousTime, onTimeChange]);

  const jumpToStart = useCallback(() => {
    if (availableDates.length > 0) {
      onTimeChange(availableDates[0], 0);
      onPlayingChange(false);
    }
  }, [availableDates, onTimeChange, onPlayingChange]);

  const jumpToEnd = useCallback(() => {
    if (availableDates.length > 0) {
      onTimeChange(availableDates[availableDates.length - 1], 23);
      onPlayingChange(false);
    }
  }, [availableDates, onTimeChange, onPlayingChange]);

  const togglePlayback = useCallback(() => {
    onPlayingChange(!isPlaying);
  }, [isPlaying, onPlayingChange]);

  // Handle automatic playback
  useEffect(() => {
    if (isPlaying) {
      intervalRef.current = setInterval(() => {
        const nextTime = getNextTime();
        if (nextTime) {
          onTimeChange(nextTime.date, nextTime.hour);
        } else {
          onPlayingChange(false);
        }
      }, playbackSpeed);
    } else if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [isPlaying, getNextTime, onTimeChange, onPlayingChange, playbackSpeed]);

  const canStepForward = getNextTime() !== null;
  const canStepBackward = getPreviousTime() !== null;

  return {
    stepForward,
    stepBackward,
    jumpToStart,
    jumpToEnd,
    togglePlayback,
    canStepForward,
    canStepBackward,
  };
};
