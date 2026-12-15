import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useWindowDimensions } from 'react-native';
import type { LayoutChangeEvent, View } from 'react-native';
import {
  Easing,
  runOnJS,
  runOnUI,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import type { Section, SectionFullData } from './types';

export const springConfig = {
  stiffness: 1000,
  damping: 500,
  mass: 3,
  overshootClamping: true,
  restDisplacementThreshold: 0.01,
  restSpeedThreshold: 0.01,
};

/** How long a bar takes to slide on or off screen. */
export const SLIDE_DURATION_MS = 200;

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

/**
 * Shows and hides a bar that stays mounted: `shown` drives its slide
 * (`useSlideStyle`), so showing and hiding it re-renders nothing. The bar
 * hides once it has not been shown again for the timeout, and never while
 * locked or when the timeout is 0.
 *
 * It can be shown from either thread, and apps show it on every scroll frame:
 * - `showFastScrollBar`, from JS, moves the timer's deadline. A JS copy of
 *   `shown` keeps it from writing the shared value, which on Reanimated 3
 *   sends work to the UI thread.
 * - `showOnUI`, a worklet, appears at once even while the JS thread is busy.
 *   It only stamps the time on the UI thread; the JS thread hears of it when
 *   the bar appears, to start the timer.
 * When the timer passes its deadline, the UI thread compares its own stamp
 * with the clock and either hides the bar or asks for the time left. The JS
 * copy turns false as the JS thread asks, so a show from JS while the
 * question is in line writes the shared value, and lands on the UI thread
 * after it. For the same reason the JS thread, hearing of a show from the UI
 * thread, shows the bar again on the UI thread: a hide it asked for before
 * may have landed after that show.
 *
 * `lockedOnUI`, set by a pan the moment a finger lands, keeps the bar shown
 * on the UI thread: a JS thread that was busy for longer than the timeout can
 * run the overdue timer before it hears of the finger.
 *
 * Every function it returns keeps its identity across renders, so a pan
 * gesture that calls them is built once.
 */
export const useHideFlatBar = ({
  hideFastScrollIndicatorTimeout = 1000,
  lockedOnUI,
}: {
  hideFastScrollIndicatorTimeout?: number;
  lockedOnUI?: SharedValue<boolean>;
}) => {
  const shown = useSharedValue(hideFastScrollIndicatorTimeout === 0);
  const shownRef = useRef(hideFastScrollIndicatorTimeout === 0);
  const lastShownOnUIAt = useSharedValue(0);
  const locked = useRef(false);
  const timeoutRef = useRef(hideFastScrollIndicatorTimeout);
  timeoutRef.current = hideFastScrollIndicatorTimeout;

  // The timer and the UI thread's answer call each other across the threads.
  const keepShownRef = useRef<(timeLeft: number) => void>(() => {});
  const keepShown = useCallback(
    (timeLeft: number) => keepShownRef.current(timeLeft),
    []
  );

  const tryHideOnUI = useMemo(
    () =>
      runOnUI((timeout: number) => {
        'worklet';
        if (lockedOnUI?.value) {
          runOnJS(keepShown)(timeout);
          return;
        }
        const timeLeft = lastShownOnUIAt.value + timeout - Date.now();
        if (timeLeft > 0) {
          runOnJS(keepShown)(timeLeft);
          return;
        }
        shown.value = false;
      }),
    [keepShown, lastShownOnUIAt, lockedOnUI, shown]
  );

  // Writing the same value again would restart the slide on Reanimated 3,
  // which notifies on every write.
  const showAgainOnUI = useMemo(
    () =>
      runOnUI(() => {
        'worklet';
        if (!shown.value) {
          shown.value = true;
        }
      }),
    [shown]
  );

  const { extend, clear } = useDeadlineTimer(() => {
    shownRef.current = false;
    tryHideOnUI(timeoutRef.current);
  });

  /** Hides the bar `delay` ms from now, unless locked or the timeout is 0. */
  const scheduleHide = useCallback(
    (delay: number) => {
      if (timeoutRef.current === 0 || locked.current) {
        clear();
        return;
      }
      extend(delay);
    },
    [clear, extend]
  );

  keepShownRef.current = (timeLeft: number) => {
    shownRef.current = true;
    scheduleHide(timeLeft);
  };

  const showFastScrollBar = useCallback(() => {
    scheduleHide(timeoutRef.current);
    if (!shownRef.current) {
      shown.value = true;
      shownRef.current = true;
    }
  }, [scheduleHide, shown]);

  const shownFromUI = useCallback(() => {
    scheduleHide(timeoutRef.current);
    if (!shownRef.current) {
      showAgainOnUI();
      shownRef.current = true;
    }
  }, [scheduleHide, showAgainOnUI]);

  const showOnUI = useMemo(() => {
    return () => {
      'worklet';
      lastShownOnUIAt.value = Date.now();
      if (!shown.value) {
        shown.value = true;
        runOnJS(shownFromUI)();
      }
    };
  }, [lastShownOnUIAt, shown, shownFromUI]);

  const lockScrollBarVisibility = useCallback(
    (isLocked: boolean) => {
      locked.current = isLocked;
      if (isLocked) {
        showFastScrollBar();
      } else {
        scheduleHide(timeoutRef.current);
      }
    },
    [scheduleHide, showFastScrollBar]
  );

  // A new timeout: 0 shows the bar for good, any other hides it once it
  // passes. A hidden bar is hidden again, which changes nothing.
  useEffect(() => {
    if (hideFastScrollIndicatorTimeout === 0) {
      showFastScrollBar();
    } else {
      scheduleHide(hideFastScrollIndicatorTimeout);
    }
  }, [hideFastScrollIndicatorTimeout, scheduleHide, showFastScrollBar]);

  return {
    shown,
    showFastScrollBar,
    showOnUI,
    lockScrollBarVisibility,
  };
};

/**
 * The slide starts fast and settles, so a bar coming in shows several pixels
 * at its first frame.
 */
const SLIDE_EASING = Easing.out(Easing.quad);

/**
 * Slides a bar that stays mounted on and off screen with `shown`, and returns
 * the style and the `onLayout` that measures the bar's width.
 *
 * While hidden, the bar waits one window width away on its side, where no
 * touch reaches it. It only slides over its own width, so it shows from the
 * first frame: two translations add up.
 * - The slide moves between 0 and just off screen. It reverses smoothly when
 *   the bar shows again while it leaves.
 * - The parking jump takes the rest of the window width once the slide out
 *   has ended, and comes back at once when the bar shows. The pan's hit slop
 *   goes with it, so the slide needs no room for it.
 * Sliding the whole window width, as the `SlideIn*` / `SlideOut*` layout
 * animations did, kept a bar at the edge of the screen out of sight for most
 * of the slide.
 */
export const useSlideStyle = ({
  shown,
  side,
}: {
  shown: SharedValue<boolean>;
  side: 'left' | 'right';
}) => {
  const { width: windowWidth } = useWindowDimensions();
  const direction = side === 'left' ? -1 : 1;

  const barWidth = useSharedValue(0);
  const onLayout = useCallback(
    (event: LayoutChangeEvent) => {
      barWidth.value = event.nativeEvent.layout.width;
    },
    [barWidth]
  );

  const style = useAnimatedStyle(() => {
    const slideOffset = direction * barWidth.value;
    const parkOffset = direction * windowWidth - slideOffset;
    return {
      transform: [
        {
          translateX: shown.value
            ? 0
            : withDelay(
                SLIDE_DURATION_MS,
                withTiming(parkOffset, { duration: 0 })
              ),
        },
        {
          translateX: withTiming(shown.value ? 0 : slideOffset, {
            duration: SLIDE_DURATION_MS,
            easing: SLIDE_EASING,
          }),
        },
      ],
    };
  }, [direction, windowWidth]);

  return { style, onLayout };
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
