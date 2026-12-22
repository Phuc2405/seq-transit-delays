# Finished days, kept for good

One file for each day in `days/`, written once by the job `keep-day` of this repository (see `scripts/keep-days.mjs` on the branch `main`). Files are added, never changed.

- `read`: how the feed was read that day. `looks` readings, `gap` seconds between 2 of them (middle value), `watched` minutes between 5:00 and 23:00 in which it was read (1080 is a whole day), `forecast` % of stop times that are the feed's last forecast, not a measured arrival. Do not compare a day with few watched minutes with a whole one.
- `routes`: for each route (`kind|number`) and hour of the day (Brisbane time), how many trips ended how many minutes late at the last stop where the vehicle was seen. `"6": 3` means 3 trips ended over 5 and up to 6 minutes late, `"-2": 1` means 1 trip ended over 1 and up to 2 minutes early.
- `roads`: the 100 pieces of road or track that held up the most vehicles that day. `held` = lost 1 minute or more there, `typical` and `bad` = seconds lost by the middle vehicle and by 1 in 10.
- `kinds`: for bus, train, ferry and tram, the trips seen, pairs of vehicles that came less than 2 minutes apart, how good the arrival time given about 10 minutes ahead was, and trips that never sent a position.

21 December 2026 was read by another reader (every 30 seconds) and has a gap of about 6 hours.

Data: Translink, Queensland Government, CC BY 4.0, changed and summarised here. Not affiliated with or endorsed by Translink. It may contain errors. Everything else: copyright (c) 2026 Phuc2405, all rights reserved.
