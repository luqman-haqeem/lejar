---
version: 1
slug: "src-views-home-tsx"
primary_target: "src/views/Home.tsx"
related_targets: ["src/index.tsx","public/home.css"]
---

## Scope

Public homepage at `/` for signed-out visitors (signed-in owners keep the dashboard there). Mode: Persuade. Mostly phones; must hold on desktop.

## Task

A Malaysian car or motorbike owner understands that scanning a workshop receipt logs the visit, and signs in with Google. English copy with the Malay words owners use. Success: sign-in.

## Constraints

User's answers: must not feel like a startup ad, must not show invented sample data (even labelled), must not look unlike the app. Show only real things: schedule template intervals, fields a scan reads, blank stamps. No user counts, prices or testimonials.

## Direction contract

THESIS: The homepage is the history page of a service book nobody has used yet: one large stamp struck on it, the rest of the frames empty and waiting. Refuses the headline-beside-phone-mockup template.

OWN-WORLD: The app's own booklet: navy bands, lighter cream page, ruled rows under 2px ink rules, double-ruled violet stamps, dashed blank frames, Barlow, Courier Prime only inside stamps.

STORY: Every visit gets a stamp; the receipt fills the stamp in; the stamp sets what is due next; the full history prints for a buyer; sign in.

FIRST VIEWPORT: Slim navy bar (Lejar, Sign in). Below, a four-column page of stamp frames: the violet stamp spans three columns and two rows, tilted, holding the headline "Every workshop visit, stamped in your book", one sentence and the violet Sign in with Google button. Right column: "Your first stamp goes here" and a backdating frame; a row of blank frames runs under. On phones the stamp fills the width and two frames follow. Signature motion: the stamp is struck once on load.

FORM: The empty stamp page, position 3 of the second ranked list, picked by the user; seed:33cae5efa79b5a27. Code-led.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
