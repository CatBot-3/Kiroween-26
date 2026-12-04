# Requirements: tty-3d

Source brief: `docs/briefs/09-tty-3d.md`. IDs T3-1 to T3-5 come from the brief; T3-6 onward cover in-scope items without an ID. Reuses `useTtyLine` (live-audio), `useSimulatedCall` (virtual-tty) and the shared components.

## Introduction

`/device` shows a 3D model of a 1990s US desk TTY with a printer and acoustic cups, next to a desk telephone. Visitors can turn it around, look at every side, and use it: type, flip the power rocker and watch a simulated call arrive on its display and printer. A tour mode plays the same call with camera shots and captions for the demo video.

Out of scope: photoreal textures, other TTY models, run-time physics.

## Requirements

### Requirement T3-1: Physically faithful model

1. THE model SHALL use the reference dimensions (254 x 241 x 76 mm body, 50 keys in 5 rows, 20-character display, 58 mm paper, cups at the back with the handset cord on the left) within 5 mm.
2. Automated checks SHALL show that no part floats or passes through another: the devices stand on the desk, each keycap clears the key plate by its travel, the handset's ear and mouth caps rest on the cup ledges, the handset clears the printer and paper, and the coiled cord stays outside both devices and above the desk in every pose.

### Requirement T3-2: Accessible 3D view

1. Every audio event shown by the model (tones in, tones out, ring, receive muted) SHALL also have a text status outside the canvas.
2. Every control (the Calibrate view button, part buttons, power, simulate call, sounds toggle) SHALL be a labelled HTML control usable from the keyboard. (Amended 2026-12-05, see Amendments.) While the 3D view has focus, typed characters are sent and arrow keys turn the view.
3. WHEN `prefers-reduced-motion` is set, camera moves SHALL jump instead of animating, and lights SHALL stay steady instead of flashing. No effect flashes more than 3 times per second.
4. ON a screen 375 px wide, THE page SHALL not scroll sideways, the opening view SHALL show the whole TTY and telephone, and the 3D keys SHALL work by touch. (Added 2026-12-04, see Amendments.)

### Requirement T3-3: Device sounds

1. THE page SHALL synthesize key press and release clicks, the rocker switch, the printer, the phone ring and the handset going into and out of the cups. No recorded or third-party sound files.
2. No device sound SHALL decode as a TTY character with the GhostLine decoder.
3. WHILE the microphone is live, the printer and ring sounds SHALL be muted, so they cannot disturb reception.
4. A labelled toggle SHALL turn device sounds off. TTY tones are not affected by it.

### Requirement T3-4: Graceful fallback and cost

1. WHEN WebGL is unavailable, THE page SHALL show a text description of each part and keep the simulated call usable.
2. three.js SHALL load only when `/device` or the home page `/` is opened, and on the home page only after its hero text has rendered. Opening any other route SHALL NOT load it. (Amended 2026-12-04, see Amendments.)

### Requirement T3-5: Visual review

1. A script SHALL render the model from the front, back, left, right, top, underside and a three-quarter view, and the screenshots SHALL be reviewed before release.

### Requirement T3-6: Live device

1. THE display SHALL show the last 20 characters of the call in a 5x7 dot-matrix style.
2. THE printer SHALL print the call 24 characters per line, the caller in capitals and the local user in lowercase.
3. Keys SHALL move when a character is sent, from a click, the physical keyboard or the simulated reply.
4. THE ring flasher SHALL light while the phone rings; the signal light SHALL light while tones are received; the power light SHALL light while the device is on.
5. WHEN a simulated call starts, the phone SHALL ring, then the handset SHALL move from the telephone to the cups; WHEN the call ends it SHALL go back.

### Requirement T3-7: Tour for the demo video

1. `/device?tour` SHALL fill the window with the model, hide the site chrome, and play the simulated call with camera shots and captions synced to the call's progress.

## Amendments

### 2026-12-04: T3-2.4 small screens

The owner's kickoff for lane 3d asked for `/device` to be shippable on small screens, but no requirement said what that means. T3-2.4 records what is built and checked (device-375 in `tools/e2e/device-check.mjs`). It adds no feature: the tech steering already makes phones best-effort. The proposed decision row is in the lane's WORKLOG notes.

### 2026-12-04: T3-4.2 three.js on the home page (site-flow)

The site-flow redesign (brief 10, `.kiro/specs/site-flow/`, SF-3) puts the 3D TTY on the home page: one canvas carries the scroll story and becomes the simulator. T3-4.2 said three.js loads only on `/device`; it now also loads on `/`, after the hero text has rendered, so the hero is readable before the 3D chunk arrives. Every other route (`/decode`, `/live`, `/tty`, `/medium`, `/lab`) still never loads it. The check `device-lazy` starts from `/decode` instead of `/` and still checks those routes; site-flow's `home-lazy` checks that the hero heading is in the page before three.js loads. `scene.ts` gains an opt-in stage mode used only by the home page (site-flow design); `/device` constructs the scene as before, so T3-1 to T3-7 are unchanged there. Decision 26.
### 2026-12-05: T3-2.2 one view button (decision 32)
The owner asked for fewer controls on `/device`: the view buttons Front, Back, Left, Right, Top and Underside and the "Put the handset in the cups / on the phone" button are removed, and the Three-quarter button stays as **Calibrate**, which returns to the opening view (the Home key does the same). The Labels toggle and the part buttons stay. The handset still moves when clicked on the model and during the simulated call (T3-6.5); there is no keyboard control for moving it by hand any more. T3-5.1 is unchanged: `tools/e2e/device-shots.mjs` still renders all seven views. Checks: `device-reduced-motion` now jumps to a part and back with Calibrate instead of using the Back button; `device-handset-keyboard` is replaced by `device-calibrate-keyboard` (only Calibrate and Labels in Views, no handset button, Calibrate from the keyboard returns to the opening view).
