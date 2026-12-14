# Flixo Studio audience analytics

This document describes the implemented calculations for the admin dashboard and `/admin/analytics`. It is a specification of the current implementation, including its limitations. All reports are **all-time**; the chart compares titles, not days or weeks.

## 1. Default parameters

| Parameter                                           | Current value                                               | Purpose                                                                                                 |
| --------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Meaningful title start                              | 120 seconds of recorded playback                            | Excludes accidental starts from views and retention.                                                    |
| Short movie start                                   | Half the runtime when the movie is shorter than 240 seconds | Lets short films qualify without requiring two full minutes.                                            |
| Movie inactivity window                             | 7 elapsed days                                              | Default threshold for an unfinished movie to be considered dropped.                                     |
| Series inactivity window                            | 14 elapsed days                                             | Gives a series viewer more time to return between episodes.                                             |
| Selectable inactivity windows                       | 3, 7, 14, 30, 60, 90 days                                   | Movie and series controls are independent.                                                              |
| Completion position                                 | At least 95%                                                | Recognizes reaching the end of a movie or episode.                                                      |
| Playback required for an asset completion milestone | `min(120 seconds, asset duration × 0.5)`                    | Prevents a brief seek to the end from immediately recording completion. Applies to movies and episodes. |
| Report refresh                                      | Every 30 seconds while the dashboard is visible and online  | Also revalidates on focus and reconnect.                                                                |
| Normal viewer progress save                         | Approximately every 5 seconds during playback               | Players also attempt a final save on backgrounding/page exit.                                           |
| Accepted playback delta                             | Finite value from 0 to 30 seconds per save request          | Rejects negative, non-finite, and oversized deltas.                                                     |

Seven and fourteen days are product defaults, not universal definitions of abandonment. A shorter window identifies inactivity earlier; a longer window allows more return time. The controls recalculate the current report and **do not persist a new global policy** or modify viewer progress.

A day means exactly 86,400 elapsed seconds. A viewer crosses the threshold at `elapsed time >= selected window`; this is not based on local calendar midnight.

## 2. Viewer identity

A viewer is identified by the selected **profile ID**, or by the authenticated **user ID** when no profile is supplied. These are separate identity namespaces.

- Two profiles on one account count as two viewers.
- The same profile using multiple devices remains one viewer.
- Account-only playback and profile playback are not automatically merged.
- Analytics require authenticated playback; anonymous sessions are not inferred.
- The playback API verifies that a supplied profile belongs to the authenticated account.

## 3. Views and unique viewers

For a movie, a viewer qualifies after accumulating:

```text
movie qualifying seconds = min(120, runtime seconds × 0.5)
```

For a series, the viewer qualifies after accumulating **120 seconds across its currently published episodes**. Watching several episodes does not create several series views.

```text
title views = distinct qualified viewers for that title
catalogue title views = sum(title views)
unique viewers = distinct viewers who qualify on at least one published title
```

Views are unique viewer–title starts, **not playback sessions, clicks, impressions, or video loads**. Rewatching adds time but does not add another view for the same viewer and title. Playback can accumulate across sessions.

### Example

Profile A watches Movie X for 10 minutes, rewatches it for 15 minutes, and watches Series Y for 20 minutes:

| Result                | Value            |
| --------------------- | ---------------- |
| Movie X views         | 1                |
| Series Y views        | 1                |
| Catalogue title views | 2                |
| Unique viewers        | 1                |
| Watch hours           | `45 / 60 = 0.75` |

## 4. Watch hours

```text
title watch hours = sum(recorded watchedSeconds for the title) / 3,600
catalogue watch hours = sum(title watch hours)
```

Watch hours include rewatches and playback below the qualifying-view threshold. Consequently, **positive watch hours with zero views is valid**.

The viewer measures forward media progress while playing in a visible tab. Pausing, hiding the tab, backwards movement, and large seek jumps do not contribute to the normal playback accumulator. Timing gaps of 10 seconds or more are ignored. Forward progress is bounded against elapsed time, allowing approximately up to 2× playback speed.

This is accumulated **media playback time**, not guaranteed wall-clock attention: at 2× speed, media seconds can advance faster than real time. Opening a page, watching a trailer, or skipping forward does not directly add the skipped duration to title watch time. Values are browser-reported measurements, not an audited billing metric.

Very small positive hour totals may display as `<0.01`. Display rounding does not change ranking or qualification calculations.

## 5. Completed movies and caught-up series

### Movie

A movie completion milestone requires both:

1. Maximum reported playback position reaches at least 95% of the runtime.
2. Accumulated recorded playback reaches `min(120 seconds, runtime × 0.5)`.

Completion is stored independently of the current resume position. Rewatching from the beginning or resetting resume progress does not remove a completion milestone.

**Important:** 95% means the furthest reported playback position. The implementation does not track coverage of every unique second of footage. A viewer who watches enough to qualify and then seeks near the end can satisfy the current completion rule.

### Series

Each currently published episode must have a completion milestone. A completed episode or season alone does not mean the entire series is caught up.

```text
series caught up = every currently published episode is completed
```

A series with no published episodes is not classified as completed. Adding episodes can change a previously caught-up viewer back to unfinished, subject to the new-episode grace period. Deleting an episode removes it from the currently available completion requirements.

## 6. Continuing versus dropped

A viewer–title pair has one current retention status after it qualifies:

| Status                | Definition                                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Completed / caught up | Movie completion or all currently available series episodes completed.                                                                      |
| Continuing            | Unfinished, with the inactivity window not yet exhausted. This does not necessarily mean the viewer is watching right now.                  |
| Dropped               | Unfinished and the full inactivity window has elapsed. This is an inactivity estimate, not a declaration that the viewer will never return. |

### Movie decision

```text
if recorded playback < movie qualifying seconds:
    exclude from views and retention (retain watch hours)
else if completed:
    completed
else if now - last actual playback >= movie inactivity window:
    dropped
else:
    continuing
```

### Series decision

```text
last series playback = latest actual playback across the series' episodes
latest publication = max(series creation time, known episode publication times)
grace starts at = max(last series playback, latest publication)

if total series playback < 120 seconds:
    exclude from views and retention (retain watch hours)
else if all available episodes completed:
    caught up
else if now - grace starts at >= series inactivity window:
    dropped
else:
    continuing
```

New episodes store `Episode.publishedAt` when published. Legacy episodes without this field fall back to the series creation date. Changing a title description or other ordinary metadata does not restart the inactivity clock.

### Automatic re-evaluation

There is no permanent `dropped` flag and no daily batch job that locks a viewer into that status. The server recalculates the status on each report request using the current time, playback, available episodes, and selected policy.

- **Resume playback:** a positive recorded playback delta refreshes the title's last-played timestamp, so an unfinished viewer returns to continuing.
- **Complete the title:** the viewer moves to completed/caught up and is excluded from dropped counts.
- **Watch another episode:** refreshes the same series return window.
- **Publish an episode:** starts a fresh series grace period from publication, including for viewers who were previously caught up.
- **Reset/remove a resume card:** preserves durable playback history and does not count as new playback or restart the inactivity clock.
- **Change the report window:** recomputes the current status; no historical event is rewritten.

### Timeline example

A viewer watches 20 minutes of an unfinished movie on January 1 at 18:00. With a seven-day window:

| Moment                                       | Classification                   |
| -------------------------------------------- | -------------------------------- |
| Before January 8 at 18:00                    | Continuing                       |
| January 8 at 18:00, with no further playback | Dropped                          |
| Viewer plays it again on January 9           | Continuing again                 |
| Viewer completes it on January 10            | Completed, excluded from dropped |
| Viewer returns for a rewatch later           | Completion milestone remains     |

For a series, a newly published episode on January 9 gives an unfinished viewer a new fourteen-day grace period under the default policy.

## 7. Rates and rankings

```text
completion rate = completed or caught-up viewer–title pairs / qualified title views × 100
dropped rate = dropped viewer–title pairs / qualified title views × 100
```

With zero qualified views, both rates are returned as zero. Counts of completions and drops refer to **viewer–title pairs**, so one person can contribute to multiple titles. Overall rates use summed numerators and denominators, not an unweighted average of individual title percentages.

- **Most viewed:** descending qualified title views.
- **Watch hours:** descending accumulated playback hours.
- **Most dropped (table):** descending dropped viewer count.
- **Where viewers leave (card):** descending dropped rate, then dropped count; ties are ordered by title.
- **Viewing performance chart:** compares the first six titles matching the current search/type selection. Its toggle changes between hours and qualified views. It is not a daily timeline.

The chart total covers all matching titles, including matches beyond the first six chart points. Search/type selection filters the release list, chart, ranking card, and table. The audience-progress overview remains catalogue-wide.

## 8. Storage and preservation

| Record                | Purpose                                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `WatchProgress`       | Current resume position and Continue Watching display.                                                                 |
| `WatchEngagement`     | Durable actual playback, maximum percentage, completion milestone, runtime, and last actual playback per viewer/asset. |
| `Episode.publishedAt` | Publication timestamp for the series grace period.                                                                     |

Durable engagement IDs are deterministic hashes of viewer namespace, viewer ID, asset kind, and asset ID. Profile/user and movie/episode namespaces do not collide.

A playback save writes resume progress and engagement in a database transaction. Resume reset and deletion preserve any surviving legacy history before changing/removing the resume row. A failed transaction rolls back its writes so a retry does not import a partially committed legacy snapshot twice.

For older records, the report uses surviving `WatchProgress` data until a durable engagement exists for that viewer/asset. The durable record then **supersedes**, rather than adds to, the legacy snapshot. First durable creation seeds the existing totals and applies the new playback delta once within that transaction. A zero playback delta can preserve an old record without advancing its last-played time.

## 9. Scope, refresh, and limitations

- Only currently published catalogue assets contribute. Drafts, trailers, and deleted titles are not title-view cohorts.
- Historical data already deleted before durable collection cannot be reconstructed. Old overwritten completion positions cannot be recovered either.
- Legacy `updatedAt` approximates last playback where no durable timestamp exists; past non-playback edits may make this approximation imperfect.
- A later replay does not erase an existing completion milestone. Reports do not currently expose separate rewatch-session counts.
- The browser attempts final progress delivery on page exit, but network failures can delay or lose the final unsaved interval.
- Requests do not carry an event deduplication ID. Retrying a request after a lost acknowledgement can overcount a delta; the transaction protects atomicity, not exactly-once delivery across identical successful requests.
- There is no historical daily event ledger, date-range report, device deduplication beyond viewer identity, or attention/bot detection in this implementation.
- Report controls are temporary per report, not a saved global configuration. Refreshing the page restores the defaults.
- Reports use SWR revalidation; the endpoint sends `Cache-Control: private, no-store`. No shared public response cache contains viewer data.
- Both the admin and viewer need the updated code and canonical Prisma schema for durable collection. Documenting the feature does not deploy it.

## 10. Access and implementation references

The endpoint requires an authenticated admin. It returns aggregate title metrics, not raw viewer identifiers, email addresses, or credentials.

- [Aggregation and policy defaults](../lib/audienceAnalytics.ts)
- [Admin analytics endpoint](../pages/api/admin/analytics.ts)
- [Dashboard and report controls](../components/studio/AudienceDashboard.tsx)
- [Canonical data models](../prisma/schema.prisma)
- [Policy calculation tests](../tests/audienceAnalytics.test.cjs)
- [Endpoint access tests](../tests/audienceEndpoint.test.cjs)
- Viewer source in the sibling `Flexo-app` project: `hooks/usePlaybackWatchTime.ts`, `lib/watchEngagement.ts`, `pages/api/watch-progress/index.ts`, and `tests/watchEngagement.test.cjs`.

When changing a threshold, update the aggregation, recorder where applicable, UI explanation, this document, and boundary tests together.
