import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { DebugScreen } from './Debug';
import type { RootStackParamList } from './screens';
import Categories from './category/Categories';
import { ExamplesScreen } from './ExamplesScreen';
import Performance from './performance/Performance';
import StaleCallback from './staleCallback/StaleCallback';
import DotsLayout from './dotsLayout/DotsLayout';
import MemoryLeak from './memoryLeak/MemoryLeak';
import ReplaceSections from './replaceSections/ReplaceSections';
import IndicatorCost from './indicatorCost/IndicatorCost';
import IndicatorBounce from './indicatorBounce/IndicatorBounce';
import IndicatorGrab from './indicatorGrab/IndicatorGrab';
import IndicatorTimeoutZero from './indicatorTimeoutZero/IndicatorTimeoutZero';
import IndicatorOnUI from './indicatorOnUI/IndicatorOnUI';

const Stack = createStackNavigator<RootStackParamList>();

const NavigationTree = () => {
  return (
    <NavigationContainer>
      <Stack.Navigator>
        <Stack.Group>
          <Stack.Screen name="Examples" component={ExamplesScreen} />
          <Stack.Screen name="Categories" component={Categories} />
          <Stack.Screen name="Performance" component={Performance} />
          <Stack.Screen name="StaleCallback" component={StaleCallback} />
          <Stack.Screen name="DotsLayout" component={DotsLayout} />
          <Stack.Screen name="MemoryLeak" component={MemoryLeak} />
          <Stack.Screen name="ReplaceSections" component={ReplaceSections} />
          <Stack.Screen name="IndicatorCost" component={IndicatorCost} />
          <Stack.Screen name="IndicatorBounce" component={IndicatorBounce} />
          <Stack.Screen name="IndicatorGrab" component={IndicatorGrab} />
          <Stack.Screen
            name="IndicatorTimeoutZero"
            component={IndicatorTimeoutZero}
          />
          <Stack.Screen name="IndicatorOnUI" component={IndicatorOnUI} />
        </Stack.Group>

        <Stack.Group screenOptions={{ presentation: 'modal' }}>
          <Stack.Screen name="Debug" component={DebugScreen} />
        </Stack.Group>
      </Stack.Navigator>
    </NavigationContainer>
  );
};

export default NavigationTree;
