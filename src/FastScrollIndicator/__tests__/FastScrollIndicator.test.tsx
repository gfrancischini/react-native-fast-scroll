import React from 'react';
import { Dimensions } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { SharedValue, useSharedValue } from 'react-native-reanimated';
import { FastScrollIndicator } from '../../index';
import { SLIDE_DURATION_MS } from '../../utils';
import {
  drag,
  getPanArea,
  getPanCallbacks,
  layoutPanArea,
  touchDown,
} from '../../__fixtures__/gestures';
import { whileJsThreadIsBusy } from '../../__fixtures__/jsThread';
import {
  getSlideOffset,
  getSlideOffsetNextFrame,
  getThumbPosition,
  isSlidingOnScreen,
} from '../../__fixtures__/positions';

jest.mock('react-native-reanimated', () =>
  require('../../__fixtures__/jsThread').reanimatedWithJsThread()
);

// A 50px thumb on a 550px track: its center travels from y=25 to y=525.
const THUMB = { width: 7, height: 50, borderRadius: 7 };
const TRACK_HEIGHT = 550;
const FRAME_MS = 16;

const renderIndicator = ({
  hideFastScrollIndicatorTimeout,
}: {
  hideFastScrollIndicatorTimeout?: number;
} = {}) => {
  const ref = React.createRef<React.ElementRef<typeof FastScrollIndicator>>();
  const scrollToOffsetPercentage = jest.fn();
  const indicatorWith = (timeout?: number) => (
    <FastScrollIndicator
      ref={ref}
      thumbSize={THUMB}
      scrollToOffsetPercentage={scrollToOffsetPercentage}
      hideFastScrollIndicatorTimeout={timeout}
    />
  );
  render(indicatorWith(hideFastScrollIndicatorTimeout));
  layoutPanArea(TRACK_HEIGHT);

  const scrollListTo = (offsetPercentage: number) =>
    act(() => ref.current?.onScrollToOffsetPercentage(offsetPercentage));

  /** The app renders the indicator again with another timeout. */
  const changeHideTimeout = (timeout: number) =>
    screen.rerender(indicatorWith(timeout));

  return {
    scrollListTo,
    changeHideTimeout,
    scrollToOffsetPercentage,
    unmount: screen.unmount,
  };
};

/**
 * An app that keeps its list's scroll position in a shared value, written on
 * the UI thread from the list's native scroll events, and scrolls the list
 * from a worklet: nothing goes through the JS thread.
 */
const renderIndicatorOnUI = ({
  hideFastScrollIndicatorTimeout,
  startAt = 0,
  framesBeforeLayout = 0,
}: {
  hideFastScrollIndicatorTimeout?: number;
  /** Where the list already is when the indicator mounts. */
  startAt?: number;
  /**
   * Frames that pass before the track lays out. On a device Reanimated runs
   * the reactions as the indicator mounts, before the native layout pass.
   */
  framesBeforeLayout?: number;
} = {}) => {
  const scrollToOffsetPercentageOnUI = jest.fn();
  const list: { position: SharedValue<number> | null } = { position: null };
  const App = () => {
    const position = useSharedValue(startAt);
    list.position = position;
    return (
      <FastScrollIndicator
        thumbSize={THUMB}
        scrollOffsetPercentage={position}
        scrollToOffsetPercentageOnUI={scrollToOffsetPercentageOnUI}
        hideFastScrollIndicatorTimeout={hideFastScrollIndicatorTimeout}
      />
    );
  };
  render(<App />);
  act(() => jest.advanceTimersByTime(framesBeforeLayout * FRAME_MS));
  layoutPanArea(TRACK_HEIGHT);

  // The reaction to the new value runs on the next frame.
  const scrollListTo = (offsetPercentage: number) => {
    act(() => {
      list.position!.value = offsetPercentage;
    });
    act(() => jest.advanceTimersByTime(FRAME_MS));
  };

  return { scrollListTo, scrollToOffsetPercentageOnUI };
};

/**
 * The whole track slides on and off screen. Lets one frame pass: a check at
 * the end of a timeout starts one frame early.
 */
const isScrollBarShown = () => isSlidingOnScreen(getPanArea);

describe('FastScrollIndicator', () => {
  beforeEach(() => jest.useFakeTimers());

  it('appears when the list scrolls and disappears once the timeout elapses', () => {
    const { scrollListTo } = renderIndicator({
      hideFastScrollIndicatorTimeout: 1000,
    });
    expect(isScrollBarShown()).toBe(false);

    scrollListTo(0.3);
    expect(isScrollBarShown()).toBe(true);

    // Each check lets a frame pass: the next one ends 1 ms before the timeout.
    act(() => jest.advanceTimersByTime(999 - 2 * FRAME_MS));
    expect(isScrollBarShown()).toBe(true);
    act(() => jest.advanceTimersByTime(1));
    expect(isScrollBarShown()).toBe(false);
  });

  it('leaves no hide timer running once it unmounts while shown', () => {
    // An app screen that closes while the bar is on screen.
    const { scrollListTo, unmount } = renderIndicator({
      hideFastScrollIndicatorTimeout: 2000,
    });
    scrollListTo(0.3);
    act(() => jest.advanceTimersByTime(1000));

    unmount();
    // Let the bar's 500 ms exit animation, which runs on Reanimated's own
    // timers, finish; the hide timeout is still 500 ms away.
    act(() => jest.advanceTimersByTime(500));

    expect(jest.getTimerCount()).toBe(0);
  });

  it('stays on screen while the list keeps scrolling', () => {
    const { scrollListTo } = renderIndicator({
      hideFastScrollIndicatorTimeout: 1000,
    });

    scrollListTo(0.1);
    act(() => jest.advanceTimersByTime(800));
    scrollListTo(0.2);
    act(() => jest.advanceTimersByTime(800));
    expect(isScrollBarShown()).toBe(true);

    act(() => jest.advanceTimersByTime(200));
    expect(isScrollBarShown()).toBe(false);
  });

  it('uses a 2 second timeout by default', () => {
    const { scrollListTo } = renderIndicator();

    scrollListTo(0.5);
    // The check lets a frame pass and ends 1 ms before the timeout.
    act(() => jest.advanceTimersByTime(1999 - FRAME_MS));
    expect(isScrollBarShown()).toBe(true);

    act(() => jest.advanceTimersByTime(1));
    expect(isScrollBarShown()).toBe(false);
  });

  it('is always on screen when hideFastScrollIndicatorTimeout is 0', () => {
    renderIndicator({ hideFastScrollIndicatorTimeout: 0 });
    expect(isScrollBarShown()).toBe(true);

    act(() => jest.advanceTimersByTime(60_000));
    expect(isScrollBarShown()).toBe(true);
  });

  it('appears again when the list scrolls after the bar hid, and hides one timeout later', () => {
    const { scrollListTo } = renderIndicator({
      hideFastScrollIndicatorTimeout: 1000,
    });
    scrollListTo(0.3);
    act(() => jest.advanceTimersByTime(1000));
    expect(isScrollBarShown()).toBe(false);

    scrollListTo(0.6);
    expect(isScrollBarShown()).toBe(true);
    // 0.6 of the 500px the thumb travels.
    expect(getThumbPosition()).toBe(300);

    // The two checks and getThumbPosition each let a frame pass: the next
    // check ends 1 ms before the timeout.
    act(() => jest.advanceTimersByTime(999 - 3 * FRAME_MS));
    expect(isScrollBarShown()).toBe(true);
    act(() => jest.advanceTimersByTime(1));
    expect(isScrollBarShown()).toBe(false);
  });

  it('stays on screen once the app sets hideFastScrollIndicatorTimeout to 0 while the bar waits to hide', () => {
    const { scrollListTo, changeHideTimeout } = renderIndicator({
      hideFastScrollIndicatorTimeout: 1000,
    });
    scrollListTo(0.3);
    act(() => jest.advanceTimersByTime(500));

    changeHideTimeout(0);
    act(() => jest.advanceTimersByTime(60_000));

    expect(isScrollBarShown()).toBe(true);
  });

  it('stays on screen once the app sets hideFastScrollIndicatorTimeout to 0 while the call that hides the bar waits on the JS thread', () => {
    const { scrollListTo, changeHideTimeout } = renderIndicator({
      hideFastScrollIndicatorTimeout: 1000,
    });
    scrollListTo(0.3);

    whileJsThreadIsBusy(() => {
      // The timeout elapses: the bar is to hide, but that call waits in line
      // behind the app's render with the new timeout.
      act(() => jest.advanceTimersByTime(1000));
      changeHideTimeout(0);
    });
    expect(isScrollBarShown()).toBe(true);

    scrollListTo(0.6);
    act(() => jest.advanceTimersByTime(60_000));
    expect(isScrollBarShown()).toBe(true);
  });

  it('hides one timeout after the app turns hideFastScrollIndicatorTimeout to 0 and back while the call that hides the bar waits on the JS thread', () => {
    const { scrollListTo, changeHideTimeout } = renderIndicator({
      hideFastScrollIndicatorTimeout: 1000,
    });
    scrollListTo(0.3);

    whileJsThreadIsBusy(() => {
      act(() => jest.advanceTimersByTime(1000));
      changeHideTimeout(0);
      changeHideTimeout(1000);
    });
    expect(isScrollBarShown()).toBe(true);

    // Each check lets a frame pass: the next one ends 1 ms before the timeout.
    act(() => jest.advanceTimersByTime(999 - 2 * FRAME_MS));
    expect(isScrollBarShown()).toBe(true);
    act(() => jest.advanceTimersByTime(1));
    expect(isScrollBarShown()).toBe(false);

    scrollListTo(0.6);
    expect(isScrollBarShown()).toBe(true);
  });

  it('hides one timeout after the app turns hideFastScrollIndicatorTimeout from 0 to a delay', () => {
    const { changeHideTimeout } = renderIndicator({
      hideFastScrollIndicatorTimeout: 0,
    });

    changeHideTimeout(1000);

    // The check lets a frame pass and ends 1 ms before the timeout.
    act(() => jest.advanceTimersByTime(999 - FRAME_MS));
    expect(isScrollBarShown()).toBe(true);
    act(() => jest.advanceTimersByTime(1));
    expect(isScrollBarShown()).toBe(false);
  });

  // A shared list wrapper in production renders the indicator over every list,
  // keeps the scroll offset in state, so it re-renders the indicator on every
  // scroll frame with a new inline scrollToOffsetPercentage, and never calls
  // the handle.
  it('stays hidden while the app re-renders it on every scroll frame without calling its handle', () => {
    const indicator = () => (
      <FastScrollIndicator
        thumbSize={THUMB}
        scrollToOffsetPercentage={(offsetPercentage) => offsetPercentage}
      />
    );
    render(indicator());
    layoutPanArea(TRACK_HEIGHT);

    // 2 s of scrolling at 60 fps.
    for (let frame = 0; frame < 120; frame++) {
      screen.rerender(indicator());
      act(() => jest.advanceTimersByTime(16));
    }
    expect(isScrollBarShown()).toBe(false);

    act(() => jest.advanceTimersByTime(5000));
    expect(isScrollBarShown()).toBe(false);
  });

  // An iOS list bounces past either end: from the middle, one scroll frame can
  // already report an offset beyond the end it is flung to.
  it.each([
    [-0.1, 0],
    [1.1, 500],
  ])(
    'pins the thumb to the end of the track when the list overscrolls to %p',
    (offset, thumbPosition) => {
      const { scrollListTo } = renderIndicator({
        hideFastScrollIndicatorTimeout: 1000,
      });
      scrollListTo(0.5);
      act(() => jest.advanceTimersByTime(800));

      scrollListTo(offset);

      expect(getThumbPosition()).toBe(thumbPosition);
      act(() => jest.advanceTimersByTime(800));
      expect(isScrollBarShown()).toBe(true);
    }
  );

  it('moves the thumb along the track as the list scrolls', () => {
    const { scrollListTo } = renderIndicator();

    // The thumb's top travels over the track minus its own height: 0..500.
    scrollListTo(0.5);
    expect(getThumbPosition()).toBe(250);

    scrollListTo(1);
    expect(getThumbPosition()).toBe(500);
  });

  it('jumps the list to the point of the track the finger touches', () => {
    const { scrollToOffsetPercentage } = renderIndicator();

    const finger = touchDown(275);
    expect(scrollToOffsetPercentage.mock.calls).toEqual([[0.5]]);

    finger.lift();
    expect(scrollToOffsetPercentage).toHaveBeenLastCalledWith(0.5);
  });

  it('scrolls the list to the share of the track the thumb is dragged to', () => {
    const { scrollToOffsetPercentage } = renderIndicator();
    const finger = touchDown(25);
    expect(scrollToOffsetPercentage).toHaveBeenLastCalledWith(0);

    finger.moveTo(275);
    expect(scrollToOffsetPercentage).toHaveBeenLastCalledWith(0.5);

    finger.moveTo(525);
    expect(scrollToOffsetPercentage).toHaveBeenLastCalledWith(1);
  });

  it('clamps a drag beyond either end of the track to the start or the end of the list', () => {
    const { scrollToOffsetPercentage } = renderIndicator();

    const finger = touchDown(-100);
    expect(scrollToOffsetPercentage).toHaveBeenLastCalledWith(0);

    finger.moveTo(900);
    expect(scrollToOffsetPercentage).toHaveBeenLastCalledWith(1);
  });

  it('keeps the thumb under the finger and the bar on screen while the finger is down', () => {
    const { scrollListTo } = renderIndicator({
      hideFastScrollIndicatorTimeout: 1000,
    });
    scrollListTo(0.1);

    touchDown(275);
    // The list scrolls in response and keeps reporting its (lagging) offset.
    scrollListTo(0.2);
    act(() => jest.advanceTimersByTime(5000));

    expect(getThumbPosition()).toBe(250);
    expect(isScrollBarShown()).toBe(true);
  });

  it('hides the bar once the timeout elapses after the finger lifts', () => {
    const { scrollListTo } = renderIndicator({
      hideFastScrollIndicatorTimeout: 1000,
    });
    scrollListTo(0.1);
    const finger = touchDown(275);
    finger.moveTo(400);
    act(() => jest.advanceTimersByTime(5000));

    finger.lift();

    // The check lets a frame pass and ends 1 ms before the timeout.
    act(() => jest.advanceTimersByTime(999 - FRAME_MS));
    expect(isScrollBarShown()).toBe(true);
    act(() => jest.advanceTimersByTime(1));
    expect(isScrollBarShown()).toBe(false);
  });

  // On a device the pan tells the JS thread that a finger is down through
  // runOnJS, behind the list's scroll events already in line there, as when
  // the finger catches a list that is still flinging.
  it('keeps the thumb under the finger when the list reports its old offset as the finger lands', () => {
    const { scrollListTo } = renderIndicator({
      hideFastScrollIndicatorTimeout: 1000,
    });
    scrollListTo(0.1);

    whileJsThreadIsBusy(() => {
      touchDown(275);
      scrollListTo(0.2);
    });
    act(() => jest.advanceTimersByTime(5000));

    expect(getThumbPosition()).toBe(250);
    expect(isScrollBarShown()).toBe(true);
  });

  // The JS thread is stuck for longer than the timeout as the finger lands:
  // when it frees, the overdue hide timer runs before the pan's word that a
  // finger is down.
  it('stays on screen under the finger when the hide timer runs before the JS thread hears of the touch', () => {
    const { scrollListTo } = renderIndicator({
      hideFastScrollIndicatorTimeout: 1000,
    });
    scrollListTo(0.1);

    whileJsThreadIsBusy(() => {
      touchDown(275);
      act(() => jest.advanceTimersByTime(2000));
      expect(isScrollBarShown()).toBe(true);
    });
  });

  // The other end of the touch: the pan tells the JS thread that the finger
  // lifted behind the list's scroll events of the drag, which report where the
  // finger was a few frames before.
  it('keeps the thumb where the finger lifts when the list reports an earlier offset of the drag', () => {
    const { scrollListTo } = renderIndicator();
    scrollListTo(0.1);
    const finger = touchDown(275);
    finger.moveTo(400);

    whileJsThreadIsBusy(() => {
      finger.lift();
      scrollListTo(0.5);
    });

    // The thumb's top at the finger: 400 - 25.
    expect(getThumbPosition()).toBe(375);
  });

  it('follows the list again once the finger lifts', () => {
    const { scrollListTo } = renderIndicator();
    scrollListTo(0.1);
    drag([275, 400]);

    scrollListTo(0.2);

    expect(getThumbPosition()).toBe(100);
  });

  // Apps usually pass a new inline scrollToOffsetPercentage on every render.
  it('scrolls the list with the scrollToOffsetPercentage of the latest render', () => {
    const firstScrollTo = jest.fn();
    const latestScrollTo = jest.fn();
    const { rerender } = render(
      <FastScrollIndicator
        thumbSize={THUMB}
        scrollToOffsetPercentage={firstScrollTo}
      />
    );
    layoutPanArea(TRACK_HEIGHT);
    rerender(
      <FastScrollIndicator
        thumbSize={THUMB}
        scrollToOffsetPercentage={latestScrollTo}
      />
    );

    drag([25, 275]);

    expect(latestScrollTo).toHaveBeenLastCalledWith(0.5);
    expect(firstScrollTo).not.toHaveBeenCalled();
  });

  it('hides the bar after the hideFastScrollIndicatorTimeout of the latest render once the finger lifts', () => {
    const ref = React.createRef<React.ElementRef<typeof FastScrollIndicator>>();
    const scrollToOffsetPercentage = jest.fn();
    const { rerender } = render(
      <FastScrollIndicator
        ref={ref}
        thumbSize={THUMB}
        scrollToOffsetPercentage={scrollToOffsetPercentage}
        hideFastScrollIndicatorTimeout={1000}
      />
    );
    layoutPanArea(TRACK_HEIGHT);
    rerender(
      <FastScrollIndicator
        ref={ref}
        thumbSize={THUMB}
        scrollToOffsetPercentage={scrollToOffsetPercentage}
        hideFastScrollIndicatorTimeout={3000}
      />
    );
    act(() => ref.current?.onScrollToOffsetPercentage(0.1));

    drag([25, 275]);

    // The check lets a frame pass and ends 1 ms before the timeout.
    act(() => jest.advanceTimersByTime(2999 - FRAME_MS));
    expect(isScrollBarShown()).toBe(true);
    act(() => jest.advanceTimersByTime(1));
    expect(isScrollBarShown()).toBe(false);
  });

  // On a device, each rebuilt pan gesture hands Reanimated new worklets, and
  // Reanimated holds the JS functions they call from native code. A pan
  // rebuilt on every render kept every render of the app's screen alive
  // through the callbacks those functions closed over, so closed screens
  // piled up in memory. Jest cannot measure that leak; keeping the pan's
  // callbacks the same objects is what prevents it.
  it('keeps the same pan callbacks while the app passes new props on every render', () => {
    // A new inline callback each time, as an app's render creates one.
    const indicatorWith = (hideFastScrollIndicatorTimeout: number) => (
      <FastScrollIndicator
        thumbSize={THUMB}
        scrollToOffsetPercentage={(offsetPercentage) => offsetPercentage}
        hideFastScrollIndicatorTimeout={hideFastScrollIndicatorTimeout}
      />
    );
    const { rerender } = render(indicatorWith(1000));
    const callbacks = getPanCallbacks();

    rerender(indicatorWith(1000));
    rerender(indicatorWith(3000));

    expect(getPanCallbacks()).toBe(callbacks);
  });

  it('follows a scroll position kept in a shared value and hides once it stops changing', () => {
    const { scrollListTo } = renderIndicatorOnUI({
      hideFastScrollIndicatorTimeout: 1000,
    });
    expect(isScrollBarShown()).toBe(false);

    scrollListTo(0.5);
    expect(getThumbPosition()).toBe(250);
    expect(isScrollBarShown()).toBe(true);

    // The frames above leave the exact start of the timeout inside a frame;
    // the handle tests pin the boundary.
    act(() => jest.advanceTimersByTime(900));
    expect(isScrollBarShown()).toBe(true);
    act(() => jest.advanceTimersByTime(200));
    expect(isScrollBarShown()).toBe(false);
  });

  it('stays on screen while the shared scroll position keeps changing', () => {
    const { scrollListTo } = renderIndicatorOnUI({
      hideFastScrollIndicatorTimeout: 1000,
    });

    scrollListTo(0.1);
    act(() => jest.advanceTimersByTime(800));
    scrollListTo(0.2);
    act(() => jest.advanceTimersByTime(800));
    expect(isScrollBarShown()).toBe(true);

    act(() => jest.advanceTimersByTime(200));
    expect(isScrollBarShown()).toBe(false);
  });

  it('pins the thumb to the end of the track when the shared scroll position overscrolls', () => {
    const { scrollListTo } = renderIndicatorOnUI();

    scrollListTo(1.2);

    expect(getThumbPosition()).toBe(500);
  });

  // The point of scrollToOffsetPercentageOnUI: the drag scrolls the list from
  // the pan's worklet, without waiting for a busy JS thread.
  it('scrolls the list from the UI thread while the JS thread is busy', () => {
    const { scrollToOffsetPercentageOnUI } = renderIndicatorOnUI();

    whileJsThreadIsBusy(() => {
      const finger = touchDown(25);
      expect(scrollToOffsetPercentageOnUI).toHaveBeenLastCalledWith(0);
      finger.moveTo(275);
      expect(scrollToOffsetPercentageOnUI).toHaveBeenLastCalledWith(0.5);
      finger.lift();
    });
  });

  it('keeps the thumb under the finger while the shared scroll position trails the drag', () => {
    const { scrollListTo } = renderIndicatorOnUI({
      hideFastScrollIndicatorTimeout: 1000,
    });
    scrollListTo(0.1);

    const finger = touchDown(275);
    scrollListTo(0.2);
    act(() => jest.advanceTimersByTime(5000));
    expect(getThumbPosition()).toBe(250);
    expect(isScrollBarShown()).toBe(true);

    finger.lift();
    scrollListTo(0.3);
    expect(getThumbPosition()).toBe(150);
  });

  // A screen that restores the list's position, or an indicator that mounts
  // over a list already scrolled: the shared value is past the top before the
  // track has a height.
  it('places the thumb where the list is once the track lays out, when the shared scroll position starts past the top', () => {
    renderIndicatorOnUI({ startAt: 0.5, framesBeforeLayout: 1 });
    // The reaction to the track's height runs on the next frame.
    act(() => jest.advanceTimersByTime(FRAME_MS));

    expect(getThumbPosition()).toBe(250);
    expect(isScrollBarShown()).toBe(true);
  });

  // The track changes height while the list stays put: a rotation, or a
  // collapsible header above the list.
  it('moves the thumb with the track when the track changes height without a scroll', () => {
    const { scrollListTo } = renderIndicator();
    scrollListTo(0.5);
    expect(getThumbPosition()).toBe(250);

    // 0.5 of the 300px the thumb now travels.
    layoutPanArea(350);

    expect(getThumbPosition()).toBe(150);
  });

  it('moves the thumb with the track when the track changes height while the shared scroll position stays put', () => {
    const { scrollListTo } = renderIndicatorOnUI();
    scrollListTo(0.5);

    layoutPanArea(350);

    expect(getThumbPosition()).toBe(150);
  });

  it('keeps the thumb where the finger left it when the track changes height after a drag', () => {
    const { scrollListTo } = renderIndicator();
    scrollListTo(0.1);
    // Lifted at 0.75 of the track: 25 + 0.75 * 500.
    drag([275, 400]);

    layoutPanArea(350);

    // 0.75 of the 300px the thumb now travels.
    expect(getThumbPosition()).toBe(225);
  });

  it('hides on the timeout of the last scroll when the track changes height in between', () => {
    const { scrollListTo } = renderIndicator({
      hideFastScrollIndicatorTimeout: 1000,
    });
    scrollListTo(0.5);
    act(() => jest.advanceTimersByTime(800));

    layoutPanArea(350);

    // The check lets a frame pass: it ends 1 ms before the timeout.
    act(() => jest.advanceTimersByTime(199 - FRAME_MS));
    expect(isScrollBarShown()).toBe(true);
    act(() => jest.advanceTimersByTime(1));
    expect(isScrollBarShown()).toBe(false);
  });

  // The point of showing the bar on the UI thread: a hidden bar appears at the
  // first frame the list moves, without waiting for a busy JS thread.
  it('slides in as the shared scroll position changes while the JS thread is busy', () => {
    const { scrollListTo } = renderIndicatorOnUI({
      hideFastScrollIndicatorTimeout: 1000,
    });
    expect(isScrollBarShown()).toBe(false);

    whileJsThreadIsBusy(() => {
      scrollListTo(0.5);
      expect(isScrollBarShown()).toBe(true);
      expect(getThumbPosition()).toBe(250);
    });

    // The hide timer starts once the JS thread gets to it.
    act(() => jest.advanceTimersByTime(900));
    expect(isScrollBarShown()).toBe(true);
    act(() => jest.advanceTimersByTime(200));
    expect(isScrollBarShown()).toBe(false);
  });

  // The track stays mounted while hidden. Off screen, it leaves the touches
  // at the edge of the list to the list.
  it.each([
    ['right', 1],
    ['left', -1],
  ] as const)(
    'waits a window width away on the %s while hidden',
    (side, direction) => {
      render(
        <FastScrollIndicator
          side={side}
          thumbSize={THUMB}
          scrollToOffsetPercentage={jest.fn()}
        />
      );

      expect(getSlideOffset(getPanArea)).toBe(
        direction * Dimensions.get('window').width
      );
    }
  );

  // The bar waits a window width away, but only slides over its own width
  // and hit slop: a bar at the edge of the screen shows from the first frame.
  it('shows part of the track from the first frame as the list scrolls', () => {
    const { scrollListTo } = renderIndicator();
    // The track is 20px wide (layoutPanArea). Once measured, the hidden track
    // slides to just off screen; the list scrolls after that.
    const trackWidth = 20;
    act(() => jest.advanceTimersByTime(SLIDE_DURATION_MS));

    scrollListTo(0.3);
    const firstFrame = getSlideOffsetNextFrame(getPanArea);

    expect(firstFrame).toBeGreaterThan(0);
    // A few pixels in already, not a sliver.
    expect(firstFrame).toBeLessThan(trackWidth - 2);
    expect(getSlideOffset(getPanArea)).toBe(0);
  });

  it('comes back when a finger catches it as it slides away', () => {
    const { scrollListTo, scrollToOffsetPercentage } = renderIndicator({
      hideFastScrollIndicatorTimeout: 1000,
    });
    scrollListTo(0.3);
    act(() => jest.advanceTimersByTime(1000));
    expect(isScrollBarShown()).toBe(false);

    const finger = touchDown(275);
    expect(isScrollBarShown()).toBe(true);
    expect(scrollToOffsetPercentage).toHaveBeenLastCalledWith(0.5);

    finger.lift();
    act(() => jest.advanceTimersByTime(900));
    expect(isScrollBarShown()).toBe(true);
    act(() => jest.advanceTimersByTime(200));
    expect(isScrollBarShown()).toBe(false);
  });
});
