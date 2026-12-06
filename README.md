# ✧ Sola Scene Finder
Every story leaves a trace.

Install through SillyTavern Extensions → Install extension → https://github.com/nothingsuspiciousright/St-Scene-Finder, then reload. Open the existing Manage Chat Files window. The native list remains when search is empty; nonempty queries are handled by Scene Finder instead of native search. Choose This chat, Character or All chats. Search uses AND within a single message, quoted phrases, Braille-space normalization, optional approximate Russian word-form matching, role and story/recap filters.

Results include the chat, zero-based message ID and snippets; click to open the chat and navigate to the message. For distant messages ST must render the intervening history; loading is batched, not virtualized. Native empty-list opening is unchanged. The extension avoids native repeated content scans while typing, and uses sequential local API reads in a Web Worker. No LLM calls or third-party endpoints. The first search may take time.

Cache: up to 24 chats in worker memory; optionally store chat search text in IndexedDB on the device (off by default), partitioned by ST account handle. Cached archived chats expire after 5 minutes. The live chat is searched directly. Refresh bypasses cached content; Settings → Clear cache removes the account cache. Only enable persistent storage on a trusted device. Results are limited to the first 600 matches, with 30 per page; total matches are counted. Russian morphology is heuristic, not a complete dictionary. Highlighting is literal; word-form matches may not be highlighted. Only active message swipes are searched.

Native search can be restored in Settings → Native search. Re-enable from the same window. No core changes. Tested the search core on synthetic cases; live browser/API compatibility and performance need testing. Source integration is based on ST staging APIs. Older versions lacking the simple chat-list endpoint may do a more expensive initial listing.

Smoke test: search two words appearing only in different messages (no match), then both in a single message (match); test Braille, quoted phrase, current and archived chats, group, different character, reload, refresh, and jump to old messages with chat truncation enabled.
