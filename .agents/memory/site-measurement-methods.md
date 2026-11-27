---
name: Site measurement (أكيال) rules
description: Business formulas for site-engineer measurements and how old records are kept readable.
---

User-defined measuring rules (stated by the user):
- Room walls (e.g. كسارة): perimeter (L×2 + W×2) × H.
- Facades / walls outside rooms: L × H.
- Tile floors of rooms whose walls are NOT tiled: L × W × 1.5 (paid instead of skirting/النعلات).
- Kitchens and bathrooms: floor L×W + walls perimeter×H, with NO 1.5 factor.
- Trades are open-ended; كسارة and بلاط are just starters. Others (دهان، جبس بورد، حفر قواعد، طمم) may use count, volume (L×W×H) or area.

Each item carries its own method and unit price (one measurement can mix units). Posting is explicit and one-time; with a craftsman selected it becomes an `other_craftsman` project cost so it appears in that craftsman's account.

**Why:** the user specified these formulas; first-version records stored a single unit/price per measurement and must not be rewritten.

**How to apply:** keep server and app calculations in lockstep; old rows (with `roomName`) are normalized on read, never migrated.
