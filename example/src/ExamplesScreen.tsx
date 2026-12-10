import React from 'react';
import { StatusBar, StyleSheet, FlatList, Text, Pressable } from 'react-native';
import type { StackNavigationProp } from '@react-navigation/stack';
import { useNavigation } from '@react-navigation/native';

import { DebugButton } from './Debug';
import type { RootStackParamList } from './screens';

interface ExampleItem {
  title: string;
  destination: keyof RootStackParamList;
}

export const ExamplesScreen = () => {
  const { navigate } =
    useNavigation<StackNavigationProp<RootStackParamList, 'Examples'>>();

  const onDebugButton = () => {
    navigate('Debug');
  };

  const data: ExampleItem[] = [
    { title: 'Categories', destination: 'Categories' },
    { title: 'Performance', destination: 'Performance' },
    { title: 'StaleCallback', destination: 'StaleCallback' },
    { title: 'DotsLayout', destination: 'DotsLayout' },
    { title: 'MemoryLeak', destination: 'MemoryLeak' },
    { title: 'ReplaceSections', destination: 'ReplaceSections' },
    { title: 'IndicatorCost', destination: 'IndicatorCost' },
    { title: 'IndicatorBounce', destination: 'IndicatorBounce' },
    { title: 'IndicatorGrab', destination: 'IndicatorGrab' },
    { title: 'IndicatorTimeoutZero', destination: 'IndicatorTimeoutZero' },
    { title: 'IndicatorOnUI', destination: 'IndicatorOnUI' },
  ];
  return (
    <>
      <StatusBar barStyle="dark-content" />
      <FlatList
        testID="ExamplesFlatList"
        keyExtractor={(item) => item.destination}
        data={data}
        renderItem={({ item }) => (
          <Pressable
            style={styles.row}
            onPress={() => {
              navigate(item.destination);
            }}
            testID={item.title}
          >
            <Text style={styles.rowTitle}>{item.title}</Text>
          </Pressable>
        )}
      />
      <DebugButton onPress={onDebugButton} />
    </>
  );
};

const styles = StyleSheet.create({
  row: {
    padding: 16,
    backgroundColor: '#FFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EFEFEF',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  rowTitle: {
    fontSize: 18,
  },
});
