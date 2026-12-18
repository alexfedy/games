---
name: natural-animation
description: Design and implement UI/UX motion that feels natural, intuitive, and smooth. Use when adding, reviewing, or tuning animations, transitions, gestures, micro-interactions, springs, easing, durations, or game-style feedback ("game feel") in web, iOS/SwiftUI, Android/Compose, or game UI.
---

# Natural Animation

Motion should communicate (status, causality, spatial relationships), never decorate. Natural motion obeys physics people already know: things accelerate, decelerate, have weight, and respond immediately to touch.

## Workflow
1. **Define the purpose.** Name what the motion tells the user (feedback, orientation, continuity, attention). If none, remove it.
2. **Classify the motion**: micro-feedback, state change, enter/exit, on-screen move, gesture-driven, or hero/large transition.
3. **Pick the model**: spring for interactive/gesture/interruptible motion; curve + duration for fixed, scripted transitions.
4. **Apply the defaults below**, then adjust for distance, size, and velocity.
5. **Handle interruption, reduced motion, and performance.**
6. **Review with the checklist**, preferably playing it at slow speed and real speed on a real device.

## Duration defaults
| Motion type | Duration |
|---|---|
| Micro-feedback (press, toggle, checkbox, icon swap) | 100-150 ms |
| Small UI (tooltip, dropdown, hover) | 150-250 ms |
| Standard transition (menu, card, modal, drawer) | 200-400 ms |
| Large/complex (hero, onboarding, full-screen) | 400-500 ms; rarely longer |

- Most UI motion stays under ~300 ms; anything near 500 ms starts to feel slow.
- Scale duration with distance and element size: small area = short, large traverse = longer.
- Exits are ~20% faster than entrances (the user has already moved on).
- Never block input while animating.

## Easing
- **Enter / appear**: ease-out (decelerate): starts fast, lands softly. Reacts instantly.
- **Exit / disappear**: ease-in (accelerate), short. Or fade quickly.
- **Move/morph between two on-screen positions**: ease-in-out, kept short.
- **Never linear** for movement (looks mechanical); linear is fine only for opacity/color fades, progress bars, and continuous loops.
- Asymmetric curves feel natural: snappy takeoff, very soft landing (e.g. Material "emphasized": about 500 ms on-screen, 400 ms enter decelerate, 200 ms exit accelerate; "standard": 300/250/200 ms).
- Reasonable CSS: ease-out `cubic-bezier(0.22, 1, 0.36, 1)`; standard `cubic-bezier(0.4, 0, 0.2, 1)`; accelerate `cubic-bezier(0.4, 0, 1, 1)`.

## Springs (Apple-style default for interaction)
- Springs are defined by physics (stiffness/damping or duration + bounce), not a fixed clock, so they preserve velocity and can be interrupted/retargeted smoothly.
- Use springs for drags, flicks, sheets, toggles, anything the user can reverse mid-flight.
- **When unsure, use bounce 0** (critically damped). SwiftUI's default `.smooth` has no bounce and ~0.5 s perceptual duration; `.snappy` is a small bounce; `.bouncy` more.
- Add bounce only to playful, low-stakes moments or when the gesture itself carried momentum. Match the animation's energy to the gesture's velocity.
- On gesture release, start the spring from the finger's velocity so there is no visible jump.
- SwiftUI: `.animation(.smooth, value: x)`, `withAnimation(.snappy)`, `.spring(duration: 0.4, bounce: 0)`. Compose: `spring(dampingRatio, stiffness)`. Web: Motion/Framer `type: "spring"`, or CSS `linear()` generated from a spring.

## Principles from classic and game animation
- **Anticipation**: a small pre-move (button dips on press, pull-to-refresh stretch) readies the user. Keep it subtle in UI.
- **Follow-through & overlap**: secondary elements settle slightly after the primary (stagger children 20-50 ms apart; cap total stagger under ~300 ms).
- **Squash & stretch**: slight scale change on press (about 0.96-0.98) or on impact conveys weight/elasticity. Preserve volume feel; keep subtle.
- **Arcs**: natural motion curves; for large moves (FAB to dialog, shared element) prefer a gentle arc over a straight line.
- **Timing conveys weight**: heavy = slower start/stop; light = quick.
- **Staging**: dim/blur background, one focal motion at a time.
- **Exaggeration**: in UI keep it restrained; in games and celebratory moments more is OK.
- **Game feel ("juice")**: immediate response (acknowledge input within ~1 frame/under 100 ms), layered feedback (visual + sound + haptic), hit-stop/screen shake for impact, easing on camera and UI. Reserve intensity for rare, meaningful events or it becomes noise. Provide settings to reduce shake/flash.

## Intuition and continuity
- **Direct manipulation**: content follows the finger 1:1; rubber-band (resistance) at limits instead of hard stops.
- **Spatial consistency**: things exit the way they came in; navigation forward = new content from the trailing side; sheets slide from where they're triggered.
- **Shared-element / morph transitions** maintain context (origin to destination) better than cross-fades.
- **Origin-aware**: popovers/menus scale from their trigger point, not from center.
- **Consistency**: define motion tokens (durations, easings, springs) once and reuse; same action = same motion everywhere.
- **Interruptible and reversible**: every animation can be cancelled or reversed mid-way without snapping.
- **Optimistic feedback**: respond to input before the network does.
- **Purposeful restraint**: don't animate frequent, repeated actions (keyboard-driven, command palettes, high-frequency list updates) or keep them near-instant.

## Accessibility and performance
- Honor reduced motion (`prefers-reduced-motion`, iOS Reduce Motion, Android animator scale): replace large movement/parallax/zoom/bounce with fades or instant changes; keep essential feedback.
- No flashing >3 times per second.
- Animate compositor-friendly properties (transform, opacity); avoid animating layout (width/height/top/left) on web. Use `will-change` sparingly.
- Target 60/120 fps; frame drops destroy the feel more than a wrong curve. Test on low-end devices.
- Don't let animation delay task completion; skippable intros.

## Anti-patterns
- Linear movement, or ease-in on entrances (feels laggy).
- Durations over ~500 ms for routine UI; slow fades that block content.
- Bounce everywhere; wobble on serious/financial/medical flows.
- Different easings per component without reason.
- Animations that can't be interrupted, or restart from zero on retrigger.
- Motion with no meaning (looping attention-grabbers, gratuitous parallax).
- Starting a spring from rest after a fast gesture (velocity discontinuity).

## Review checklist
- [ ] Purpose is clear and stated.
- [ ] Duration fits type, distance and size; exits shorter than entrances.
- [ ] Easing matches enter/exit/move; no linear movement.
- [ ] Springs for gesture/interruptible; bounce 0 unless justified.
- [ ] Interruptible, reversible, velocity-preserving.
- [ ] Origin and direction are spatially consistent.
- [ ] Reduced-motion alternative implemented.
- [ ] Only transform/opacity animated; holds frame rate on target devices.
- [ ] Uses shared motion tokens.

## Output format
When asked to implement, deliver code using the project's framework with named tokens (e.g. `--dur-fast`, `--ease-out`), plus a 2-4 line rationale for chosen duration/easing/spring. When asked to review, list issues by severity with specific fixes and numbers.

## Sources
Material Design 3 easing and duration; Apple HIG and SwiftUI spring guidance (bounce 0 default, `.smooth` ~0.5 s); Nielsen Norman Group (100-500 ms range); Jonathan Cooper, Game Anim (12 principles in games); Disney's 12 principles of animation.
