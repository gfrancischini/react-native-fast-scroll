# react-native-fast-scroll

Fast Scroll implementation over Flashlist for react native

![Show Case](./doc/assets/showcase.gif)

## Installation

```sh
yarn add react-native-fast-scroll
```

## Requirements

The package's peer dependencies:

1. `react-native-gesture-handler` >= 2.8
2. `react-native-reanimated` >= 2.12
3. `react-native-redash`
4. `@shopify/flash-list`

## Usage of the FastScroll Indicator

The indicator works with offsets from 0 (the top of the list) to 1 (its end),
over the height the list can scroll: its content minus its own height.

```js
import { FastScrollIndicator } from 'react-native-fast-scroll';

// ...

const contentHeight = useRef(0);
const listHeight = useRef(0);
const scrollableHeight = () =>
  Math.max(0, contentHeight.current - listHeight.current);

// The thumb was dragged: scroll the list.
const scrollToOffsetPercentage = (offsetPercentage: number) => {
  flashListRef.current?.scrollToOffset({
    offset: offsetPercentage * scrollableHeight(),
    animated: false,
  });
};

// The list scrolled: move the thumb.
const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
  const scrollable = scrollableHeight();
  const offsetPercentage =
    scrollable > 0 ? event.nativeEvent.contentOffset.y / scrollable : 0;
  fastScrollIndicatorRef.current?.onScrollToOffsetPercentage(
    offsetPercentage
  );
  fastScrollSectionDotsRef.current?.onScrollToOffsetPercentage(
    offsetPercentage
  );
};

<FlashList
  ref={flashListRef}
  onScroll={onScroll}
  onContentSizeChange={(_width, height) => (contentHeight.current = height)}
  onLayout={(event) => (listHeight.current = event.nativeEvent.layout.height)}
  // ...
/>

<FastScrollIndicator
  scrollToOffsetPercentage={scrollToOffsetPercentage}
  hideFastScrollIndicatorTimeout={2000}
  side={'right'}
  ref={fastScrollIndicatorRef}
  thumbColor={'rgba(65, 64, 66, 0.6)'}
  scrollBarColor={'transparent'}
/>
```

### Keeping the indicator on the UI thread

The example above crosses to the JS thread twice: on every scroll frame to move
the thumb, and on every drag frame to scroll the list. A busy JS thread then
makes the thumb lag behind the list and the list lag behind the finger. To keep
both on the UI thread, give the indicator the scroll position as a shared value
and a worklet that scrolls the list:

- `scrollOffsetPercentage`: a `SharedValue<number>` from 0 to 1. The thumb
  follows it. The handle's `onScrollToOffsetPercentage` still works alongside.
- `scrollToOffsetPercentageOnUI`: a worklet called on the UI thread while the
  thumb is dragged. Pass it instead of `scrollToOffsetPercentage`.

```js
import { useCallback } from 'react';
import {
  scrollTo,
  useAnimatedRef,
  useDerivedValue,
  useScrollViewOffset,
  useSharedValue,
} from 'react-native-reanimated';

const scrollRef = useAnimatedRef();
const scrollOffset = useScrollViewOffset(scrollRef);
const contentHeight = useSharedValue(0);
const listHeight = useSharedValue(0);

const scrollOffsetPercentage = useDerivedValue(() => {
  const scrollable = contentHeight.value - listHeight.value;
  return scrollable > 0 ? scrollOffset.value / scrollable : 0;
});

// Keep it stable: the indicator rebuilds its pan gesture when it changes.
const scrollToOffsetPercentageOnUI = useCallback((offsetPercentage: number) => {
  'worklet';
  const scrollable = Math.max(0, contentHeight.value - listHeight.value);
  scrollTo(scrollRef, 0, offsetPercentage * scrollable, false);
}, [contentHeight, listHeight, scrollRef]);

<Animated.ScrollView
  ref={scrollRef}
  scrollEventThrottle={16}
  onContentSizeChange={(_width, height) => (contentHeight.value = height)}
  onLayout={(event) => (listHeight.value = event.nativeEvent.layout.height)}
  // ...
/>

<FastScrollIndicator
  scrollOffsetPercentage={scrollOffsetPercentage}
  scrollToOffsetPercentageOnUI={scrollToOffsetPercentageOnUI}
  // ...
/>
```

With a FlashList on the New Architecture, give the animated ref to the list
itself (`<FlashList ref={scrollRef} />`): Reanimated reaches the list's native
scroll view through its `getNativeScrollRef()`. Attach it as the list mounts,
not later from an effect, because `useScrollViewOffset` reads it when it mounts.

## Usage of the FastScroll Section Tab

```js
import { FastScrollSectionTab } from 'react-native-fast-scroll';

// ...

  const onScrollToIndex = (index: number) => {
    flashListRef.current?.scrollToIndex({
      index,
      animated: true,
    });
  };


<FastScrollSectionTab
    ref={fastScrollSectionTabRef}
    onScrollToIndex={onScrollToIndex}
    stickyHeaderIndicesWithData={stickyHeaderIndicesWithData}
/>
```

## Contributing

See the [contributing guide](CONTRIBUTING.md) to learn how to contribute to the repository and the development workflow.

## License

MIT

---

Made with [create-react-native-library](https://github.com/callstack/react-native-builder-bob)
