# Brief 09: tty-3d

**Goal.** Most hearing people, and most judges, have never seen a TTY. A 3D model of a real 1990s desk TTY shows what the device is: a keyboard, a one-line display, a paper printer and two rubber acoustic cups that the telephone handset sits in. The model is interactive in the app and has a scripted tour for the demo video.

## Reference

The model follows the published specifications of a typical US desk TTY with a printer (Ultratec Superprint 4425 user guide, sixth edition, 2002):

- Size 10 x 9.5 x 3 in (254 x 241 x 76 mm), 1.7 kg.
- 50 keys in 5 rows; arrow keys marked SK and GA beside the space bar; function labels above the number row.
- 20-character blue-green vacuum-fluorescent display, 6 mm character height.
- Thermal printer between the cups, 58 mm paper, 24 characters per line. It prints the other person in capitals and you in lowercase.
- Acoustic cups at the back. The handset goes in with the cord on the left. Ring flasher, signal light and power light left of the display; ON/OFF rocker right of it.
- Back: AC adapter jack and two telephone jacks. Underneath: battery compartment.

No logos or trademarks appear on the model (submission rule on third-party trademarks).

## In scope

- `/device` route with a real-time 3D model (three.js, MIT): the TTY, a desk telephone, the coiled handset cord and a desk.
- Every side can be inspected: orbit, zoom, and buttons for front, back, left, right, top, underside and each part.
- The model is live: the display shows the call, the printer prints it, keys move when characters are sent, lights follow the line state, the handset moves from the phone to the cups when a call is answered.
- Interaction: click keys or type to send tones, flip the rocker, run the simulated call (reuses the virtual-tty script).
- Device sounds, synthesized on the device: key clicks, rocker switch, printer, phone ring, handset in and out of the cups. No recorded or third-party sound files. Real TTYs make no confirmation beeps, so none are added.
- Tour mode (`/device?tour`) for the demo video: full-window canvas, camera shots and captions synced to the simulated call.

## Out of scope

Photoreal textures, other TTY models, physics simulation at run time.

## Acceptance criteria (draft)

- T3-1 Dimensions and layout match the reference within 5 mm; automated checks find no part floating or passing through another (handset in cups, keys over the plate, cord outside both devices and above the desk).
- T3-2 Every audio event in the 3D view has a visual equivalent; every control has a screen-reader label and works from the keyboard; reduced motion turns off camera animation and flashing.
- T3-3 Device sounds cannot be decoded as TTY characters, and the printer sound is muted while the microphone is live.
- T3-4 Without WebGL the page still explains the device in text and the rest of the app is unaffected; three.js loads only on `/device`.
- T3-5 Screenshots from every side are reviewed before release.

## Prompt for Kiro

> Create a Requirements-First feature spec named `tty-3d` from the attached brief `docs/briefs/09-tty-3d.md`. Reuse `useTtyLine`, `useSimulatedCall` and the live-audio components. Keep the brief's IDs (T3-1 ... T3-5).
