---
name: "FITZA Design System"
description: "Dark-first, precision fitness-tech design system pairing deep charcoal surfaces with electric lime accents and crisp biomechanical typography."
---

## Overview

FITZA is a personal AI fitness coach built around real-time exercise recognition, posture correction, and automatic repetition tracking. The interface is designed to feel like a precision athletic instrument: calm, authoritative, and uncluttered, keeping the athlete's movement at the center of attention.

The visual direction combines **Minimalism** with **High-Contrast / Bold** accents. Deep charcoal surfaces eliminate visual noise during workouts, while electric lime highlights draw immediate focus to active form cues, detected joint angles, and primary actions. Typography is bold and geometric for headlines, clean and legible for coaching feedback, and tabular-monospaced for live telemetry.

## Colors

FITZA uses a dark-first neutral palette anchored by deep charcoal surfaces (`#111316` to `#333538`) rather than pure black, preventing light-text halation during extended training sessions. **Electric Lime** (`accent: #B8FF00`) serves as the signature brand signal for primary CTAs, active skeleton joints, and live tracking indicators. Semantic colors (`success`, `warning`, `error`) are strictly reserved for form accuracy, posture correction alerts, and missed-rep telemetry.

```yaml
colors:
  accent: "#B8FF00"
  on-accent: "#131F00"
  primary: "#FFFFFF"
  on-primary: "#243600"
  primary-container: "#B2F700"
  on-primary-container: "#243600"
  secondary: "#ABD45C"
  on-secondary: "#243600"
  secondary-container: "#577A01"
  on-secondary-container: "#E2FFAA"
  tertiary: "#D5E4F8"
  on-tertiary: "#233241"
  background: "#111316"
  on-background: "#E2E2E6"
  surface: "#111316"
  surface-dim: "#111316"
  surface-bright: "#37393D"
  surface-container-lowest: "#0C0E11"
  surface-container-low: "#1A1C1F"
  surface-container: "#1E2023"
  surface-container-high: "#282A2D"
  surface-container-highest: "#333538"
  on-surface: "#E2E2E6"
  surface-variant: "#2C331E"
  on-surface-variant: "#C2CAAD"
  outline: "#8C9479"
  outline-variant: "#424A33"
  inverse-surface: "#E2E2E6"
  inverse-on-surface: "#2F3034"
  success: "#4AE176"
  on-success: "#003915"
  success-container: "#005321"
  on-success-container: "#6BFF8F"
  warning: "#FFBA4B"
  on-warning: "#442B00"
  warning-container: "#624000"
  on-warning-container: "#FFDDB1"
  error: "#FFB4AB"
  on-error: "#690005"
  error-container: "#93000A"
  on-error-container: "#FFDAD6"
  shadow: "#000000"
  scrim: "#000000"
```

## Typography

FITZA pairs **Wix Madefor Display** for bold, athletic headlines with **Ubuntu** for crisp UI labels and coaching copy, and **Fira Code** for real-time rep counters, joint angles, and session timers. All numeric readouts use `tabular-nums` so live counters never jitter as digits change.

```yaml
typography:
  display-lg:
    fontFamily: "Wix Madefor Display"
    fontSize: 64px
    fontWeight: 700
    lineHeight: 70px
    letterSpacing: -1.5px
  display-lg-mobile:
    fontFamily: "Wix Madefor Display"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 38px
    letterSpacing: -0.5px
  display-md:
    fontFamily: "Wix Madefor Display"
    fontSize: 48px
    fontWeight: 700
    lineHeight: 54px
    letterSpacing: -1px
  display-md-mobile:
    fontFamily: "Wix Madefor Display"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Wix Madefor Display"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  headline-lg-mobile:
    fontFamily: "Wix Madefor Display"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Wix Madefor Display"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.25px
  title-lg:
    fontFamily: "Wix Madefor Display"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: 0px
  title-md:
    fontFamily: "Ubuntu"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Ubuntu"
    fontSize: 18px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0px
  body-md:
    fontFamily: "Ubuntu"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Ubuntu"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Ubuntu"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Ubuntu"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.4px
  mono-lg:
    fontFamily: "Fira Code"
    fontSize: 40px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -1px
  mono-lg-mobile:
    fontFamily: "Fira Code"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.5px
  mono-md:
    fontFamily: "Fira Code"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.25px
  mono-sm:
    fontFamily: "Fira Code"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
```

## Layout & Spacing

FITZA is desktop-first, built on a **12-column responsive grid** (`max-w-7xl` / `1280px` container) for the marketing landing page and a **full-bleed split-stage layout** for the live workout interface, where the central camera feed commands at least 65% of the viewport width. All spacing follows a strict 4px/8px grid.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 64px
  page-margin: 32px
```

## Elevation & Depth

Hierarchy is established through **Tonal Layers** and **Low-Contrast Outlines** rather than drop shadows. Base canvas sits at `surface` (`#111316`), primary cards step up to `surface-container-low` (`#1A1C1F`) or `surface-container` (`#1E2023`), and interactive overlays or telemetry pills sit on `surface-container-high` (`#282A2D`). Hairline borders use `outline-variant` (`#424A33`) at subtle contrast to separate panels without visual heaviness.

## Shapes

FITZA uses crisp, athletic geometry: `rounded-md` (`12px`) for feature cards and telemetry panels, `rounded-lg` (`16px`) for the live webcam stage, and `rounded-full` (`9999px`) for primary action pills and status badges.

```yaml
rounded:
  sm: 6px
  DEFAULT: 10px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp, purposeful, and never decorative. Interactive controls respond within `120ms` (`state-change`), while posture-feedback alerts and panel transitions enter with a controlled deceleration curve (`220ms`). Only `transform`, `opacity`, and color properties are animated.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Direct, encouraging, and precise. Copy reads like an elite performance coach—concise, actionable, and free of hype or fluff (e.g., *"Lower hips 4° for full depth"* instead of *"You're doing amazing! Try to go a little lower!"*).
- **Capitalisation:** Sentence case for body copy, feature descriptions, and posture cues; Title Case for navigation links and primary CTA buttons (`Start Your Session`, `Explore FITZA`).
- **Terminology:** Use *repetition* or *rep*, *form*, *posture cue*, *joint angle*, and *session*. Avoid *workout plan*, *dashboard*, or *calories burned*.
- **Numbers & units:** Always pair degrees with `°` (`92°`), time in `MM:SS` (`08:42`), and reps as `14` or `12 / 15` with `tabular-nums`.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
