import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { LayoutChangeEvent, View } from 'react-native';
import { Easing, useSharedValue, withSpring } from 'react-native-reanimated';
import type { Section, SectionFullData } from './types';

export const springConfig = {
  stiffness: 1000,
  damping: 500,
  mass: 3,
  overshootClamping: true,
  restDisplacementThreshold: 0.01,
  restSpeedThreshold: 0.01,
};

export const timingConfig = {
  duration: 400,
  easing: Easing.bezier(0.25, 0.1, 0.25, 1),
};

export const findNearestActiveSection = <T extends { index: number }>(
  sections: T[],
  activeIndex: number
) => {
  const reversedSections = [...sections].reverse();
  const currentSection = reversedSections.find(
    (section) => activeIndex >= section.index
  );
  return currentSection!;
};

export type ComponentSize = {
  height: number;
  width: number;
  x: number;
  y: number;
  pageX?: number;
  pageY?: number;
};

export const useComponentSize = (ref?: React.RefObject<View>) => {
  const [size, setSize] = useState<ComponentSize | null>(null);

  const onLayout = useCallback(
    (event: LayoutChangeEvent) => {
      if (ref?.current) {
        ref.current.measure(
          (
            x: number,
            y: number,
            width: number,
            height: number,
            pageX: number,
            pageY: number
          ) => {
            setSize({ x, y, width, height, pageX, pageY });
          }
        );
        return;
      }
      const { width, height, x, y } = event.nativeEvent.layout;
      setSize({ width, height, x, y });
    },
    [ref]
  );

  return { size, onLayout };
};

/**
 * Calls `onExpire` once `delay` ms pass without another `extend`. Apps extend
 * on every scroll frame, so extending only moves the deadline: the running
 * timer stays, and when it fires before the deadline it waits for the time
 * left.
 */
const useDeadlineTimer = (onExpire: () => void) => {
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;
  const timer = useRef<NodeJS.Timeout | null>(null);
  const firesAt = useRef(0);
  const deadline = useRef(0);

  const clear = useCallback(() => {
    if (timer.current != null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const arm = useCallback((delay: number) => {
    firesAt.current = Date.now() + delay;
    timer.current = setTimeout(() => {
      timer.current = null;
      const timeLeft = deadline.current - Date.now();
      if (timeLeft > 0) {
        arm(timeLeft);
      } else {
        onExpireRef.current();
      }
    }, delay);
  }, []);

  const extend = useCallback(
    (delay: number) => {
      deadline.current = Date.now() + delay;
      // A running timer that fires after the new deadline (a shorter delay
      // than before) is replaced.
      if (timer.current != null && firesAt.current <= deadline.current) {
        return;
      }
      clear();
      arm(delay);
    },
    [arm, clear]
  );

  // A screen can close while the timer runs.
  useEffect(() => clear, [clear]);

  return { extend, clear };
};

export const useHideFlatBar = ({
  hideFastScrollIndicatorTimeout = 1000,
  barWidth,
}: {
  hideFastScrollIndicatorTimeout?: number;
  barWidth: number;
}) => {
  const translateFastScrollBarX = useSharedValue(
    hideFastScrollIndicatorTimeout === 0 ? 0 : -barWidth
  );
  const [visible, setVisible] = useState(false);
  const visibleRef = useRef(false);
  const lockedStatus = useRef<boolean>(false);
  const { extend: extendHideTimer, clear: clearTimeoutFastScrollBar } =
    useDeadlineTimer(() => {
      translateFastScrollBarX.value = withSpring(-barWidth, springConfig);
      setVisible(false);
      visibleRef.current = false;
    });

  const scheduleHideFastScrollbar = useCallback(() => {
    if (hideFastScrollIndicatorTimeout === 0 || lockedStatus.current === true) {
      // we dont hide the scroll indicator when the value is zero
      clearTimeoutFastScrollBar();
      return;
    }
    extendHideTimer(hideFastScrollIndicatorTimeout);
  }, [
    clearTimeoutFastScrollBar,
    extendHideTimer,
    hideFastScrollIndicatorTimeout,
  ]);

  const showFastScrollBar = useCallback(() => {
    scheduleHideFastScrollbar();
    if (visibleRef.current) {
      // already visible
      return;
    }
    translateFastScrollBarX.value = withSpring(0, springConfig);
    setVisible(true);
    visibleRef.current = true;
  }, [scheduleHideFastScrollbar, translateFastScrollBarX]);

  const lockScrollBarVisibility = useCallback(
    (_visible: boolean) => {
      lockedStatus.current = _visible;
      if (_visible) {
        showFastScrollBar();
      } else {
        scheduleHideFastScrollbar();
      }
    },
    [scheduleHideFastScrollbar, showFastScrollBar]
  );

  useEffect(() => {
    // dealing with prop change. if timeout is 0 means we should always show the fast scroll indicator
    if (hideFastScrollIndicatorTimeout === 0) {
      showFastScrollBar();
    } else {
      scheduleHideFastScrollbar();
    }
  }, [
    hideFastScrollIndicatorTimeout,
    scheduleHideFastScrollbar,
    showFastScrollBar,
  ]);

  return {
    translateFastScrollBarX,
    clearTimeoutFastScrollBar,
    scheduleHideFastScrollbar,
    showFastScrollBar,
    visible,
    lockScrollBarVisibility,
  };
};

export const useTimer = ({
  callbackTimeout,
  callbackSchedule,
  timeout = 1000,
}: {
  callbackTimeout: () => void;
  callbackSchedule: () => void;
  timeout?: number;
}) => {
  const { extend, clear: clearTimer } = useDeadlineTimer(callbackTimeout);

  const scheduleTimer = useCallback(() => {
    if (timeout === 0) {
      // we dont hide the scroll indicator when the value is zero
      return;
    }
    extend(timeout);
  }, [extend, timeout]);

  const startTimer = useCallback(() => {
    callbackSchedule();
    scheduleTimer();
  }, [callbackSchedule, scheduleTimer]);

  useEffect(() => {
    // dealing with prop change. if timeout is 0 means we should always show the fast scroll indicator
    if (timeout === 0) {
      startTimer();
    }
  }, [scheduleTimer, startTimer, timeout]);

  return [startTimer, clearTimer, scheduleTimer] as const;
};

export const createFullSectionData = ({
  stickyHeaderIndicesWithData,
  stickyHeaderIndices,
}: {
  stickyHeaderIndicesWithData?: Section[];
  stickyHeaderIndices?: number[];
}): SectionFullData[] => {
  if (stickyHeaderIndicesWithData != null) {
    return (
      stickyHeaderIndicesWithData.map((value, index) => {
        const startIndex = value.index + 1;
        return {
          ...value,
          startIndex: startIndex,
          sectionIndex: index,
        };
      }) ?? []
    );
  }

  return stickyHeaderIndices
    ? stickyHeaderIndices.map((value, index) => {
        const startIndex = value + 1;
        return {
          text: '1',
          index: value,
          startIndex: startIndex,
          sectionIndex: index,
        };
      })
    : [];
};
