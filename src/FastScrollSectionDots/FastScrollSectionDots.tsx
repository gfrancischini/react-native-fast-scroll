import type { SectionFullData, Section } from '../types';

import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, ColorValue, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useHideFlatBar, useSlideStyle } from '../utils';
import FastScrollSectionFullList from './FastScrollSectionFullList';
import { findNearestActiveSection, createFullSectionData } from '../utils';
import FastScrollSectionDotsBar from './FastScrollSectionDotsBar';
import { debounce } from 'throttle-debounce';

/** Names the view that slides the dots bar on and off screen, for tests. */
const DOTS_BAR_TEST_ID = 'fast-scroll-section-dots-bar';

export type Props = {
  /**
   * Plain stick header indicies (same as FlashList)
   * If you want to have additional data you can use directly `stickyHeaderIndicesWithData`
   */
  stickyHeaderIndices?: number[];

  /**
   * Stick header indicies with additional data
   */
  stickyHeaderIndicesWithData?: Section[];

  /**
   * The side that the thumbSize will grow
   * @default right
   */
  side?: 'left' | 'right';

  /**
   * Size of dot
   * @default 10
   */
  dotSize?: number;

  /**
   * Margin between dots;
   * @default: 12
   */
  dotMargin?: number;

  /**
   * The scale that should be applied when thumb is being pressed
   * @default 1.5
   */
  thumbScaleOnPress?: number;

  /**
   * The thumb color
   * @default 'rgba(255, 255, 255, 0.9)'
   */
  thumbColor?: ColorValue;

  /**
   * Color of dots
   */
  dotColor?: ColorValue;

  /**
   * The color of the scroll bar
   * @default 'rgba(65, 64, 66, 0.9)'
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
   * Implement this method to scroll your list to the required index
   * @param index The index to scroll the list
   */
  onScrollToIndex: (index: number) => void;

  /**
   * miliseconds to debounce onScrollToIndex
   * @default 1000
   */
  debounceOnScrollToIndexDelay?: number;
};

export type FastScrollSectionDotsHandle = {
  /**
   * Call this method when the onScroll of your list changes
   * You need to calculate the percentage between 0 and 1
   * @param offsetPercentage between 0 and 1
   */
  onScrollToOffsetPercentage: (offsetPercentage: number) => void;

  /**
   * Call this method when viewable indicies changes
   * @param index The first visible index of the list
   */
  onViewableIndexChanged: (index: number) => void;
};

const FastScrollSectionDots = React.forwardRef(
  (
    {
      side = 'right',
      onScrollToIndex,
      dotSize = 10,
      thumbScaleOnPress = 1.5,
      thumbColor = 'rgba(255, 255, 255, 0.8)',
      dotColor = 'white',
      hideFastScrollIndicatorTimeout = 2000,
      scrollBarColor = 'rgba(65, 64, 66, 0.9)',
      stickyHeaderIndices,
      stickyHeaderIndicesWithData,
      dotMargin = 12,
      debounceOnScrollToIndexDelay = 1000,
    }: Props,
    forwardedRef: React.ForwardedRef<FastScrollSectionDotsHandle>
  ) => {
    const { showFastScrollBar, lockScrollBarVisibility, shown } =
      useHideFlatBar({ hideFastScrollIndicatorTimeout });
    const { style: slideStyle, onLayout: onSlideLayout } = useSlideStyle({
      shown,
      side,
    });

    const fastScrollSectionDotsBarRef =
      useRef<React.ElementRef<typeof FastScrollSectionDotsBar>>(null);

    const sections = useMemo(() => {
      return createFullSectionData({
        stickyHeaderIndices,
        stickyHeaderIndicesWithData,
      });
    }, [stickyHeaderIndices, stickyHeaderIndicesWithData]);

    // The last section reported or dragged to. It holds a list index, not the
    // section's ordinal, and is matched against the sections again when they
    // change: the app may replace them, and an old ordinal could then point
    // past the last dot. The bar also starts on it when it mounts, after a
    // list that had no sections gets some.
    const activeListIndexRef = useRef<number | undefined>(undefined);

    /** Moves the thumb to the section of the last reported list index. */
    const followActiveSection = useCallback(() => {
      if (activeListIndexRef.current === undefined) {
        return;
      }
      const section = findNearestActiveSection(
        sections,
        activeListIndexRef.current
      );
      if (section) {
        fastScrollSectionDotsBarRef.current?.onSectionChange(section);
      }
    }, [sections]);

    useEffect(followActiveSection, [followActiveSection]);

    React.useImperativeHandle(
      forwardedRef,
      (): FastScrollSectionDotsHandle => ({
        onScrollToOffsetPercentage() {
          showFastScrollBar();
        },

        onViewableIndexChanged(index: number) {
          activeListIndexRef.current = index;
          followActiveSection();
        },
      })
    );

    // The section list stays open while a finger rests on the dots.
    const holdSectionList = useCallback(
      () => fastScrollSectionFullListRef.current?.hold(true),
      []
    );
    const releaseSectionList = useCallback(
      () => fastScrollSectionFullListRef.current?.hold(false),
      []
    );

    const onHide = useCallback(() => {
      lockScrollBarVisibility(false);
    }, [lockScrollBarVisibility]);

    // The debounced call reads the callback when it fires, so it uses the
    // latest onScrollToIndex even if the app passed a new one meanwhile.
    const onScrollToIndexRef = useRef(onScrollToIndex);
    onScrollToIndexRef.current = onScrollToIndex;

    const debouncedScrollToIndex = useMemo(
      () =>
        debounce(
          debounceOnScrollToIndexDelay,
          (index: number) => {
            onScrollToIndexRef.current(index);
          },
          { atBegin: false }
        ),
      [debounceOnScrollToIndexDelay]
    );

    // Read through a ref so a new delay does not rebuild the dots' pan gesture.
    const debouncedScrollToIndexRef = useRef(debouncedScrollToIndex);
    debouncedScrollToIndexRef.current = debouncedScrollToIndex;

    // Drop a pending scroll when the delay changes or the dots unmount.
    useEffect(
      () => () => debouncedScrollToIndex.cancel(),
      [debouncedScrollToIndex]
    );

    const onSectionChange = useCallback(
      (section: SectionFullData) => {
        debouncedScrollToIndexRef.current(section.index);
        activeListIndexRef.current = section.index;

        if (section) {
          // locing the panel as we are opening the full list
          lockScrollBarVisibility(true);
          fastScrollSectionFullListRef.current?.show(section);
        }
      },
      [lockScrollBarVisibility]
    );

    const fastScrollFullListOnScrollToIndex = useCallback(
      (index: number) => {
        // as we have clicked on a item we will not wait the debounce
        // we should scroll directly, and the pending scroll of the drag must
        // not take the list back to the dragged section afterwards.
        // `upcomingOnly`: a plain cancel() disables the debounce for good, so
        // later drags would never scroll the list.
        debouncedScrollToIndex.cancel({ upcomingOnly: true });
        onScrollToIndex(index);
      },
      [debouncedScrollToIndex, onScrollToIndex]
    );

    const fastScrollSectionFullListRef =
      useRef<React.ElementRef<typeof FastScrollSectionFullList>>(null);

    if (sections.length === 0) {
      return null;
    }

    const initialSectionIndex =
      activeListIndexRef.current === undefined
        ? undefined
        : findNearestActiveSection(sections, activeListIndexRef.current)
            ?.sectionIndex;

    return (
      <View style={[styles.container]} pointerEvents={'box-none'}>
        {/* Stays mounted and slides off screen to hide, so it shows and hides
            without a render, and a hidden bar takes no touches. */}
        <Animated.View
          style={slideStyle}
          onLayout={onSlideLayout}
          collapsable={false}
          testID={DOTS_BAR_TEST_ID}
        >
          <FastScrollSectionDotsBar
            ref={fastScrollSectionDotsBarRef}
            sections={sections}
            dotSize={dotSize}
            dotMargin={dotMargin}
            thumbScaleOnPress={thumbScaleOnPress}
            thumbColor={thumbColor}
            dotColor={dotColor}
            scrollBarColor={scrollBarColor}
            onSectionChange={onSectionChange}
            onFingerDown={holdSectionList}
            onFingerUp={releaseSectionList}
            initialSectionIndex={initialSectionIndex}
          />
        </Animated.View>
        <FastScrollSectionFullList
          ref={fastScrollSectionFullListRef}
          sections={sections}
          scrollToIndex={fastScrollFullListOnScrollToIndex}
          onHide={onHide}
          backgroundColor={scrollBarColor}
        />
      </View>
    );
  }
);

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
  },
});

export default React.memo(FastScrollSectionDots);
