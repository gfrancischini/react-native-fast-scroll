import { StyleSheet } from 'react-native';
import { act } from '@testing-library/react-native';
import { SLIDE_DURATION_MS } from '../utils';
import { getPanArea } from './gestures';
import { isHostNode, TestNode } from './testNode';

/** One frame at 60 fps. */
const FRAME_MS = 16;

/**
 * Reanimated applies animated styles on the next frame. Under Jest, Reanimated
 * 2.12 leaves the *initial* animated style in `style` and keeps the live value
 * in an `animatedStyle` prop on the host view; this reads that prop, the same
 * way `getAnimatedStyle` in Reanimated's `jestUtils` does (2.12 does not
 * export it).
 */
const readTranslateY = (node: TestNode, what: string): number => {
  const transform: Record<string, number>[] =
    node.props.animatedStyle?.value?.transform ?? [];
  const translateY = transform.find((t) => 'translateY' in t)?.translateY;
  if (translateY === undefined) {
    throw new Error(`The ${what} has no animated translateY`);
  }
  return translateY;
};

/** The view's sideways offset: the sum of its animated `translateX`s. */
const readTranslateX = (node: TestNode, what: string): number => {
  const transform: Record<string, number>[] =
    node.props.animatedStyle?.value?.transform ?? [];
  const translations = transform
    .filter((t) => 'translateX' in t)
    .map((t) => t.translateX!);
  if (translations.length === 0) {
    throw new Error(`The ${what} has no animated translateX`);
  }
  return translations.reduce((sum, x) => sum + x, 0);
};

/**
 * Whether a scroll bar shows: on screen, or sliding onto it. The bar stays
 * mounted and slides off screen to hide, so one position cannot tell a bar
 * that is arriving from one that is leaving; this compares its position before
 * and after one frame. Advances that frame, so the suite must use fake timers.
 *
 * `getSlidingView` finds the view that slides; it is found again after the
 * frame.
 */
export const isSlidingOnScreen = (getSlidingView: () => TestNode): boolean => {
  const before = readTranslateX(getSlidingView(), 'scroll bar');
  act(() => jest.advanceTimersByTime(FRAME_MS));
  const after = readTranslateX(getSlidingView(), 'scroll bar');
  return after === 0 || Math.abs(after) < Math.abs(before);
};

/**
 * How far a scroll bar sits from its place, sideways, one frame from now.
 * Advances that frame, so the suite must use fake timers.
 */
export const getSlideOffsetNextFrame = (
  getSlidingView: () => TestNode
): number => {
  act(() => jest.advanceTimersByTime(FRAME_MS));
  return readTranslateX(getSlidingView(), 'scroll bar');
};

/**
 * How far a scroll bar sits from its place, sideways, once it has finished
 * sliding: 0 when it shows. Lets the slide and the jump after it end first
 * (200 ms); the suite must use fake timers.
 */
export const getSlideOffset = (getSlidingView: () => TestNode): number => {
  act(() => jest.advanceTimersByTime(SLIDE_DURATION_MS + 2 * FRAME_MS));
  return readTranslateX(getSlidingView(), 'scroll bar');
};

/**
 * Where the scroll bar's thumb sits: its `translateY` inside the pan area, as
 * the user sees it. Advances one frame first, so the suite must use fake
 * timers.
 *
 * The thumb is the one absolutely positioned view in the pan area of both
 * `FastScrollIndicator` and the dots bar: it floats over the track.
 */
export const getThumbPosition = (): number => {
  act(() => jest.advanceTimersByTime(FRAME_MS));

  const thumbs: TestNode[] = getPanArea().findAll(
    (node: TestNode) =>
      isHostNode(node) &&
      StyleSheet.flatten(node.props.style)?.position === 'absolute'
  );
  if (thumbs.length !== 1) {
    throw new Error(`Expected one thumb on screen, found ${thumbs.length}`);
  }
  return readTranslateY(thumbs[0]!, 'thumb');
};

/**
 * How far the dots bar has scrolled its own strip of dots, as a (negative)
 * `translateY`; 0 when it shows the first dot at the top. The strip is the pan
 * area itself.
 *
 * The strip glides there with a spring, so this lets it settle first (1 s);
 * the suite must use fake timers.
 */
export const getDotsScrollOffset = (): number => {
  act(() => jest.advanceTimersByTime(1000));

  return readTranslateY(getPanArea(), 'dots strip');
};
