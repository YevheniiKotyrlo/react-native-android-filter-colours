# React Native Android: the colour a `filter` list draws over a red box

`ReproducerApp/App.tsx` draws a 200 × 200 `rgb(255, 0, 0)` box, centred on a white screen, with the `filter` list in
`ReproducerApp/filter.json`: `[{"invert":1},{"sepia":1}]`.

CSS applies the functions in the order written: `invert(1)` turns the red to `rgb(0, 255, 255)`, and `sepia(1)` turns
that to `rgb(244, 218, 170)`. In reverse order, `sepia(1)` first and `invert(1)` after it, the box is
`rgb(155, 166, 186)`.

## Steps

```sh
cd ReproducerApp
yarn install
yarn android
```

The box shows `rgb(155, 166, 186)`, a grey blue, where `rgb(244, 218, 170)`, a light tan, is expected.

## The script

`reproduce-android.sh` runs the same on the device adb is attached to (`ANDROID_SERIAL` names one of several), with
the `filter` list given as its one argument in React Native's object notation, `[{"invert":1},{"sepia":1}]` when none is
given:

```sh
./reproduce-android.sh '[{"invert":1},{"sepia":1}]'
```

It writes the list to `ReproducerApp/filter.json`, builds and installs the release app, launches it, and reads the
colour at the box's centre from a screenshot. `read-colour.mjs` computes the colour the list gives in the order
written, as [CSS Filter Effects](https://drafts.fxtf.org/filter-effects-1/#filter-functions) defines each function, and
the colours of two other orders: the list reversed, for a list of colour functions alone, and the list without the
functions before a blur of 0.5 or less, on Android 12 and later. The script exits 0 when the box shows the order
written, 1 when it shows one of the other two, and 2 when a step fails, the list draws the same colour either way, or
the box shows another colour. It leaves the screenshot in `ReproducerApp/tmp/`.
