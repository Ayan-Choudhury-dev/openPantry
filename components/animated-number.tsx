import React from 'react';
import { Animated, type TextProps } from 'react-native';

/**
 * A number that gives a quick spring "pop" when its value changes — snappy
 * feedback for +/- steppers without being a flourish. Uses RN's native-driver
 * Animated rather than Reanimated so mounted list rows carry no worklets.
 */
export function AnimatedNumber({ value, style, ...rest }: { value: number } & TextProps) {
  const scale = React.useRef(new Animated.Value(1)).current;
  const prev = React.useRef(value);

  React.useEffect(() => {
    if (prev.current !== value) {
      prev.current = value;
      scale.setValue(0.6);
      Animated.spring(scale, {
        toValue: 1,
        damping: 14,
        stiffness: 320,
        mass: 0.5,
        useNativeDriver: true,
      }).start();
    }
  }, [value, scale]);

  return (
    <Animated.Text style={[style, { transform: [{ scale }] }]} {...rest}>
      {value}
    </Animated.Text>
  );
}
