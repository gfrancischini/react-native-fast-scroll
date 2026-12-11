import React, { useCallback, useRef, useState } from 'react';
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FlashList, FlashListRef } from '@shopify/flash-list';
import Animated, {
  scrollTo,
  useAnimatedRef,
  useDerivedValue,
  useScrollViewOffset,
  useSharedValue,
} from 'react-native-reanimated';
import { FastScrollIndicator } from 'react-native-fast-scroll';

/**
 * Drives `FastScrollIndicator` from the JS thread or from the UI thread, and
 * blocks the JS thread on demand.
 *
 * - **JS thread:** the handle's `onScrollToOffsetPercentage` from `onScroll`,
 *   and `scrollToOffsetPercentage` calling the list's `scrollToOffset`.
 * - **UI thread:** wired as in the README, with `scrollOffsetPercentage` from
 *   `useScrollViewOffset` and `scrollToOffsetPercentageOnUI` calling `scrollTo`
 *   on the list's native scroll view.
 *
 * Tap "Block JS", then fling the list and drag the thumb. On the JS thread the
 * thumb stays put and a drag does not scroll the list until the JS thread is
 * free. On the UI thread the thumb follows the fling and a drag scrolls the
 * list; the rows stay blank until then, since the list renders them on JS.
 * The indicator sits on the left so the list's own scroll bar, on the right,
 * shows where the list is while its rows are blank.
 *
 * The bar hides 2 s after the list stops, the default. Let it hide, tap
 * "Block JS", then fling the list: on the UI thread the bar slides in at once,
 * on the JS thread only once the JS thread is free.
 */

type Mode = 'js' | 'ui';

const ROWS = Array.from({ length: 200 }, (_, i) => i);
const ROW_HEIGHT = 44;
const BLOCK_MS = 6000;
const THUMB = { width: 10, height: 60, borderRadius: 5 };

const busyFor = (ms: number) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    // A heavy screen that holds the JS thread.
  }
};

const IndicatorOnUI = () => {
  const [mode, setMode] = useState<Mode>('ui');
  const [blocking, setBlocking] = useState(false);

  const indicatorRef =
    useRef<React.ElementRef<typeof FastScrollIndicator>>(null);
  const listRef = useRef<FlashListRef<number> | null>(null);

  // JS thread
  const scrollableHeight = useRef(0);
  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (mode !== 'js') {
        return;
      }
      const { contentOffset, contentSize, layoutMeasurement } =
        event.nativeEvent;
      scrollableHeight.current = Math.max(
        0,
        contentSize.height - layoutMeasurement.height
      );
      indicatorRef.current?.onScrollToOffsetPercentage(
        scrollableHeight.current > 0
          ? contentOffset.y / scrollableHeight.current
          : 0
      );
    },
    [mode]
  );
  const scrollToOffsetPercentage = useCallback((offsetPercentage: number) => {
    listRef.current?.scrollToOffset({
      offset: offsetPercentage * scrollableHeight.current,
      animated: false,
    });
  }, []);

  // UI thread, as in the README
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollOffset = useScrollViewOffset(scrollRef);
  const contentHeight = useSharedValue(0);
  const listHeight = useSharedValue(0);
  const scrollOffsetPercentage = useDerivedValue(() => {
    const scrollable = contentHeight.value - listHeight.value;
    return scrollable > 0 ? scrollOffset.value / scrollable : 0;
  });
  const scrollToOffsetPercentageOnUI = useCallback(
    (offsetPercentage: number) => {
      'worklet';
      const scrollable = Math.max(0, contentHeight.value - listHeight.value);
      scrollTo(scrollRef, 0, offsetPercentage * scrollable, false);
    },
    [contentHeight, listHeight, scrollRef]
  );

  // The list gets the animated ref itself: on the New Architecture Reanimated
  // reaches the list's native scroll view through `getNativeScrollRef()`. It
  // has to be attached as the list mounts, since `useScrollViewOffset` reads
  // it in an effect. The JS path keeps its own ref to the list.
  const setListRef = useCallback(
    (list: FlashListRef<number> | null) => {
      listRef.current = list;
      scrollRef(list as unknown as Animated.ScrollView);
    },
    [scrollRef]
  );

  const blockJs = useCallback(() => {
    setBlocking(true);
    // Let the label render before the JS thread stops.
    setTimeout(() => {
      busyFor(BLOCK_MS);
      setBlocking(false);
    }, 100);
  }, []);

  return (
    <View style={styles.container}>
      <View style={styles.panel}>
        <Text style={styles.report}>
          Indicator on the {mode === 'ui' ? 'UI' : 'JS'} thread.{' '}
          {blocking ? `JS thread blocked for ${BLOCK_MS / 1000} s` : 'JS free'}
        </Text>
        <View style={styles.buttons}>
          <Pressable
            style={styles.button}
            onPress={() => setMode(mode === 'ui' ? 'js' : 'ui')}
          >
            <Text style={styles.buttonText}>
              Use {mode === 'ui' ? 'JS' : 'UI'} thread
            </Text>
          </Pressable>
          <Pressable style={styles.button} onPress={blockJs}>
            <Text style={styles.buttonText}>Block JS</Text>
          </Pressable>
        </View>
      </View>
      <View style={styles.listContainer}>
        <FlashList
          ref={setListRef}
          data={ROWS}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onContentSizeChange={(_width, height) => {
            contentHeight.value = height;
          }}
          onLayout={(event) => {
            listHeight.value = event.nativeEvent.layout.height;
          }}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <Text>Row {item + 1}</Text>
            </View>
          )}
        />
        <View style={styles.indicator}>
          {mode === 'ui' ? (
            <FastScrollIndicator
              key="ui"
              side="left"
              scrollOffsetPercentage={scrollOffsetPercentage}
              scrollToOffsetPercentageOnUI={scrollToOffsetPercentageOnUI}
              thumbSize={THUMB}
              thumbColor={'#1F3A5F'}
              scrollBarColor={'rgba(31, 58, 95, 0.12)'}
            />
          ) : (
            <FastScrollIndicator
              key="js"
              side="left"
              ref={indicatorRef}
              scrollToOffsetPercentage={scrollToOffsetPercentage}
              thumbSize={THUMB}
              thumbColor={'#8A2B2B'}
              scrollBarColor={'rgba(138, 43, 43, 0.12)'}
            />
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  panel: { padding: 12, backgroundColor: '#1F3A5F' },
  report: { color: 'white', fontSize: 14 },
  buttons: { flexDirection: 'row', marginTop: 8 },
  button: {
    marginRight: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 4,
    backgroundColor: 'white',
  },
  buttonText: { color: '#1F3A5F', fontWeight: '600' },
  listContainer: { flex: 1 },
  row: {
    height: ROW_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ddd',
  },
  indicator: { position: 'absolute', top: 0, bottom: 0, left: 1 },
});

export default IndicatorOnUI;
