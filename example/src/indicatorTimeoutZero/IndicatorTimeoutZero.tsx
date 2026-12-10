import React, { useCallback, useRef, useState } from 'react';
import {
  Button,
  NativeScrollEvent,
  NativeSyntheticEvent,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FlashList, FlashListRef } from '@shopify/flash-list';
import { FastScrollIndicator } from 'react-native-fast-scroll';

/**
 * Turns `FastScrollIndicator`'s `hideFastScrollIndicatorTimeout` to 0 just as
 * the bar hides. A timeout of 0 keeps the bar on screen for good.
 *
 * When the timeout elapses, the UI thread decides to hide the bar and sends
 * the call that hides it to the JS thread. "Run" shows the bar, then keeps the
 * JS thread busy across that moment and renders the indicator with a timeout
 * of 0 right after it, so the render runs before the waiting call. The bar
 * must stay on screen, and keep following the list when it scrolls.
 */

const ROWS = Array.from({ length: 2000 }, (_, i) => i);
const ROW_HEIGHT = 44;
const TIMEOUT = 2000;
const THUMB = { width: 10, height: 60, borderRadius: 5 };

const busyUntil = (time: number) => {
  while (Date.now() < time) {
    // The work a heavy screen does on the JS thread.
  }
};

const IndicatorTimeoutZero = () => {
  const indicatorRef =
    useRef<React.ElementRef<typeof FastScrollIndicator>>(null);
  const listRef = useRef<FlashListRef<number>>(null);
  const scrollableHeight = useRef(0);
  const offsetPercentage = useRef(0);
  const [timeout, setHideTimeout] = useState(TIMEOUT);
  const [run, setRun] = useState(0);
  const [running, setRunning] = useState(false);

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } =
        event.nativeEvent;
      scrollableHeight.current = Math.max(
        0,
        contentSize.height - layoutMeasurement.height
      );
      offsetPercentage.current =
        scrollableHeight.current > 0
          ? contentOffset.y / scrollableHeight.current
          : 0;
      indicatorRef.current?.onScrollToOffsetPercentage(
        offsetPercentage.current
      );
    },
    []
  );

  const scrollToOffsetPercentage = useCallback((percentage: number) => {
    listRef.current?.scrollToOffset({
      offset: percentage * scrollableHeight.current,
      animated: false,
    });
  }, []);

  const start = useCallback(() => {
    // Shows the bar: it hides TIMEOUT ms from now.
    indicatorRef.current?.onScrollToOffsetPercentage(offsetPercentage.current);
    const shownAt = Date.now();
    setRunning(true);
    // Busy from just before the bar hides to just after, so that its hide
    // and the render below wait for the JS thread together.
    setTimeout(() => busyUntil(shownAt + TIMEOUT + 150), TIMEOUT - 100);
    setTimeout(() => {
      setHideTimeout(0);
      setRunning(false);
    }, TIMEOUT + 50);
  }, []);

  const reset = useCallback(() => {
    setHideTimeout(TIMEOUT);
    setRun((count) => count + 1);
  }, []);

  return (
    <View style={styles.container}>
      <View style={styles.panel}>
        <Text style={styles.report}>
          hideFastScrollIndicatorTimeout: {timeout}
          {timeout === 0 ? ' (the bar must stay on screen)' : ''}
        </Text>
        <View style={styles.buttons}>
          <Button
            title={running ? 'Running…' : 'Run'}
            onPress={start}
            disabled={running || timeout === 0}
          />
          <Button title="Reset" onPress={reset} />
        </View>
      </View>
      <View style={styles.listContainer}>
        <FlashList
          ref={listRef}
          data={ROWS}
          onScroll={onScroll}
          scrollEventThrottle={16}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <Text>Row {item + 1}</Text>
            </View>
          )}
        />
        <View style={styles.indicator}>
          <FastScrollIndicator
            key={run}
            ref={indicatorRef}
            scrollToOffsetPercentage={scrollToOffsetPercentage}
            thumbSize={THUMB}
            thumbColor={'#1F3A5F'}
            scrollBarColor={'rgba(31, 58, 95, 0.12)'}
            hideFastScrollIndicatorTimeout={timeout}
          />
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  panel: { padding: 12, backgroundColor: '#1F3A5F' },
  report: { color: 'white', fontSize: 14 },
  buttons: { flexDirection: 'row', gap: 12, marginTop: 8 },
  listContainer: { flex: 1 },
  row: {
    height: ROW_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ddd',
  },
  indicator: { position: 'absolute', top: 0, bottom: 0, right: 1 },
});

export default IndicatorTimeoutZero;
