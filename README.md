# RC Drift

Drive an RC drift car on your real floor with a Meta Quest 3. It runs in the Quest browser using WebXR, so there is nothing to install on the headset.

**[Play it now: parthikb.github.io/rc-drift](https://parthikb.github.io/rc-drift/)**

Open that link in your Quest browser, press **Drive on my floor**, then point at the floor and pull the right trigger. On a computer, the same link opens a preview you can drive with the keyboard.

![A blue RC car drifting across a wooden floor in the computer preview, leaving smoke and tyre marks](screenshot.jpg)

## Run it from your computer

You need Python 3 and OpenSSL on your computer, and a Quest on the same Wi-Fi.

```bash
python3 start.py
```

1. In the Quest browser, open the `https://…:8443` address it prints.
2. The browser warns about the certificate, because your computer made its own. Choose **Advanced**, then **Proceed**.
3. Press **Drive on my floor**, point at the floor and pull the right trigger.

For walls and furniture, run **Space setup** in the Quest settings first.

To try it without a headset, open `http://localhost:8080` on your computer. `python3 start.py --local` keeps the game off your network.

## Controls

| Quest | Keyboard | Action |
|---|---|---|
| Right trigger | W | Throttle |
| Left trigger | S | Brake, then reverse |
| Either stick | A, D | Steer |
| Right grip | Space | Handbrake |
| A | C | Drop a cone |
| B | R | Move the car (keyboard: reset) |
| X | P | Change paint |
| Y | | Change size |
| Press left stick | | Show or hide the controls |

To drift, build some speed, steer, and stay on the throttle. The car counter-steers for you, like the gyro in a real RC drift car.

## How it works

| File | What it does |
|---|---|
| `app/physics.js` | Tyre grip, weight transfer, steering gyro and wall collisions |
| `app/car.js` | The car and cone models, built in code |
| `app/effects.js` | Tyre marks, smoke and synthesised sound |
| `app/room.js` | Turns the headset's room scan into walls, and hides the car behind furniture |
| `app/main.js` | Controls, scoring, AR session and the computer preview |
| `start.py` | Serves the game over https, which WebXR needs |

Handling is set by the `TUNE` values at the top of `app/physics.js`. [Three.js](https://threejs.org) loads from a CDN, so the headset needs internet access.

## Test

```bash
node --test test/*.mjs
```
