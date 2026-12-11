import React, { useCallback, useRef, useEffect, useMemo } from 'react';
import { StyleSheet, ColorValue, LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  runOnUI,
  SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { springConfig, useSlideStyle } from '../utils';

/**
 * Names the track the finger drags, both as the view's `testID` and as the pan
 * gesture's test ID, so tests can find and drive it.
 */
const INDICATOR_TRACK_TEST_ID = 'fast-scroll-indicator-track';

const HIT_SLOP = { horizontal: 20 };

const DEFAULT_THUMB_SIZE = { borderRadius: 7, height: 50, width: 7 };

type FastScrollIndicatorBaseProps = {
  /**
   * The side that the thumbSize will grow
   * @default right
   */
  side?: 'left' | 'right';

  /**
   * Size of thumb (scrolling thumb)
   * @default 15
   */
  thumbSize?: {
    height: number;
    width: number;
    borderRadius: number;
  };

  /**
   * The scale that should be applied when thumb is being pressed
   * @default 1.5
   */
  thumbScaleOnPress?: number;

  /**
   * The thumb color
   * @default gray
   */
  thumbColor?: ColorValue;

  /**
   * The color of the scroll bar
   * @default transparent
   */
  scrollBarColor?: ColorValue;

  /**
   * Hide the fast scroll indicator after timeout. This value is in ms
   * If set to 0 the scroll indicator will never be hide
   * The fast scroll indicator becomes available once the list is scrolled
   * @default 2000
   */
  hideFastScrollIndicatorTimeout?: number;

  /**
   * The list's scroll position, between 0 and 1, kept in a shared value that
   * the app writes on the UI thread (for example from Reanimated's
   * `useScrollViewOffset`). The thumb then follows the list on the UI thread,
   * even while the JS thread is busy rendering rows, and the app does not need
   * to call `onScrollToOffsetPercentage`.
   */
  scrollOffsetPercentage?: SharedValue<number>;
};

type FastScrollIndicatorScrollTarget =
  | {
      /**
       * Implement this method to call the onScroll method of your list
       * @param offset The percentage offset to scroll to
       */
      scrollToOffsetPercentage: (offset: number) => void;
      scrollToOffsetPercentageOnUI?: undefined;
    }
  | {
      /**
       * A worklet that scrolls the list to the given share of its scrollable
       * height, for example with Reanimated's `scrollTo`. The drag then scrolls
       * the list from the UI thread, without waiting for the JS thread. Pass a
       * stable function: the pan gesture is rebuilt when it changes.
       * @param offset The percentage offset to scroll to
       */
      scrollToOffsetPercentageOnUI: (offset: number) => void;
      scrollToOffsetPercentage?: undefined;
    };

export type FastScrollIndicatorProps = FastScrollIndicatorBaseProps &
  FastScrollIndicatorScrollTarget;

export type FastScrollIndicatorHandle = {
  /**
   * Call this method when the onScroll of your list changes
   * You need to calculate the percentage between 0 and 1
   * @param offsetPercentage between 0 and 1. Values outside it, such as the
   * ones an iOS list reports while it bounces, keep the thumb at that end.
   */
  onScrollToOffsetPercentage: (offsetPercentage: number) => void;
};

export const FastScrollIndicator = React.forwardRef(
  (
    {
      side = 'right',
      scrollToOffsetPercentage,
      scrollToOffsetPercentageOnUI,
      scrollOffsetPercentage,
      thumbSize = DEFAULT_THUMB_SIZE,
      thumbScaleOnPress = 1.5,
      thumbColor = '#CFCFCF',
      hideFastScrollIndicatorTimeout = 2000,
      scrollBarColor = 'transparent',
    }: FastScrollIndicatorProps,
    forwardedRef: React.ForwardedRef<FastScrollIndicatorHandle>
  ) => {
    const translateY = useSharedValue(0);
    const scale = useSharedValue(1);
    const hideTimer = useRef<NodeJS.Timeout | null>(null);
    const viewLayout = useSharedValue({ x: 0, y: 0, height: 0, width: 0 });

    // While a finger is on the track it leads, and the list's reports through
    // onScrollToOffsetPercentage are ignored. Those reports trail the finger
    // at both ends of the touch, so the pan keeps two copies of the flag:
    // - On the UI thread, set the moment the finger lands. The handle sends
    //   the thumb's new position there and the check runs there, so a report
    //   that was already in line on the JS thread when the finger landed can
    //   no longer pull the thumb from under it.
    // - On the JS thread, set through runOnJS, behind the list's scroll events
    //   already in line there. The handle checks it first: when the finger
    //   lifts, those events report where the finger was a few frames before.
    // The handle never reads a shared value: apps call it on every scroll
    // frame, and on Reanimated 3 that read blocks the JS thread until the UI
    // thread answers.
    const fingerOnTrackOnUI = useSharedValue(false);
    const fingerOnTrack = useRef(false);
    const setFingerOnTrack = useCallback((isOnTrack: boolean) => {
      fingerOnTrack.current = isOnTrack;
    }, []);

    // The bar shows and hides on the UI thread: it stays mounted and slides on
    // and off screen with `shownOnUI`, so it appears at the first scroll frame
    // even while the JS thread is busy. It hides once neither the list nor a
    // finger has moved for the timeout. A scroll frame only stamps
    // `lastMoveAt` on the UI thread; the JS thread hears of it only when the
    // bar appears, to start the timer. One timer runs while the bar shows:
    // when it fires, the UI thread compares the stamp with the clock and
    // either hides the bar or asks for the time left.
    const shownOnUI = useSharedValue(hideFastScrollIndicatorTimeout === 0);
    const lastMoveAt = useSharedValue(0);

    // The whole track slides, so while hidden it is out of reach and the list
    // takes the touches at its edge.
    const { style: slideStyle, onLayout: onSlideLayout } = useSlideStyle({
      shown: shownOnUI,
      side,
    });

    const onTrackLayout = useCallback(
      (event: LayoutChangeEvent) => {
        viewLayout.value = event.nativeEvent.layout;
        onSlideLayout(event);
      },
      [onSlideLayout, viewLayout]
    );

    const clearHideTimer = useCallback(() => {
      if (hideTimer.current != null) {
        clearTimeout(hideTimer.current);
        hideTimer.current = null;
      }
    }, []);

    // The pan gesture below calls JS functions through runOnJS, and on a device
    // Reanimated holds every function a worklet calls from native code. Those
    // functions read the props through refs, so they never change and the pan
    // is built once: rebuilt on each render, it kept each render of the app's
    // screen alive through the callbacks it closed over.
    const scrollToOffsetPercentageRef = useRef(scrollToOffsetPercentage);
    scrollToOffsetPercentageRef.current = scrollToOffsetPercentage;
    const hideFastScrollIndicatorTimeoutRef = useRef(
      hideFastScrollIndicatorTimeout
    );
    hideFastScrollIndicatorTimeoutRef.current = hideFastScrollIndicatorTimeout;

    // armHideTimer and tryHideOnUI call each other across the threads.
    const armHideTimerRef = useRef<(delay: number) => void>(() => {});
    const armHideTimer = useCallback(
      (delay: number) => armHideTimerRef.current(delay),
      []
    );

    // A render that turns the timeout to 0 shows the bar from the JS thread
    // while this may be in line on the UI thread. Both run there in the order
    // they were sent, so the bar ends up shown.
    const tryHideOnUI = useMemo(
      () =>
        runOnUI((timeout: number) => {
          'worklet';
          if (fingerOnTrackOnUI.value) {
            runOnJS(armHideTimer)(timeout);
            return;
          }
          const timeLeft = lastMoveAt.value + timeout - Date.now();
          if (timeLeft > 0) {
            runOnJS(armHideTimer)(timeLeft);
            return;
          }
          shownOnUI.value = false;
        }),
      [armHideTimer, fingerOnTrackOnUI, lastMoveAt, shownOnUI]
    );

    armHideTimerRef.current = (delay: number) => {
      clearHideTimer();
      hideTimer.current = setTimeout(() => {
        hideTimer.current = null;
        const timeout = hideFastScrollIndicatorTimeoutRef.current;
        // we dont hide the scroll indicator when the value is zero
        if (timeout !== 0) {
          tryHideOnUI(timeout);
        }
      }, delay);
    };

    /** The bar has appeared: it hides once the timeout passes. */
    const startHideTimer = useCallback(() => {
      const timeout = hideFastScrollIndicatorTimeoutRef.current;
      if (timeout !== 0) {
        armHideTimer(timeout);
      }
    }, [armHideTimer]);

    /**
     * Shows the bar, from the UI thread: it slides in at once, and the JS
     * thread starts the hide timer when it gets to it.
     */
    const showOnUI = useMemo(() => {
      return () => {
        'worklet';
        lastMoveAt.value = Date.now();
        if (!shownOnUI.value) {
          shownOnUI.value = true;
          runOnJS(startHideTimer)();
        }
      };
    }, [lastMoveAt, shownOnUI, startHideTimer]);

    const mounted = useRef(false);
    useEffect(() => {
      // dealing with prop change. if timeout is 0 means we should always show the fast scroll indicator
      if (hideFastScrollIndicatorTimeout === 0) {
        clearHideTimer();
        shownOnUI.value = true;
      } else if (mounted.current) {
        // A new delay: a bar that shows hides once it passes. The timer finds
        // a hidden bar hidden and leaves it so.
        armHideTimer(hideFastScrollIndicatorTimeout);
      }
      mounted.current = true;
    }, [
      armHideTimer,
      clearHideTimer,
      hideFastScrollIndicatorTimeout,
      shownOnUI,
    ]);

    // A screen can close while the bar waits to hide.
    useEffect(() => clearHideTimer, [clearHideTimer]);

    const processScrollJSThread = useCallback((offsetPercentage: number) => {
      scrollToOffsetPercentageRef.current?.(offsetPercentage);
    }, []);

    const thumbHeight = thumbSize.height;

    // Where the thumb sits along the track, from 0 to 1, as the list or the
    // finger last put it. The thumb's offset in pixels depends on the track's
    // height too, so it is placed again from this share when the track changes
    // height while the list stays put.
    const thumbOffsetPercentage = useSharedValue(0);

    const placeThumb = useMemo(() => {
      return (offsetPercentage: number) => {
        'worklet';
        thumbOffsetPercentage.value = offsetPercentage;
        // Before the track lays out its height is 0: the thumb waits at the
        // top instead of sitting above the track.
        translateY.value =
          offsetPercentage * Math.max(0, viewLayout.value.height - thumbHeight);
      };
    }, [thumbHeight, thumbOffsetPercentage, translateY, viewLayout]);

    /**
     * Moves the thumb to where the list is, unless a finger is on the track,
     * and shows the bar.
     */
    const followList = useMemo(() => {
      return (offsetPercentage: number) => {
        'worklet';
        if (fingerOnTrackOnUI.value) {
          return;
        }
        // A list that bounces past either end (iOS) reports offsets below 0
        // and above 1, and can come to rest just past 1. The thumb stays at
        // that end of the track.
        placeThumb(Math.min(1, Math.max(0, offsetPercentage)));
        showOnUI();
      };
    }, [fingerOnTrackOnUI, placeThumb, showOnUI]);

    const followListOnUI = useMemo(() => runOnUI(followList), [followList]);

    // The track changes height while the list stays put (a rotation, a
    // collapsible header): the thumb keeps its share of the track. Nothing
    // moved, so the bar neither shows nor waits longer to hide, and a finger
    // on the track keeps the thumb under it.
    useAnimatedReaction(
      () => viewLayout.value.height,
      (height, previous) => {
        if (height === previous || fingerOnTrackOnUI.value) {
          return;
        }
        placeThumb(thumbOffsetPercentage.value);
      },
      [fingerOnTrackOnUI, placeThumb, thumbOffsetPercentage, viewLayout]
    );

    // The app's shared scroll position, followed on the UI thread once the
    // track has a height. A list that mounts at its top has not scrolled: the
    // bar stays hidden. One that mounts past it (a restored position) shows
    // the bar where the list is as soon as the track lays out. Reanimated
    // first runs the reaction either on mount or on the first change, so the
    // track's first height is told apart by the value, not by `previous`.
    useAnimatedReaction(
      () => ({
        offset: scrollOffsetPercentage?.value,
        laidOut: viewLayout.value.height > 0,
      }),
      (current, previous) => {
        if (current.offset === undefined || !current.laidOut) {
          return;
        }
        if (previous == null || !previous.laidOut) {
          if (current.offset !== 0) {
            followList(current.offset);
          }
          return;
        }
        if (current.offset !== previous.offset) {
          followList(current.offset);
        }
      },
      [followList, scrollOffsetPercentage, viewLayout]
    );

    const pan = useMemo(() => {
      const processScroll = (offsetPercentage: number) => {
        'worklet';
        if (scrollToOffsetPercentageOnUI) {
          scrollToOffsetPercentageOnUI(offsetPercentage);
        } else {
          runOnJS(processScrollJSThread)(offsetPercentage);
        }
      };

      const calculateYPosition = (y: number) => {
        'worklet';
        const minHeight = thumbHeight / 2;
        const maxHeight = viewLayout.value.height - thumbHeight / 2;
        const yPosition =
          y < minHeight ? minHeight : y > maxHeight ? maxHeight : y;
        const yPercentage = (yPosition - minHeight) / (maxHeight - minHeight);
        return { yPosition: yPosition - thumbHeight / 2, yPercentage };
      };

      /** The thumb follows the finger, and the list follows the thumb. */
      const followFinger = (y: number) => {
        'worklet';
        const { yPosition, yPercentage } = calculateYPosition(y);
        translateY.value = yPosition;
        thumbOffsetPercentage.value = yPercentage;
        processScroll(yPercentage);
      };

      return (
        Gesture.Pan()
          .hitSlop(HIT_SLOP)
          .withTestId(INDICATOR_TRACK_TEST_ID)
          // The finger touches the track
          .onBegin((event) => {
            scale.value = thumbScaleOnPress;
            // Before the list scrolls: its reports are ignored from now on.
            fingerOnTrackOnUI.value = true;
            runOnJS(setFingerOnTrack)(true);
            // A hidden bar sits off screen, out of reach. One that is still
            // sliding away when the finger catches it comes back.
            showOnUI();
            followFinger(event.y);
          })
          // The finger has moved far enough to activate the pan, then moves on
          .onStart((event) => followFinger(event.y))
          .onUpdate((event) => followFinger(event.y))
          // The finger lifts, whether the pan activated (a drag) or not (a tap)
          .onFinalize((event) => {
            const { yPosition, yPercentage } = calculateYPosition(event.y);
            processScroll(yPercentage);
            translateY.value = yPosition;
            thumbOffsetPercentage.value = yPercentage;
            scale.value = 1;
            // The bar hides the timeout after the finger lifts.
            lastMoveAt.value = Date.now();
            fingerOnTrackOnUI.value = false;
            runOnJS(setFingerOnTrack)(false);
          })
      );
    }, [
      fingerOnTrackOnUI,
      lastMoveAt,
      processScrollJSThread,
      scale,
      scrollToOffsetPercentageOnUI,
      setFingerOnTrack,
      showOnUI,
      thumbHeight,
      thumbOffsetPercentage,
      thumbScaleOnPress,
      translateY,
      viewLayout,
    ]);

    const pointStyle = useAnimatedStyle(() => {
      return {
        transform: [
          { translateY: translateY.value },
          {
            translateX: withSpring(
              (1 - scale.value) *
                ((side === 'left' ? -thumbSize.width : thumbSize.width) / 2),
              springConfig
            ),
          },
          { scale: withSpring(scale.value, springConfig) },
        ],
      };
    });

    React.useImperativeHandle(
      forwardedRef,
      (): FastScrollIndicatorHandle => ({
        onScrollToOffsetPercentage(offsetPercentage: number) {
          if (fingerOnTrack.current) {
            // event is ignored as the scrolling is being done by the thumbs
            return;
          }
          followListOnUI(offsetPercentage);
        },
      })
    );

    const { width: thumbWidth, borderRadius: thumbBorderRadius } = thumbSize;
    const styles = useMemo(
      () =>
        StyleSheet.create({
          container: { flex: 1 },
          thumb: {
            width: thumbWidth,
            height: thumbHeight,
            borderRadius: thumbBorderRadius,
            backgroundColor: thumbColor,
            position: 'absolute',
          },
          scrollBar: {
            flex: 1,
            backgroundColor: scrollBarColor,
            width: thumbWidth,
          },
        }),
      [scrollBarColor, thumbBorderRadius, thumbColor, thumbHeight, thumbWidth]
    );

    // An app can re-render the indicator on every scroll frame (a list
    // wrapper that keeps the offset in state). The bar is always mounted, so
    // the tree is kept as long as what it shows does not change.
    return useMemo(
      () => (
        <GestureDetector gesture={pan}>
          <Animated.View
            style={[styles.container, slideStyle]}
            testID={INDICATOR_TRACK_TEST_ID}
            onLayout={onTrackLayout}
          >
            <Animated.View style={styles.scrollBar}>
              <Animated.View style={[styles.thumb, pointStyle]} />
            </Animated.View>
          </Animated.View>
        </GestureDetector>
      ),
      [onTrackLayout, pan, pointStyle, slideStyle, styles]
    );
  }
);

export default React.memo(FastScrollIndicator);
