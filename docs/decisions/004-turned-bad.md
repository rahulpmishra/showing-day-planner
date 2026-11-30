# 004: "Turned bad" compares the rating at booking with the rating now

**Context.** The brief asks to flag saved showings whose forecast has turned bad since booking. That needs something to compare against.

**Decision.** When a showing is saved, the server scores its slot and stores the score, band and reason with it. The list shows booked versus now. A showing is flagged Turned bad when its band has dropped AND it is now Fair, Poor or Avoid. A drop that stays Good or better shows as Slightly worse. A turned-bad showing also gets the best Good-or-Great slot in the same city this week as an alternative. Showings can only be booked inside the 7-day forecast window.

**Why.** Without a snapshot at booking there is no "since". Bands are easier to explain than point drops, and a Great→Good wobble is not bad; red flags that cry wolf get ignored. Limiting dates to the forecast window means every showing has a booking rating from day one. The alternative turns a warning into something the agent can act on.
