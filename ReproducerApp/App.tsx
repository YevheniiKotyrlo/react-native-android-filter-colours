/**
 * A red box whose `filter` is the list in filter.json, centred on a white screen. reproduce-android.sh writes the list
 * it is given to filter.json and reads the colour at the box's centre once the app logs that the box is drawn.
 *
 * @format
 */

import { useEffect } from 'react';
import { type FilterFunction, StyleSheet, View } from 'react-native';
import filterList from './filter.json';

const filter = filterList as ReadonlyArray<FilterFunction>;

function App() {
  useEffect(() => {
    // The frame after the next one has the box on the screen.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        console.log(`filter box drawn: ${JSON.stringify(filter)}`),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <View style={styles.screen}>
      <View style={[styles.box, { filter }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgb(255, 255, 255)',
  },
  box: {
    width: 200,
    height: 200,
    backgroundColor: 'rgb(255, 0, 0)',
  },
});

export default App;
