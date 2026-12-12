---
name: Site measurement (أكيال) rules
description: Business formulas for site-engineer measurements and how old records are kept readable.
---

User-defined measuring rules (stated by the user):
- Room walls (e.g. كسارة): perimeter (L×2 + W×2) × H.
- Facades / walls outside rooms: L × H.
- Tile floors of rooms whose walls are NOT tiled: L × W × 1.5 (paid instead of skirting/النعلات).
- Kitchens and bathrooms: floor L×W + walls perimeter×H, with NO 1.5 factor.
- Bone area: the entered building area already includes the stairwell; add the stairwell area once more, plus 2/3 of uncovered terrace area.
- Stair steps may be measured as number of steps × length of one step.
- Trades are open-ended; كسارة and بلاط are just starters. Others (دهان، جبس بورد، حفر قواعد، طمم) may use count, volume (L×W×H) or area.

Each item carries its own method and calculated quantity (one measurement can mix units). With a craftsman selected, its posted amount also appears as an `other_craftsman` project cost in that craftsman's account.

The site engineer records quantities only; the manager enters unit prices. Once the manager confirms the price summary, the project cost is posted automatically and only once.

**Why:** the user specified these formulas, clarified that staircase area repeats in the bone total, and chose manager pricing followed by automatic posting; first-version records stored a single unit/price per measurement and must not be rewritten.

**How to apply:** keep server and app calculations in lockstep; old rows (with `roomName`) are normalized on read, never migrated.
